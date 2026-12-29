"use server";

import { revalidatePath, revalidateTag } from "next/cache";

import { ParsedXtbTransaction } from "../utils/xtb-parser";
import { Prisma } from "@prisma/client";
import { auth } from "@/auth";
import { db } from "../db";
import { rebuildPortfolioHistory } from "../portfolio-replay";
import { syncPortfolioAssetsInternal } from "@/app/lib/portfolio-sync";

async function assertPortfolioOwner(portfolioId: string): Promise<string> {
	const session = await auth();
	if (!session?.user?.id) {
		throw new Error("Błąd autoryzacji");
	}
	const owned = await db.portfolio.findFirst({
		where: { id: portfolioId, userId: session.user.id },
		select: { id: true },
	});
	if (!owned) {
		throw new Error("Brak dostępu do wybranego portfela.");
	}
	return session.user.id;
}

export async function saveXtbTransaction(
	data: ParsedXtbTransaction,
	portfolioId: string,
) {
	await assertPortfolioOwner(portfolioId);

	try {
		const finalExternalId = `${data.uniqueKey}_${data.type}`;

		const txDate = new Date(data.date);
		if (Number.isNaN(txDate.getTime())) {
			throw new Error("Nieprawidłowa data transakcji.");
		}

		const dayStart = new Date(
			Date.UTC(
				txDate.getUTCFullYear(),
				txDate.getUTCMonth(),
				txDate.getUTCDate(),
			),
		);
		const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
		const isCashTx = data.category === "CASH" || data.ticker === "CASH";
		const isInterest = String(data.type).toUpperCase() === "INTEREST";

		const sameDayTxs = await db.transactionHistory.findMany({
			where: isCashTx
				? {
						portfolioId,
						type: data.type,
						executedAt: { gte: dayStart, lt: dayEnd },
						OR: [{ ticker: "CASH" }, { category: "CASH" }],
					}
				: data.ticker
					? {
							portfolioId,
							type: data.type,
							executedAt: { gte: dayStart, lt: dayEnd },
							ticker: { equals: data.ticker, mode: "insensitive" },
						}
					: {
							portfolioId,
							type: data.type,
							executedAt: { gte: dayStart, lt: dayEnd },
							assetName: { equals: data.assetName, mode: "insensitive" },
							category: data.category,
						},
			select: { id: true, quantity: true, executedValue: true },
		});

		const isDuplicateContent = sameDayTxs.some((tx) => {
			// Keep sign for INTEREST so dividends and withholding taxes of equal magnitude do not collide
			const sameValue = isInterest
				? Math.abs(tx.executedValue - data.amountPLN) <= 0.02
				: Math.abs(Math.abs(tx.executedValue) - Math.abs(data.amountPLN)) <=
					0.02;
			if (isCashTx) return sameValue;
			const sameQty =
				Math.abs(Math.abs(tx.quantity) - Math.abs(data.quantity)) <= 0.0001;
			return sameValue && sameQty;
		});

		if (isDuplicateContent) {
			throw new Error("Ta dokładna transakcja została już zaimportowana.");
		}

		const created = await db.transactionHistory.create({
			data: {
				externalId: finalExternalId,
				type: data.type,
				assetName: data.assetName,
				ticker: data.ticker,
				quantity: data.quantity,
				executedAt: txDate,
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
		await assertPortfolioOwner(portfolioId);
		const result = await rebuildPortfolioHistory(portfolioId);
		revalidateTag("snapshots", "max");
		revalidatePath(`/dashboard/${portfolioId}`);
		return { success: true, count: result.count };
	} catch (error) {
		console.error("Error rebuilding portfolio history:", error);
		return {
			success: false,
			error:
				error instanceof Error
					? error.message
					: "Nie udało się przeliczyć historii portfela",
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
		await assertPortfolioOwner(portfolioId);

		if (!Number.isFinite(amount) || amount <= 0) {
			return {
				success: false,
				error: "Kwota wpłaty musi być większa od zera.",
			};
		}
		const txDate = new Date(date);
		if (Number.isNaN(txDate.getTime())) {
			return { success: false, error: "Nieprawidłowa data wpłaty." };
		}

		await db.transactionHistory.create({
			data: {
				portfolioId,
				externalId: `MANUAL_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`,
				type: "DEPOSIT",
				ticker: "CASH",
				assetName: "Wpłata gotówkowa",
				quantity: 1,
				executedAt: txDate,
				executedValue: Math.abs(amount),
				category: "CASH",
				comment: description || "Ręczne zasilenie portfela",
			},
		});

		await syncPortfolioAssetsInternal(portfolioId);
		await rebuildPortfolioHistory(portfolioId);

		revalidateTag("snapshots", "max");
		revalidatePath(`/dashboard/${portfolioId}`);

		return { success: true };
	} catch (error) {
		console.error("Błąd podczas dodawania wpłaty:", error);
		return {
			success: false,
			error:
				error instanceof Error ? error.message : "Nie udało się dodać wpłaty",
		};
	}
}

export async function backfillSnapshotsForRetroactiveTransaction(
	portfolioId: string,
	_transactionDate?: Date,
	_transactionValuePLN?: number,
	_transactionType?: "BUY" | "SELL" | "DEPOSIT" | "INTEREST" | "UPDATE",
) {
	await assertPortfolioOwner(portfolioId);
	const result = await rebuildPortfolioHistory(portfolioId);
	revalidateTag("snapshots", "max");
	return { success: true, fixedCount: result.count };
}

export async function rollbackSnapshotsForDeletedTransaction(
	portfolioId: string,
	_transactionDate?: Date,
	_transactionValuePLN?: number,
	_transactionType?: "BUY" | "SELL" | "DEPOSIT" | "INTEREST" | "UPDATE",
) {
	await assertPortfolioOwner(portfolioId);
	const result = await rebuildPortfolioHistory(portfolioId);
	revalidateTag("snapshots", "max");
	return { success: true, fixedCount: result.count };
}
