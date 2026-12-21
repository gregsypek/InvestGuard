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
	try {
		const updatedAsset = await db.asset.update({
			where: { id: assetId },
			data: {
				currentValue: newCurrentValue,
				...(newInvestedCapital !== undefined && {
					investedCapital: newInvestedCapital,
				}),
			},
			select: {
				portfolioId: true,
				portfolio: { select: { userId: true } },
			},
		});

		await rebuildPortfolioHistory(updatedAsset.portfolioId);
		revalidateTag("snapshots", "max");

		try {
			await syncUserAlerts(updatedAsset.portfolio.userId);
		} catch (alertError) {
			console.error("Alert sync failed:", alertError);
		}

		revalidatePath("/dashboard");
		revalidatePath(`/dashboard/${updatedAsset.portfolioId}`);
		revalidatePath("/", "layout");
		return { success: true };
	} catch (error) {
		console.error("Błąd aktualizacji aktywa:", error);
		return { success: false, error: "Nie udało się zaktualizować wyceny." };
	}
}

export async function addAssetAction(formData: FormData) {
	const session = await auth();
	if (!session?.user?.id)
		return { success: false, message: "Błąd autoryzacji" };

	const portfolioId = formData.get("portfolioId") as string;
	const existingAssetId = formData.get("existingAssetId") as string;
	const quantity = Number(formData.get("quantity"));
	const investedCapital = Number(formData.get("investedCapital"));
	const currentValue = Number(formData.get("currentValue"));

	const convictionRaw = formData.get("conviction");
	const conviction = convictionRaw ? Number(convictionRaw) : null;
	const rationale = formData.get("rationale") as string;

	const executedAtRaw = formData.get("executedAt") as string;
	const executedAt = executedAtRaw ? new Date(executedAtRaw) : new Date();
	const name = formData.get("name") as string;
	const ticker =
		(formData.get("ticker") as string)?.trim().toUpperCase() || null;
	const category = formData.get("category") as Category;

	const isBond = category === "BONDS";
	const purchaseDateRaw = formData.get("purchaseDate") as string;
	const purchaseDate = purchaseDateRaw ? new Date(purchaseDateRaw) : executedAt;
	const isNewAsset = !existingAssetId || existingAssetId === "new";

	try {
		// 1. Asset count limit logic for REGULAR users
		if (session.user.role === "REGULAR" && isNewAsset && !isBond) {
			const assetCount = await db.asset.count({
				where: {
					portfolioId: portfolioId,
					NOT: { category: "BONDS" },
				},
			});

			if (assetCount >= 10) {
				return {
					success: false,
					message:
						"Osiągnąłeś limit 10 unikalnych akcji/ETF. Obligacje możesz dodawać bez limitu, ale by dodać nowe akcje, przejdź na Premium! 🚀",
				};
			}
		}

		let targetAssetId = existingAssetId;

		// 1. Smart lookup (avoiding P2002 unique constraint conflicts)
		if (!isBond && (!targetAssetId || targetAssetId === "new")) {
			const existing = await db.asset.findFirst({
				where: { ticker, portfolioId },
			});

			if (existing) {
				if (existing.category === category) {
					targetAssetId = existing.id;
				}
			}
		}

		// 2. Generate database ticker (unified with imports and investment plans)
		let dbTicker = ticker;

		if (isBond && name) {
			const purchaseDateStr = purchaseDate.toISOString().split("T")[0];
			const cleanName = name.replace("Obligacje ", "").trim();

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

		// 3. Update existing or create new asset
		if (!isBond && targetAssetId && targetAssetId !== "new") {
			const existingAssetForDate = await db.asset.findUnique({
				where: { id: targetAssetId },
			});

			const shouldUpdateDate =
				existingAssetForDate && executedAt < existingAssetForDate.purchaseDate;

			await db.asset.update({
				where: { id: targetAssetId },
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
				rationale:
					rationale ||
					(existingAssetId !== "new" ? "Dokupienie" : "Pierwszy zakup"),
			},
		});

		await syncPortfolioAssets(portfolioId);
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
			message: "Aktywo dodane pomyślnie! 🚀",
		};
	} catch (error) {
		console.error("Database error:", error);
		return { success: false, message: "Błąd bazy danych" };
	}
}

export async function sellAssetAction(formData: FormData) {
	const assetId = formData.get("assetId") as string;
	const quantityToSell = Number(formData.get("quantity"));
	const targetCashPortfolioId = formData.get("targetPortfolioId") as string;
	const executedAt = new Date(formData.get("executedAt") as string);
	const note = formData.get("note") as string | null;
	const totalSellValue = Number(formData.get("sellPrice"));

	const result = await db.$transaction(async (tx) => {
		const asset = await tx.asset.findUnique({
			where: { id: assetId },
			include: { portfolio: { select: { userId: true } } },
		});
		if (!asset) throw new Error("Asset not found");

		const ratio = quantityToSell / asset.quantity;
		const newQuantity = asset.quantity - quantityToSell;

		if (newQuantity <= 0) {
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
	const assetId = formData.get("assetId") as string;
	const newQuantity = Number(formData.get("newQuantity"));
	const newInvestedCapital = Number(formData.get("newInvestedCapital"));
	const newCurrentValue = Number(formData.get("newCurrentValue"));
	const note = formData.get("note") as string | null;

	const result = await db.$transaction(async (tx) => {
		const asset = await tx.asset.findUnique({
			where: { id: assetId },
			include: { portfolio: { select: { userId: true } } },
		});
		if (!asset) throw new Error("Nie znaleziono aktywa");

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
	try {
		const deletedAsset = await db.asset.delete({
			where: { id },
			select: {
				portfolioId: true,
				portfolio: { select: { userId: true } },
			},
		});

		await rebuildPortfolioHistory(deletedAsset.portfolioId);
		revalidateTag("snapshots", "max");

		try {
			await syncUserAlerts(deletedAsset.portfolio.userId);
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
	try {
		await db.asset.update({
			where: { id },
			data: { conviction, rationale },
		});
		revalidatePath("/alpha");
		return { success: true };
	} catch {
		return { success: false, error: "Błąd podczas aktualizacji" };
	}
}

export async function syncPortfolioAssets(
	portfolioId: string,
): Promise<ActionResponse> {
	if (!portfolioId || typeof portfolioId !== "string") {
		return { success: false, error: "Missing portfolio ID" };
	}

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
