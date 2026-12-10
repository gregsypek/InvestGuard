"use server";

import { revalidatePath, revalidateTag } from "next/cache";

import { ParsedXtbTransaction } from "../utils/xtb-parser";
import { Prisma } from "@prisma/client";
import { db } from "../db";
import { rebuildPortfolioHistory } from "../portfolio-replay";
import { syncPortfolioAssets } from "./asset-actions";

export async function saveXtbTransaction(
	data: ParsedXtbTransaction,
	portfolioId: string,
) {
	try {
		// EN: Create deterministic unique key (Order ID + Type)
		const finalExternalId = `${data.uniqueKey}_${data.type}`;

		const created = await db.transactionHistory.create({
			data: {
				externalId: finalExternalId,
				type: data.type,
				assetName: data.assetName,
				ticker: data.ticker,
				quantity: data.quantity,
				executedAt: data.date,
				executedValue: data.amountPLN,
				originalPrice: data.originalPrice,
				originalCurrency: data.currency,
				exchangeRate: data.exchangeRate,
				category: data.category,
				portfolio: {
					connect: { id: portfolioId },
				},
				comment: data.comment,
			},
		});

		revalidateTag("snapshots", "max");
		return created;
	} catch (error) {
		if (
			error instanceof Prisma.PrismaClientKnownRequestError &&
			error.code === "P2002"
		) {
			throw new Error("Ta dokładna transakcja została już zaimportowana.");
		}
		throw error;
	}
}

export async function rebuildPortfolioHistoryAction(portfolioId: string) {
	try {
		const result = await rebuildPortfolioHistory(portfolioId);
		revalidateTag("snapshots", "max");
		revalidatePath(`/dashboard/${portfolioId}`);
		return { success: true, count: result.count };
	} catch (error) {
		console.error("Error rebuilding portfolio history:", error);
		return {
			success: false,
			error: "Nie udało się przeliczyć historii portfela",
		};
	}
}

export async function addManualDeposit(formData: {
	portfolioId: string;
	amount: number;
	date: Date;
	description?: string;
}) {
	try {
		const { portfolioId, amount, date, description } = formData;

		// EN: 1. Create DEPOSIT transaction record
		await db.transactionHistory.create({
			data: {
				portfolioId,
				externalId: `MANUAL_${Date.now()}`,
				type: "DEPOSIT",
				ticker: "CASH",
				assetName: "Wpłata gotówkowa",
				quantity: 1,
				executedAt: date,
				executedValue: Math.abs(amount),
				category: "CASH",
				comment: description || "Ręczne zasilenie portfela",
			},
		});

		// EN: 2. Recalculate portfolio assets to update CASH balance
		await syncPortfolioAssets(portfolioId);

		// EN: 3. Rebuild full historical snapshots & TWR index from earliest transaction
		await rebuildPortfolioHistory(portfolioId);

		revalidateTag("snapshots", "max");
		revalidatePath(`/dashboard/${portfolioId}`);

		return { success: true };
	} catch (error) {
		console.error("Błąd podczas dodawania wpłaty:", error);
		return { success: false, error: "Nie udało się dodać wpłaty" };
	}
}

/**
 * EN: Triggers full historical rebuild after a retroactive transaction change.
 */
export async function backfillSnapshotsForRetroactiveTransaction(
	portfolioId: string,
	_transactionDate?: Date,
	_transactionValuePLN?: number,
	_transactionType?: "BUY" | "SELL" | "DEPOSIT" | "INTEREST" | "UPDATE",
) {
	const result = await rebuildPortfolioHistory(portfolioId);
	revalidateTag("snapshots", "max");
	return { success: true, fixedCount: result.count };
}

/**
 * EN: Triggers full historical rebuild after a retroactive transaction deletion.
 */
export async function rollbackSnapshotsForDeletedTransaction(
	portfolioId: string,
	_transactionDate?: Date,
	_transactionValuePLN?: number,
	_transactionType?: "BUY" | "SELL" | "DEPOSIT" | "INTEREST" | "UPDATE",
) {
	const result = await rebuildPortfolioHistory(portfolioId);
	revalidateTag("snapshots", "max");
	return { success: true, fixedCount: result.count };
}
