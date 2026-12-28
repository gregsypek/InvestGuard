"use server";

import { revalidatePath, revalidateTag } from "next/cache";

import { auth } from "@/auth";
import { db } from "@/lib/db";
import { rebuildPortfolioHistory } from "@/lib/portfolio-replay";
import { syncPortfolioAssetsInternal } from "../lib/portfolio-sync";

// import { syncPortfolioAssetsInternal } from "@/lib/portfolio-sync";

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
				where: {
					portfolioId: asset.portfolioId,
					OR: [
						...(asset.ticker ? [{ ticker: asset.ticker }] : []),
						{ assetName: asset.name, category: asset.category },
					],
				},
			});
			await tx.asset.delete({ where: { id: asset.id } });
		});

		await rebuildPortfolioHistory(asset.portfolioId);
		revalidateTag("snapshots", "max");
		revalidatePath("/", "layout");
		return { success: true };
	} catch {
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
			where: {
				portfolioId: asset.portfolioId,
				OR: [
					...(asset.ticker ? [{ ticker: asset.ticker }] : []),
					{ assetName: asset.name, category: asset.category },
				],
			},
			orderBy: { executedAt: "desc" },
		});

		return { success: true, transactions };
	} catch (error) {
		console.error("Błąd pobierania historii transakcji:", error);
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

		await syncPortfolioAssetsInternal(txToRevert.portfolioId);
		await rebuildPortfolioHistory(txToRevert.portfolioId);

		revalidateTag("snapshots", "max");
		revalidatePath("/", "layout");
		return {
			success: true,
			message:
				"Wybrana transakcja została wycofana, a wykresy i gotówka zaktualizowane.",
		};
	} catch (error) {
		console.error("Błąd podczas cofania konkretnej transakcji:", error);
		return { success: false, error: "Błąd serwera podczas wymazywania." };
	}
}
