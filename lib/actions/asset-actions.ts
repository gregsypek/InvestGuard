"use server";

import { revalidatePath, revalidateTag } from "next/cache";

import { ActionResponse } from "../types";
import type { Category } from "@prisma/client";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { rebuildPortfolioHistory } from "@/lib/portfolio-replay";
import { syncUserAlerts } from "@/lib/notifications/alert-engine";

// Helper types for the asset map inside syncPortfolioAssets
type SyncAssetMapItem = {
	ticker: string;
	name: string;
	totalQuantity: number;
	totalInvested: number;
	firstPurchase: Date;
	category: Category;
};

export async function updateAssetValues(
	assetId: string,
	newCurrentValue: number,
	newInvestedCapital?: number,
): Promise<ActionResponse> {
	const session = await auth();
	if (!session?.user?.id) {
		return { success: false, error: "Błąd autoryzacji" };
	}

	if (!Number.isFinite(newCurrentValue) || newCurrentValue < 0) {
		return { success: false, error: "Nieprawidłowa wycena aktywa." };
	}
	if (
		newInvestedCapital !== undefined &&
		(!Number.isFinite(newInvestedCapital) || newInvestedCapital < 0)
	) {
		return { success: false, error: "Nieprawidłowy zainwestowany kapitał." };
	}

	try {
		const existingAsset = await db.asset.findFirst({
			where: {
				id: assetId,
				portfolio: { userId: session.user.id },
			},
			select: { id: true, portfolioId: true },
		});

		if (!existingAsset) {
			return {
				success: false,
				error: "Aktywo nie istnieje lub brak dostępu.",
			};
		}

		await db.asset.update({
			where: { id: existingAsset.id },
			data: {
				currentValue: newCurrentValue,
				...(newInvestedCapital !== undefined && {
					investedCapital: newInvestedCapital,
				}),
			},
		});

		await rebuildPortfolioHistory(existingAsset.portfolioId);
		revalidateTag("snapshots", "max");

		try {
			await syncUserAlerts(session.user.id);
		} catch (alertError) {
			console.error("Alert sync failed:", alertError);
		}

		revalidatePath("/dashboard");
		revalidatePath(`/dashboard/${existingAsset.portfolioId}`);
		revalidatePath("/", "layout");
		return { success: true };
	} catch (error) {
		console.error("Błąd aktualizacji aktywa:", error);
		return { success: false, error: "Nie udało się zaktualizować wyceny." };
	}
}

