"use server";

import { ActionResponse } from "../types";
import type { Category } from "@prisma/client";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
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
	newInvestedCapital?: number, // Optional, if you also want to update the invested capital base
): Promise<ActionResponse> {
	try {
		const updatedAsset = await db.asset.update({
			where: { id: assetId },
			data: {
				currentValue: newCurrentValue,
				// If investedCapital is omitted, keep the previous value (or 0)
				...(newInvestedCapital !== undefined && {
					investedCapital: newInvestedCapital,
				}),
			},
			select: { portfolio: { select: { userId: true } } },
		});

		try {
			await syncUserAlerts(updatedAsset.portfolio.userId);
		} catch (alertError) {
			console.error("Alert sync failed:", alertError);
		}

		revalidatePath("/dashboard");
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

		try {
			await syncUserAlerts(session.user.id);
		} catch (alertError) {
			console.error("Alert sync failed:", alertError);
		}

		revalidatePath("/dashboard");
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
	// Extracting data from the modal form
	const assetId = formData.get("assetId") as string;
	const quantityToSell = Number(formData.get("quantity"));
	const targetCashPortfolioId = formData.get("targetPortfolioId") as string; // Selected from dropdown
	const executedAt = new Date(formData.get("executedAt") as string);

	// 1. Fetch the note from the form (can be null if not provided)
	const note = formData.get("note") as string | null;

	// Total sell value passed from the form
	const totalSellValue = Number(formData.get("sellPrice"));

	const result = await db.$transaction(async (tx) => {
		// 1. Fetch the current state of the asset
		const asset = await tx.asset.findUnique({
			where: { id: assetId },
			include: { portfolio: { select: { userId: true } } },
		});
		if (!asset) throw new Error("Asset not found");

		const ratio = quantityToSell / asset.quantity;
		const newQuantity = asset.quantity - quantityToSell;

		// 2. Update or Delete the asset record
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

		// 3. Create the SELL transaction history record (The orange/red minus)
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

		// 4. Handle Cash Flow if a target portfolio was selected AND it is not "none"
		if (targetCashPortfolioId && targetCashPortfolioId !== "none") {
			// 2. Replaced broken upsert with findFirst + update/create logic
			const existingCashAsset = await tx.asset.findFirst({
				where: {
					portfolioId: targetCashPortfolioId,
					ticker: "CASH",
				},
			});

			if (existingCashAsset) {
				// Update existing cash
				await tx.asset.update({
					where: { id: existingCashAsset.id },
					data: {
						quantity: { increment: totalSellValue },
						currentValue: { increment: totalSellValue },
						investedCapital: { increment: totalSellValue },
					},
				});
			} else {
				// Create new cash position
				await tx.asset.create({
					data: {
						portfolioId: targetCashPortfolioId,
						name: "Gotówka",
						ticker: "CASH",
						category: "CASH",
						quantity: totalSellValue,
						currentValue: totalSellValue,
						investedCapital: totalSellValue,
						// Required field in the Asset model
						purchaseDate: new Date(),
						maturityDate: null,
					},
				});
			}

			// Create the CASH INFLOW history record (The green plus)
			await tx.transactionHistory.create({
				data: {
					type: "BUY", // Cash inflow is treated as a "purchase" of currency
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

		return { success: true, userId: asset.portfolio.userId };
	});

	try {
		await syncUserAlerts(result.userId);
	} catch (alertError) {
		console.error("Alert sync failed:", alertError);
	}

	revalidatePath("/dashboard");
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
		// 1. Fetch current asset state
		const asset = await tx.asset.findUnique({
			where: { id: assetId },
			include: { portfolio: { select: { userId: true } } },
		});
		if (!asset) throw new Error("Nie znaleziono aktywa");

		// 2. Calculate difference (units gained/lost and value delta)
		const quantityDiff = newQuantity - asset.quantity;

		// Safeguard against creating empty audit logs
		if (
			quantityDiff === 0 &&
			newInvestedCapital === asset.investedCapital &&
			newCurrentValue === asset.currentValue
		) {
			return {
				success: true as const,
				message: "Brak zmian do zapisania.",
				userId: null,
			};
		}

		// 3. Hard-overwrite asset with new values
		await tx.asset.update({
			where: { id: assetId },
			data: {
				quantity: newQuantity,
				investedCapital: newInvestedCapital,
				currentValue: newCurrentValue,
			},
		});

		// 4. Record adjustment in history ONLY when physical quantity changed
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
		};
	});

	if (result.userId) {
		try {
			await syncUserAlerts(result.userId);
		} catch (alertError) {
			console.error("Alert sync failed:", alertError);
		}

		revalidatePath("/dashboard");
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
			select: { portfolio: { select: { userId: true } } },
		});

		try {
			await syncUserAlerts(deletedAsset.portfolio.userId);
		} catch (alertError) {
			console.error("Alert sync failed:", alertError);
		}

		revalidatePath("/alpha");
		revalidatePath("/dashboard");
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
			// Deposit
			if (tx.type === "DEPOSIT") {
				cashAsset.totalQuantity += tx.executedValue;
				cashAsset.totalInvested += tx.executedValue;
			}
			// Account withdrawal
			else if (tx.type === "SELL") {
				cashAsset.totalQuantity -= tx.executedValue;
				cashAsset.totalInvested -= tx.executedValue;
			}
			// Dividend / Interest (Cash inflow)
			else if (tx.type === "INTEREST" && tx.executedValue > 0) {
				cashAsset.totalQuantity += tx.executedValue;
				cashAsset.totalInvested += tx.executedValue;
			}
			// Tax withholding (Cash outflow; negative sign already included in amount)
			else if (tx.type === "INTEREST" && tx.executedValue < 0) {
				cashAsset.totalQuantity += tx.executedValue;
				cashAsset.totalInvested += tx.executedValue;
			}
			// Safeguard for manual operations (e.g. BUY / SELL recorded as CASH)
			else if (tx.type === "BUY" && tx.category === "CASH") {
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
				// Increase asset invested capital and unit quantity
				asset.totalQuantity += tx.quantity;
				asset.totalInvested += tx.executedValue;

				// Deduct spent cash from the cash account
				cashAsset.totalQuantity -= tx.executedValue;
				cashAsset.totalInvested -= tx.executedValue;
			} else if (tx.type === "SELL") {
				// Calculate proportional cost basis reduction
				const ratio =
					asset.totalQuantity > 0 ? tx.quantity / asset.totalQuantity : 1;

				asset.totalQuantity -= tx.quantity;
				asset.totalInvested -= asset.totalInvested * ratio;

				if (asset.totalQuantity <= 0.0001) {
					asset.totalQuantity = 0;
					asset.totalInvested = 0;
				}

				// Return sale proceeds to the cash account
				cashAsset.totalQuantity += tx.executedValue;
				cashAsset.totalInvested += tx.executedValue;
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
			// Prevent negative cash balance in UI visualization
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
