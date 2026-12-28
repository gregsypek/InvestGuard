// lib/actions/cleanup.actions.ts
"use server";

import type { Category } from "@prisma/client";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { syncPortfolioAssetsInternal } from "@/app/lib/portfolio-sync";

export async function migrateAssetCategory(
	identifier: string,
	targetCategory: Category,
	portfolioId: string,
) {
	const session = await auth();
	if (!session?.user?.id) {
		return { success: false, error: "Błąd autoryzacji" };
	}

	try {
		const owned = await db.portfolio.findFirst({
			where: { id: portfolioId, userId: session.user.id },
			select: { id: true },
		});
		if (!owned) {
			return { success: false, error: "Brak dostępu do portfela." };
		}

		const result = await db.$transaction(async (tx) => {
			const targetAsset = await tx.asset.findFirst({
				where: {
					OR: [{ name: identifier }, { ticker: identifier }],
					portfolioId,
				},
			});

			const correctName = targetAsset?.name || identifier;
			const correctTicker = targetAsset?.ticker || identifier;

			const historyWhereOr = targetAsset?.ticker
				? [{ ticker: targetAsset.ticker }, { assetName: targetAsset.name }]
				: [
						{ assetName: identifier },
						{ ticker: identifier },
						{ assetName: "undefined" },
						{ ticker: "undefined" },
					];

			const history = await tx.transactionHistory.updateMany({
				where: {
					portfolioId,
					OR: historyWhereOr,
				},
				data: {
					category: targetCategory,
					assetName: correctName,
					ticker: correctTicker,
				},
			});

			const assets = await tx.asset.updateMany({
				where: {
					portfolioId,
					OR: [{ name: identifier }, { ticker: identifier }],
				},
				data: { category: targetCategory },
			});

			return { assets: assets.count, history: history.count };
		});

		await syncPortfolioAssetsInternal(portfolioId);

		revalidatePath("/dashboard");
		return { success: true, ...result };
	} catch (error) {
		console.error("Migration error:", error);
		return { success: false, error: "Błąd bazy danych" };
	}
}