export async function addAssetAction(formData: FormData) {
	const session = await auth();
	if (!session?.user?.id) {
		return { success: false, message: "Błąd autoryzacji" };
	}

	const portfolioId = (formData.get("portfolioId") as string)?.trim();
	if (!portfolioId) {
		return { success: false, message: "Brak identyfikatora portfela." };
	}

	const existingAssetId = formData.get("existingAssetId") as string;
	const quantity = Number(formData.get("quantity"));
	const investedCapital = Number(formData.get("investedCapital"));
	const currentValue = Number(formData.get("currentValue"));

	if (
		!Number.isFinite(quantity) ||
		quantity < 0 ||
		!Number.isFinite(investedCapital) ||
		investedCapital < 0 ||
		!Number.isFinite(currentValue) ||
		currentValue < 0
	) {
		return { success: false, message: "Nieprawidłowe wartości liczbowe." };
	}

	const convictionRaw = formData.get("conviction");
	const convictionParsed = convictionRaw ? Number(convictionRaw) : null;
	const conviction =
		convictionParsed !== null && Number.isFinite(convictionParsed)
			? Math.min(100, Math.max(1, Math.round(convictionParsed)))
			: null;
	const rationale = formData.get("rationale") as string;

	const executedAtRaw = formData.get("executedAt") as string;
	const executedAt = executedAtRaw ? new Date(executedAtRaw) : new Date();
	if (Number.isNaN(executedAt.getTime())) {
		return { success: false, message: "Nieprawidłowa data transakcji." };
	}

	const name = formData.get("name") as string;
	const ticker =
		(formData.get("ticker") as string)?.trim().toUpperCase() || null;
	const category = formData.get("category") as Category;

	const isBond = category === "BONDS";
	const isCash = category === "CASH";
	const purchaseDateRaw = formData.get("purchaseDate") as string;
	const purchaseDate = purchaseDateRaw ? new Date(purchaseDateRaw) : executedAt;
	if (Number.isNaN(purchaseDate.getTime())) {
		return { success: false, message: "Nieprawidłowa data zakupu." };
	}

	const isNewAsset = !existingAssetId || existingAssetId === "new";

	try {
		// Verify the user owns the target portfolio
		const ownedPortfolio = await db.portfolio.findFirst({
			where: { id: portfolioId, userId: session.user.id },
			select: { id: true },
		});

		if (!ownedPortfolio) {
			return {
				success: false,
				message: "Brak dostępu do wybranego portfela.",
			};
		}

		// 1. Asset count limit logic for REGULAR users (excluding bonds and cash)
		if (session.user.role === "REGULAR" && isNewAsset && !isBond && !isCash) {
			const assetCount = await db.asset.count({
				where: {
					portfolioId,
					category: { notIn: ["BONDS", "CASH"] },
				},
			});

			if (assetCount >= 10) {
				return {
					success: false,
					message:
						"Osiągnąłeś limit 10 unikalnych akcji/ETF. Obligacje i gotówkę możesz dodawać bez limitu, ale by dodać nowe akcje, przejdź na Premium!",
				};
			}
		}

		let targetAssetId = existingAssetId;

		// Smart lookup (avoiding P2002 unique constraint conflicts; only when ticker is present)
		if (!isBond && ticker && (!targetAssetId || targetAssetId === "new")) {
			const existing = await db.asset.findFirst({
				where: { ticker, portfolioId },
			});

			if (existing && existing.category === category) {
				targetAssetId = existing.id;
			}
		}

		// 2. Generate database ticker (unified with imports and investment plans)
		let dbTicker = ticker;

		if (isBond && name) {
			const purchaseDateStr = purchaseDate.toISOString().split("T")[0];
			const cleanName = name.replace(/^Obligacje\s+/i, "").trim();

			dbTicker = `${cleanName}_${purchaseDateStr}`;

			// Block duplicate bond entry from manual form
			const conflict = await db.asset.findFirst({
				where: { ticker: dbTicker, portfolioId },
			});
			if (conflict) {
				return {
					success: false,
					message: "Taka obligacja (ta sama seria i data) jest już w portfelu!",
				};
			}
		} else if (targetAssetId === "new" && ticker) {
			const conflict = await db.asset.findFirst({
				where: { ticker, portfolioId },
			});
			if (conflict) {
				dbTicker = `${ticker}_${category}`;
			}
		}

		// 3. Update existing (after verifying ownership) or create new asset
		if (!isBond && targetAssetId && targetAssetId !== "new") {
			const existingAssetForDate = await db.asset.findFirst({
				where: {
					id: targetAssetId,
					portfolioId,
					portfolio: { userId: session.user.id },
				},
				select: { id: true, purchaseDate: true },
			});

			if (!existingAssetForDate) {
				return {
					success: false,
					message: "Wybrane aktywo nie istnieje lub brak dostępu.",
				};
			}

			const shouldUpdateDate = executedAt < existingAssetForDate.purchaseDate;

			await db.asset.update({
				where: { id: existingAssetForDate.id },
				data: {
					quantity: { increment: quantity },
					investedCapital: { increment: investedCapital },
					currentValue: { increment: currentValue },
					conviction: conviction !== null ? conviction : undefined,
					rationale: rationale || undefined,
					...(shouldUpdateDate && { purchaseDate: executedAt }),
				},
			});
		} else {
			const newAsset = await db.asset.create({
				data: {
					name,
					ticker: dbTicker,
					quantity,
					investedCapital,
					currentValue,
					category,
					portfolioId,
					purchaseDate,
					conviction,
					rationale,
					interestRate: 0,
					targetPercentage: 0,
				},
			});
			targetAssetId = newAsset.id;
		}

		// 4. Record transaction history (using dbTicker)
		await db.transactionHistory.create({
			data: {
				portfolioId,
				assetName: name,
				ticker: dbTicker,
				quantity,
				executedValue: investedCapital,
				executedAt,
				category,
				rationale: rationale || (!isNewAsset ? "Dokupienie" : "Pierwszy zakup"),
			},
		});

		await syncPortfolioAssetsInternal(portfolioId);
		await rebuildPortfolioHistory(portfolioId);
		revalidateTag("snapshots", "max");

		try {
			await syncUserAlerts(session.user.id);
		} catch (alertError) {
			console.error("Alert sync failed:", alertError);
		}

		revalidatePath("/dashboard");
		revalidatePath(`/dashboard/${portfolioId}`);
		revalidatePath("/alpha");
		revalidatePath("/", "layout");

		return {
			success: true,
			message: "Aktywo dodane pomyślnie!",
		};
	} catch (error) {
		console.error("Database error:", error);
		return { success: false, message: "Błąd bazy danych" };
	}
}

