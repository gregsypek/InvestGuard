// lib/actions/cleanup.actions.ts
"use server";

import { revalidatePath, revalidateTag } from "next/cache";

import type { Category } from "@prisma/client";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { rebuildPortfolioHistory } from "@/lib/portfolio-replay";
import { syncPortfolioAssetsInternal } from "@/app/lib/portfolio-sync";

export interface BatchMigrationResult {
	success: boolean;
	error?: string;
	migratedIds: string[];
	failedIds: string[];
	assets: number;
	history: number;
	needsRefresh?: boolean;
}

export async function migrateAssetCategoriesBatch(
	assetIds: string[],
	targetCategory: Category,
	portfolioId: string,
): Promise<BatchMigrationResult> {
	const session = await auth();
	if (!session?.user?.id) {
		return {
			success: false,
			error: "Błąd autoryzacji",
			migratedIds: [],
			failedIds: assetIds,
			assets: 0,
			history: 0,
		};
	}

	const uniqueIds = Array.from(
		new Set(assetIds.map((id) => id.trim()).filter(Boolean)),
	);
	if (uniqueIds.length === 0) {
		return {
			success: false,
			error: "Nie wybrano żadnych aktywów do migracji.",
			migratedIds: [],
			failedIds: [],
			assets: 0,
			history: 0,
		};
	}

	let committedIds: string[] = [];
	let missingIds: string[] = [];
	let totalHistory = 0;

	try {
		const owned = await db.portfolio.findFirst({
			where: { id: portfolioId, userId: session.user.id },
			select: { id: true },
		});
		if (!owned) {
			return {
				success: false,
				error: "Brak dostępu do portfela.",
				migratedIds: [],
				failedIds: uniqueIds,
				assets: 0,
				history: 0,
			};
		}

		// Load all selected assets in a single query instead of querying per item
		const targetAssets = await db.asset.findMany({
			where: {
				portfolioId,
				id: { in: uniqueIds },
			},
			select: {
				id: true,
				portfolioId: true,
				ticker: true,
				name: true,
				category: true,
			},
		});

		const foundIds = new Set(targetAssets.map((a) => a.id));
		missingIds = uniqueIds.filter((id) => !foundIds.has(id));

		if (targetAssets.length === 0) {
			return {
				success: false,
				error: "Nie znaleziono wybranych aktywów w tym portfelu.",
				migratedIds: [],
				failedIds: missingIds,
				assets: 0,
				history: 0,
			};
		}

		const targetIds = targetAssets.map((a) => a.id);

		// Commit all category changes atomically in one transaction
		const txResult = await db.$transaction(
			async (tx) => {
				let historyCount = 0;

				// Keep exact per-asset ticker/name matching so sibling tranches are never overwritten
				for (const targetAsset of targetAssets) {
					const history = await tx.transactionHistory.updateMany({
						where: buildAssetTransactionFilter(targetAsset),
						data: targetAsset.ticker
							? {
									category: targetCategory,
									assetName: targetAsset.name,
									ticker: targetAsset.ticker,
								}
							: {
									category: targetCategory,
									assetName: targetAsset.name,
								},
					});
					historyCount += history.count;
				}

				const assets = await tx.asset.updateMany({
					where: {
						portfolioId,
						id: { in: targetIds },
					},
					data: { category: targetCategory },
				});

				return { assets: assets.count, history: historyCount };
			},
			{ timeout: 20000 },
		);

		committedIds = targetIds;
		totalHistory = txResult.history;

		// Run portfolio sync, history replay, and cache invalidation once for the whole batch
		await syncPortfolioAssetsInternal(portfolioId);
		await rebuildPortfolioHistory(portfolioId);

		revalidateTag("snapshots", "max");
		revalidatePath("/", "layout");

		return {
			success: true,
			migratedIds: committedIds,
			failedIds: missingIds,
			assets: txResult.assets,
			history: totalHistory,
		};
	} catch (error) {
		console.error("Batch migration error:", error);

		// Categories already committed; tell the UI so the user doesn't retry blindly
		if (committedIds.length > 0) {
			revalidateTag("snapshots", "max");
			revalidatePath("/", "layout");
			return {
				success: true,
				error:
					"Kategorie zostały zapisane, ale nie udało się w pełni przeliczyć historii portfela — odśwież stronę lub uruchom przeliczenie ponownie.",
				migratedIds: committedIds,
				failedIds: missingIds,
				assets: committedIds.length,
				history: totalHistory,
				needsRefresh: true,
			};
		}

		return {
			success: false,
			error: "Błąd bazy danych podczas migracji.",
			migratedIds: [],
			failedIds: uniqueIds,
			assets: 0,
			history: 0,
		};
	}
}

