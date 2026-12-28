import type { ActionResponse } from "@/lib/types";
// lib/portfolio-sync.ts
import type { Category } from "@prisma/client";
import { db } from "@/lib/db";

type SyncAssetMapItem = {
	ticker: string;
	name: string;
	totalQuantity: number;
	totalInvested: number;
	firstPurchase: Date;
	category: Category;
};

/**
 * EN: Internal non-Server-Action sync helper (caller must verify ownership or run in trusted CLI/seed).
 */
export async function syncPortfolioAssetsInternal(
	portfolioId: string,
): Promise<ActionResponse> {
	const transactions = await db.transactionHistory.findMany({
		where: { portfolioId },
		orderBy: { executedAt: "asc" },
	});

	const assetMap = new Map<string, SyncAssetMapItem>();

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
		const isCashTx = tx.ticker === "CASH" || tx.category === "CASH";

		if (isCashTx) {
			const txType = String(tx.type).toUpperCase();
			if (txType === "DEPOSIT") {
				cashAsset.totalQuantity += Math.abs(tx.executedValue);
				cashAsset.totalInvested += Math.abs(tx.executedValue);
			} else if (txType === "SELL" || txType === "WITHDRAWAL") {
				cashAsset.totalQuantity -= Math.abs(tx.executedValue);
				cashAsset.totalInvested -= Math.abs(tx.executedValue);
			} else if (txType === "INTEREST") {
				cashAsset.totalQuantity += tx.executedValue;
				cashAsset.totalInvested += tx.executedValue;
			} else if (txType === "BUY" && tx.category === "CASH") {
				cashAsset.totalQuantity += tx.executedValue;
				cashAsset.totalInvested += tx.executedValue;
			}
			continue;
		}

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