export async function sellAssetAction(formData: FormData) {
	const session = await auth();
	if (!session?.user?.id) {
		throw new Error("Błąd autoryzacji");
	}
	const userId = session.user.id;

	const assetId = formData.get("assetId") as string;
	const quantityToSell = Number(formData.get("quantity"));
	const targetCashPortfolioId = formData.get("targetPortfolioId") as string;
	const executedAt = new Date(formData.get("executedAt") as string);
	const note = formData.get("note") as string | null;
	const totalSellValue = Number(formData.get("sellPrice"));

	if (!Number.isFinite(quantityToSell) || quantityToSell <= 0) {
		throw new Error("Liczba sprzedawanych sztuk musi być większa od zera.");
	}
	if (!Number.isFinite(totalSellValue) || totalSellValue < 0) {
		throw new Error("Wartość sprzedaży nie może być ujemna.");
	}
	if (Number.isNaN(executedAt.getTime())) {
		throw new Error("Nieprawidłowa data transakcji.");
	}

	const result = await db.$transaction(async (tx) => {
		const asset = await tx.asset.findUnique({
			where: { id: assetId },
			include: { portfolio: { select: { userId: true } } },
		});
		if (!asset || asset.portfolio.userId !== userId) {
			throw new Error("Aktywo nie istnieje lub brak dostępu.");
		}
		if (quantityToSell > asset.quantity + 1e-8) {
			throw new Error("Nie możesz sprzedać więcej sztuk, niż posiadasz.");
		}

		const ratio =
			asset.quantity > 0 ? Math.min(1, quantityToSell / asset.quantity) : 1;
		const newQuantity = asset.quantity - quantityToSell;

		if (newQuantity <= 1e-8) {
			await tx.asset.delete({ where: { id: assetId } });
		} else {
			await tx.asset.update({
				where: { id: assetId },
				data: {
					quantity: newQuantity,
					investedCapital: { decrement: asset.investedCapital * ratio },
					currentValue: { decrement: asset.currentValue * ratio },
				},
			});
		}

		const isCash = asset.category === "CASH";
		let finalRationale = note;
		if (isCash && !note) {
			finalRationale =
				targetCashPortfolioId === "none"
					? "Wypłata zewnętrzna"
					: "Transfer środków";
		}

		await tx.transactionHistory.create({
			data: {
				type: "SELL",
				portfolioId: asset.portfolioId,
				assetName: asset.name,
				ticker: asset.ticker,
				quantity: -quantityToSell,
				executedValue: totalSellValue,
				category: asset.category,
				executedAt,
				rationale: finalRationale,
			},
		});

		if (targetCashPortfolioId && targetCashPortfolioId !== "none") {
			const ownedTargetPortfolio = await tx.portfolio.findFirst({
				where: { id: targetCashPortfolioId, userId },
				select: { id: true },
			});
			if (!ownedTargetPortfolio) {
				throw new Error("Brak dostępu do docelowego portfela gotówkowego.");
			}

			const existingCashAsset = await tx.asset.findFirst({
				where: {
					portfolioId: targetCashPortfolioId,
					ticker: "CASH",
				},
			});

			if (existingCashAsset) {
				await tx.asset.update({
					where: { id: existingCashAsset.id },
					data: {
						quantity: { increment: totalSellValue },
						currentValue: { increment: totalSellValue },
						investedCapital: { increment: totalSellValue },
					},
				});
			} else {
				await tx.asset.create({
					data: {
						portfolioId: targetCashPortfolioId,
						name: "Gotówka",
						ticker: "CASH",
						category: "CASH",
						quantity: totalSellValue,
						currentValue: totalSellValue,
						investedCapital: totalSellValue,
						purchaseDate: new Date(),
						maturityDate: null,
					},
				});
			}

			await tx.transactionHistory.create({
				data: {
					type: "BUY",
					portfolioId: targetCashPortfolioId,
					assetName: "Gotówka",
					ticker: "CASH",
					quantity: totalSellValue,
					executedValue: totalSellValue,
					category: "CASH",
					executedAt,
					rationale: `Wpływ ze sprzedaży ${asset.name}`,
				},
			});
		}

		return {
			success: true,
			userId: asset.portfolio.userId,
			portfolioId: asset.portfolioId,
		};
	});

	// Rebuild historical TWR snapshots for source portfolio (and target cash portfolio if separate)
	const portfoliosToRebuild = new Set<string>([result.portfolioId]);
	if (targetCashPortfolioId && targetCashPortfolioId !== "none") {
		portfoliosToRebuild.add(targetCashPortfolioId);
	}
	await Promise.all(
		Array.from(portfoliosToRebuild).map((id) => rebuildPortfolioHistory(id)),
	);
	revalidateTag("snapshots", "max");

	try {
		await syncUserAlerts(result.userId);
	} catch (alertError) {
		console.error("Alert sync failed:", alertError);
	}

	revalidatePath("/dashboard");
	revalidatePath(`/dashboard/${result.portfolioId}`);
	revalidatePath("/", "layout");

	return { success: true };
}