export async function migrateAssetCategory(
	identifier: string,
	targetCategory: Category,
	portfolioId: string,
) {
	const session = await auth();
	if (!session?.user?.id) {
		return { success: false, error: "Błąd autoryzacji" };
	}

	const cleanIdentifier = identifier.trim();
	if (!cleanIdentifier) {
		return { success: false, error: "Nieprawidłowy identyfikator aktywa." };
	}

	try {
		const owned = await db.portfolio.findFirst({
			where: { id: portfolioId, userId: session.user.id },
			select: { id: true },
		});
		if (!owned) {
			return { success: false, error: "Brak dostępu do portfela." };
		}

		// Prefer lookup by exact asset ID; keep name/ticker fallback for older callers
		const targetAsset =
			(await db.asset.findFirst({
				where: { id: cleanIdentifier, portfolioId },
			})) ??
			(await db.asset.findFirst({
				where: {
					portfolioId,
					OR: [{ name: cleanIdentifier }, { ticker: cleanIdentifier }],
				},
			}));

		if (!targetAsset) {
			return {
				success: false,
				error: "Nie znaleziono aktywa w tym portfelu.",
			};
		}

		const result = await db.$transaction(async (tx) => {
			// Reuse strict ticker filter so sibling tranches sharing a name are not overwritten
			const history = await tx.transactionHistory.updateMany({
				where: buildAssetTransactionFilter(targetAsset),
				data: targetAsset.ticker
					? {
							category: targetCategory,
							assetName: targetAsset.name,
							ticker: targetAsset.ticker,
						}
					: {
							category: targetCategory,
							assetName: targetAsset.name,
						},
			});

			await tx.asset.update({
				where: { id: targetAsset.id },
				data: { category: targetCategory },
			});

			return { assets: 1, history: history.count };
		});

		await syncPortfolioAssetsInternal(portfolioId);
		await rebuildPortfolioHistory(portfolioId);

		revalidateTag("snapshots", "max");
		revalidatePath("/", "layout");

		return { success: true, ...result };
	} catch (error) {
		console.error("Migration error:", error);
		return { success: false, error: "Błąd bazy danych" };
	}
}

// Match exact ticker when present so sibling tranches sharing the same name/category (e.g. bonds) are never touched
function buildAssetTransactionFilter(asset: {
	portfolioId: string;
	ticker: string | null;
	name: string;
	category: Category;
}) {
	if (asset.ticker) {
		return {
			portfolioId: asset.portfolioId,
			OR: [
				{ ticker: asset.ticker },
				{ ticker: null, assetName: asset.name, category: asset.category },
				{ ticker: "", assetName: asset.name, category: asset.category },
			],
		};
	}

	return {
		portfolioId: asset.portfolioId,
		OR: [
			{ ticker: null, assetName: asset.name, category: asset.category },
			{ ticker: "", assetName: asset.name, category: asset.category },
		],
	};
}

export async function hardDeleteAssetWithHistory(assetId: string) {
	const session = await auth();
	if (!session?.user?.id) {
		return { success: false, error: "Błąd autoryzacji" };
	}

	try {
		const asset = await db.asset.findFirst({
			where: { id: assetId, portfolio: { userId: session.user.id } },
		});
		if (!asset) {
			return {
				success: false,
				error: "Nie znaleziono aktywa lub brak dostępu",
			};
		}

		await db.$transaction(async (tx) => {
			await tx.transactionHistory.deleteMany({
				where: buildAssetTransactionFilter(asset),
			});
			await tx.asset.delete({ where: { id: asset.id } });
		});

		await rebuildPortfolioHistory(asset.portfolioId);
		revalidateTag("snapshots", "max");
		revalidatePath("/", "layout");
		return { success: true };
	} catch (error) {
		console.error("Error during hardDeleteAssetWithHistory:", error);
		return { success: false, error: "Błąd serwera podczas usuwania" };
	}
}

export async function getAssetTransactions(assetId: string) {
	const session = await auth();
	if (!session?.user?.id) {
		return { success: false, error: "Błąd autoryzacji", transactions: [] };
	}

	try {
		const asset = await db.asset.findFirst({
			where: { id: assetId, portfolio: { userId: session.user.id } },
		});
		if (!asset) {
			return {
				success: false,
				error: "Nie znaleziono aktywa lub brak dostępu.",
				transactions: [],
			};
		}

		const transactions = await db.transactionHistory.findMany({
			where: buildAssetTransactionFilter(asset),
			orderBy: { executedAt: "desc" },
		});

		return { success: true, transactions };
	} catch (error) {
		console.error("Error fetching asset transaction history:", error);
		return {
			success: false,
			error: "Błąd podczas pobierania transakcji.",
			transactions: [],
		};
	}
}

export async function revertSpecificTransaction(transactionId: string) {
	const session = await auth();
	if (!session?.user?.id) {
		return { success: false, error: "Błąd autoryzacji" };
	}

	let deletedPortfolioId: string | null = null;

	try {
		const txToRevert = await db.transactionHistory.findFirst({
			where: { id: transactionId, portfolio: { userId: session.user.id } },
		});

		if (!txToRevert) {
			return {
				success: false,
				error: "Nie znaleziono transakcji do usunięcia lub brak dostępu.",
			};
		}

		await db.transactionHistory.delete({
			where: { id: txToRevert.id },
		});
		deletedPortfolioId = txToRevert.portfolioId;

		await syncPortfolioAssetsInternal(deletedPortfolioId);
		await rebuildPortfolioHistory(deletedPortfolioId);

		revalidateTag("snapshots", "max");
		revalidatePath("/", "layout");
		return {
			success: true,
			message:
				"Wybrana transakcja została wycofana, a wykresy i gotówka zaktualizowane.",
		};
	} catch (error) {
		console.error("Error during revertSpecificTransaction:", error);
		if (deletedPortfolioId) {
			revalidateTag("snapshots", "max");
			revalidatePath("/", "layout");
			return {
				success: false,
				error:
					"Transakcja została usunięta, ale nie udało się przeliczyć stanu portfela — odśwież stronę lub uruchom przeliczenie ponownie.",
			};
		}
		return { success: false, error: "Błąd serwera podczas wymazywania." };
	}
}
