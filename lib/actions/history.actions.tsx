"use server";

import { revalidatePath, revalidateTag } from "next/cache";

import { TransactionHistory } from "@prisma/client";
import { db } from "../db";
import { getCachedSession } from "@/app/lib/data/session-cache";

export type TransactionWithPortfolio = TransactionHistory & {
	portfolio: { name: string; colorTheme?: string | null };
};

export async function getTransactionHistory(
	page: number = 1,
	take: number = 10,
	userId: string,
	search: string = "",
	category: string = "ALL",
	sort: string = "date_desc",
	portfolioIdFilter: string = "ALL",
) {
	try {
		const skip = (page - 1) * take;

		const whereClause: any = {
			portfolio: {
				userId,
			},
		};

		if (search) {
			whereClause.OR = [
				{ assetName: { contains: search, mode: "insensitive" } },
				{ ticker: { contains: search, mode: "insensitive" } },
			];
		}

		if (category && category !== "ALL") {
			whereClause.category = category;
		}

		if (portfolioIdFilter && portfolioIdFilter !== "ALL") {
			whereClause.portfolioId = portfolioIdFilter;
		}

		let orderByClause: any = { executedAt: "desc" };
		switch (sort) {
			case "date_desc":
				orderByClause = { executedAt: "desc" };
				break;
			case "date_asc":
				orderByClause = { executedAt: "asc" };
				break;
			case "value_desc":
				orderByClause = { executedValue: "desc" };
				break;
			case "value_asc":
				orderByClause = { executedValue: "asc" };
				break;
		}

		const [transactions, totalCount] = await Promise.all([
			db.transactionHistory.findMany({
				where: whereClause,
				take,
				skip,
				orderBy: orderByClause,
				select: {
					id: true,
					type: true,
					assetName: true,
					ticker: true,
					quantity: true,
					executedAt: true,
					executedValue: true,
					category: true,
					rationale: true,
					comment: true,
					exchangeRate: true,
					originalPrice: true,
					originalCurrency: true,
					portfolioId: true,
					portfolio: {
						select: { name: true, colorTheme: true },
					},
				},
			}),
			db.transactionHistory.count({
				where: whereClause,
			}),
		]);

		const totalPages = Math.ceil(totalCount / take);

		return {
			success: true,
			data: transactions as unknown as TransactionWithPortfolio[],
			meta: {
				totalCount,
				totalPages,
				currentPage: page,
			},
		};
	} catch (error) {
		console.error("Failed to fetch history:", error);
		return { success: false, error: "Could not load transaction history" };
	}
}

export async function deleteHistoryItem(id: string) {
	try {
		const session = await getCachedSession();
		if (!session?.user?.id) {
			return { success: false, error: "Brak autoryzacji" };
		}

		const deleted = await db.transactionHistory.deleteMany({
			where: {
				id,
				portfolio: {
					userId: session.user.id,
				},
			},
		});

		if (deleted.count === 0) {
			return { success: false, error: "Nie znaleziono transakcji" };
		}

		revalidateTag("snapshots", "max");
		revalidatePath("/activity");
		return { success: true };
	} catch {
		return { success: false, error: "Błąd usuwania" };
	}
}