export async function adjustAssetAction(formData: FormData) {
	const session = await auth();
	if (!session?.user?.id) {
		throw new Error("Błąd autoryzacji");
	}
	const userId = session.user.id;

	const assetId = formData.get("assetId") as string;
	const newQuantity = Number(formData.get("newQuantity"));
	const newInvestedCapital = Number(formData.get("newInvestedCapital"));
	const newCurrentValue = Number(formData.get("newCurrentValue"));
	const note = formData.get("note") as string | null;

	if (
		!Number.isFinite(newQuantity) ||
		newQuantity < 0 ||
		!Number.isFinite(newInvestedCapital) ||
		newInvestedCapital < 0 ||
		!Number.isFinite(newCurrentValue) ||
		newCurrentValue < 0
	) {
		throw new Error("Nieprawidłowe wartości korekty.");
	}

	const result = await db.$transaction(async (tx) => {
		const asset = await tx.asset.findUnique({
			where: { id: assetId },
			include: { portfolio: { select: { userId: true } } },
		});
		if (!asset || asset.portfolio.userId !== userId) {
			throw new Error("Nie znaleziono aktywa lub brak dostępu.");
		}

		const quantityDiff = newQuantity - asset.quantity;

		if (
			quantityDiff === 0 &&
			newInvestedCapital === asset.investedCapital &&
			newCurrentValue === asset.currentValue
		) {
			return {
				success: true as const,
				message: "Brak zmian do zapisania.",
				userId: null,
				portfolioId: asset.portfolioId,
			};
		}

		await tx.asset.update({
			where: { id: assetId },
			data: {
				quantity: newQuantity,
				investedCapital: newInvestedCapital,
				currentValue: newCurrentValue,
			},
		});

		if (quantityDiff !== 0) {
			await tx.transactionHistory.create({
				data: {
					type: quantityDiff > 0 ? "BUY" : "SELL",
					portfolioId: asset.portfolioId,
					assetName: asset.name,
					ticker: asset.ticker,
					quantity: quantityDiff,
					executedValue: 0,
					category: asset.category,
					executedAt: new Date(),
					rationale: `[KOREKTA STANU] ${note ? note : `Zmieniono z ${asset.quantity} szt. na ${newQuantity} szt.`}`,
				},
			});
		}

		return {
			success: true as const,
			message: undefined,
			userId: asset.portfolio.userId,
			portfolioId: asset.portfolioId,
		};
	});

	if (result.userId) {
		await rebuildPortfolioHistory(result.portfolioId);
		revalidateTag("snapshots", "max");

		try {
			await syncUserAlerts(result.userId);
		} catch (alertError) {
			console.error("Alert sync failed:", alertError);
		}

		revalidatePath("/dashboard");
		revalidatePath(`/dashboard/${result.portfolioId}`);
		revalidatePath("/", "layout");
	}

	return result.message
		? { success: true, message: result.message }
		: { success: true };
}

export async function deleteAssetAction(id: string) {
	const session = await auth();
	if (!session?.user?.id) {
		return { success: false, error: "Błąd autoryzacji" };
	}
	const userId = session.user.id;

	try {
		const deletedAsset = await db.$transaction(async (tx) => {
			const existing = await tx.asset.findFirst({
				where: { id, portfolio: { userId } },
				select: { id: true, portfolioId: true },
			});
			if (!existing) return null;

			await tx.asset.delete({ where: { id: existing.id } });
			return existing;
		});

		if (!deletedAsset) {
			return {
				success: false,
				error: "Aktywo nie istnieje lub brak dostępu.",
			};
		}

		await rebuildPortfolioHistory(deletedAsset.portfolioId);
		revalidateTag("snapshots", "max");

		try {
			await syncUserAlerts(userId);
		} catch (alertError) {
			console.error("Alert sync failed:", alertError);
		}

		revalidatePath("/alpha");
		revalidatePath("/dashboard");
		revalidatePath(`/dashboard/${deletedAsset.portfolioId}`);
		revalidatePath("/", "layout");
		return { success: true };
	} catch {
		return { success: false, error: "Błąd podczas usuwania" };
	}
}

export async function updateAlphaDetails(
	id: string,
	conviction: number,
	rationale: string,
) {
	const session = await auth();
	if (!session?.user?.id) {
		return { success: false, error: "Błąd autoryzacji" };
	}

	if (!Number.isFinite(conviction)) {
		return { success: false, error: "Nieprawidłowa wartość przekonania." };
	}
	const clampedConviction = Math.min(100, Math.max(1, Math.round(conviction)));

	try {
		const updated = await db.asset.updateMany({
			where: {
				id,
				portfolio: { userId: session.user.id },
			},
			data: { conviction: clampedConviction, rationale },
		});

		if (updated.count === 0) {
			return {
				success: false,
				error: "Aktywo nie istnieje lub brak dostępu.",
			};
		}

		revalidatePath("/alpha");
		return { success: true };
	} catch {
		return { success: false, error: "Błąd podczas aktualizacji" };
	}
}

// Internal non-exported helper called after ownership is already verified
async function syncPortfolioAssetsInternal(
	portfolioId: string,
): Promise<ActionResponse> {
	// Fetch all transactions for the portfolio chronologically
	const transactions = await db.transactionHistory.findMany({
		where: { portfolioId },
		orderBy: { executedAt: "asc" },
	});

	const assetMap = new Map<string, SyncAssetMapItem>();

	// Hard-initialize base cash position (CASH)
	assetMap.set("CASH", {
		ticker: "CASH",
		name: "Wolna Gotówka PLN",
		totalQuantity: 0,
		totalInvested: 0,
		firstPurchase: new Date(),
		category: "CASH",
	});

	for (const tx of transactions) {
		const cashAsset = assetMap.get("CASH")!;

		// Check whether this is a cash operation
		const isCashTx = tx.ticker === "CASH" || tx.category === "CASH";

		if (isCashTx) {
			const txType = String(tx.type).toUpperCase();
			// Deposit
			if (txType === "DEPOSIT") {
				cashAsset.totalQuantity += Math.abs(tx.executedValue);
				cashAsset.totalInvested += Math.abs(tx.executedValue);
			}
			// Account withdrawal
			else if (txType === "SELL" || txType === "WITHDRAWAL") {
				cashAsset.totalQuantity -= Math.abs(tx.executedValue);
				cashAsset.totalInvested -= Math.abs(tx.executedValue);
			}
			// Dividend / Interest or tax withholding (keeps original sign)
			else if (txType === "INTEREST") {
				cashAsset.totalQuantity += tx.executedValue;
				cashAsset.totalInvested += tx.executedValue;
			}
			// Safeguard for manual operations (e.g. BUY recorded as CASH)
			else if (txType === "BUY" && tx.category === "CASH") {
				cashAsset.totalQuantity += tx.executedValue;
				cashAsset.totalInvested += tx.executedValue;
			}
			continue;
		}

		// Standard assets logic (Stocks, ETFs, Bonds)
		if (tx.ticker && !assetMap.has(tx.ticker)) {
			assetMap.set(tx.ticker, {
				ticker: tx.ticker,
				name: tx.assetName,
				totalQuantity: 0,
				totalInvested: 0,
				firstPurchase: tx.executedAt,
				category: tx.category as Category,
			});
		}

		const asset = tx.ticker ? assetMap.get(tx.ticker) : null;

		if (asset) {
			if (tx.type === "BUY") {
				asset.totalQuantity += tx.quantity;
				asset.totalInvested += tx.executedValue;

				cashAsset.totalQuantity -= tx.executedValue;
				cashAsset.totalInvested -= tx.executedValue;
			} else if (tx.type === "SELL") {
				// Normalize negative quantities stored by sellAssetAction / adjustAssetAction
				const soldQty = Math.abs(tx.quantity);
				const soldVal = Math.abs(tx.executedValue);
				const ratio =
					asset.totalQuantity > 0
						? Math.min(1, soldQty / asset.totalQuantity)
						: 1;

				asset.totalQuantity -= soldQty;
				asset.totalInvested -= asset.totalInvested * ratio;

				if (asset.totalQuantity <= 0.0001) {
					asset.totalQuantity = 0;
					asset.totalInvested = 0;
				}

				cashAsset.totalQuantity += soldVal;
				cashAsset.totalInvested += soldVal;
			}
		}
	}

	// Persist aggregated asset positions (UPSERT) into the database
	const existingAssets = await db.asset.findMany({ where: { portfolioId } });
	const existingMap = new Map(existingAssets.map((a) => [a.ticker, a]));

	for (const [ticker, data] of Array.from(assetMap.entries())) {
		if (data.totalQuantity <= 0 && ticker !== "CASH") {
			data.totalQuantity = 0;
			data.totalInvested = 0;
		}

		if (ticker === "CASH") {
			if (data.totalQuantity < 0) data.totalQuantity = 0;
			data.totalInvested = data.totalQuantity;
		}

		const existingAsset = ticker ? existingMap.get(ticker) : undefined;

		let nextCurrentValue = existingAsset
			? Number(existingAsset.currentValue)
			: data.totalInvested;

		// Cash market value always equals its physical quantity
		if (ticker === "CASH") {
			nextCurrentValue = data.totalQuantity;
		} else if (existingAsset) {
			if (existingAsset.quantity === 0 && data.totalQuantity > 0) {
				nextCurrentValue = data.totalInvested;
			} else if (data.totalQuantity > existingAsset.quantity) {
				const investedDifference =
					data.totalInvested - Number(existingAsset.investedCapital);
				if (investedDifference > 0) nextCurrentValue += investedDifference;
			} else if (
				data.totalQuantity < existingAsset.quantity &&
				data.totalQuantity > 0
			) {
				const ratio = data.totalQuantity / existingAsset.quantity;
				nextCurrentValue = nextCurrentValue * ratio;
			} else if (data.totalQuantity === 0) {
				nextCurrentValue = 0;
			}
		}

		await db.asset.upsert({
			where: { portfolioId_ticker: { portfolioId, ticker } },
			update: {
				name: data.name,
				quantity: data.totalQuantity,
				investedCapital: data.totalInvested,
				currentValue: nextCurrentValue,
				category: data.category,
			},
			create: {
				portfolioId,
				ticker,
				name: data.name,
				quantity: data.totalQuantity,
				investedCapital: data.totalInvested,
				currentValue: nextCurrentValue,
				category: data.category,
				purchaseDate: data.firstPurchase || new Date(),
			},
		});
	}

	return { success: true };
}

export async function syncPortfolioAssets(
	portfolioId: string,
): Promise<ActionResponse> {
	const session = await auth();
	if (!session?.user?.id) {
		return { success: false, error: "Błąd autoryzacji" };
	}

	if (!portfolioId || typeof portfolioId !== "string") {
		return { success: false, error: "Missing portfolio ID" };
	}

	const ownedPortfolio = await db.portfolio.findFirst({
		where: { id: portfolioId, userId: session.user.id },
		select: { id: true },
	});

	if (!ownedPortfolio) {
		return { success: false, error: "Brak dostępu do portfela." };
	}

	return syncPortfolioAssetsInternal(portfolioId);
}
