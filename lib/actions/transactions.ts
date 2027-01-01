"use server";

import { revalidatePath, revalidateTag } from "next/cache";

import { ParsedXtbTransaction } from "../utils/xtb-parser";
import { Prisma } from "@prisma/client";
import { auth } from "@/auth";
import { db } from "../db";
import { rebuildPortfolioHistory } from "../portfolio-replay";
import { syncPortfolioAssetsInternal } from "@/app/lib/portfolio-sync";

export interface BatchImportResult {
	added: number;
	duplicates: number;
	failed: number;
	errors: string[];
	duplicateUniqueKeys: string[];
	failedUniqueKeys: string[];
}

interface ExistingRangeTx {
	externalId: string | null;
	type: string;
	ticker: string | null;
	assetName: string;
	category: string;
	executedAt: Date;
	quantity: number;
	executedValue: number;
	_used?: boolean;
}

function toUtcDayKey(d: Date): string {
	const y = d.getUTCFullYear();
	const m = String(d.getUTCMonth() + 1).padStart(2, "0");
	const day = String(d.getUTCDate()).padStart(2, "0");
	return `${y}-${m}-${day}`;
}

export async function saveXtbTransactionsBatch(
	items: ParsedXtbTransaction[],
	portfolioId: string,
): Promise<BatchImportResult> {
	if (items.length === 0) {
		return {
			added: 0,
			duplicates: 0,
			failed: 0,
			errors: [],
			duplicateUniqueKeys: [],
			failedUniqueKeys: [],
		};
	}

	await assertPortfolioOwner(portfolioId);

	let duplicates = 0;
	let failed = 0;
	const errors: string[] = [];
	const duplicateUniqueKeys: string[] = [];
	const failedUniqueKeys: string[] = [];

	const validEntries: Array<{
		item: ParsedXtbTransaction;
		txDate: Date;
		dayKey: string;
		externalId: string;
	}> = [];

	let minDayStart: Date | null = null;
	let maxDayEnd: Date | null = null;

	for (const item of items) {
		const txDate = new Date(item.date);
		if (Number.isNaN(txDate.getTime())) {
			failed++;
			failedUniqueKeys.push(item.uniqueKey);
			errors.push(
				`[${item.type}] ${item.ticker || item.assetName} - Nieprawidłowa data transakcji.`,
			);
			continue;
		}

		const dayStart = new Date(
			Date.UTC(
				txDate.getUTCFullYear(),
				txDate.getUTCMonth(),
				txDate.getUTCDate(),
			),
		);
		const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

		if (!minDayStart || dayStart < minDayStart) minDayStart = dayStart;
		if (!maxDayEnd || dayEnd > maxDayEnd) maxDayEnd = dayEnd;

		validEntries.push({
			item,
			txDate,
			dayKey: toUtcDayKey(txDate),
			externalId: `${item.uniqueKey}_${item.type}`,
		});
	}

	if (validEntries.length === 0 || !minDayStart || !maxDayEnd) {
		return {
			added: 0,
			duplicates,
			failed,
			errors,
			duplicateUniqueKeys,
			failedUniqueKeys,
		};
	}

	const externalIds = validEntries.map((e) => e.externalId);

	// Prefetch existing externalIds and date-range rows in parallel (2 queries per batch instead of 2 per row)
	const [existingByExternalId, existingInRange] = await Promise.all([
		db.transactionHistory.findMany({
			where: {
				portfolioId,
				externalId: { in: externalIds },
			},
			select: { externalId: true },
		}),
		db.transactionHistory.findMany({
			where: {
				portfolioId,
				executedAt: { gte: minDayStart, lt: maxDayEnd },
			},
			select: {
				externalId: true,
				type: true,
				ticker: true,
				assetName: true,
				category: true,
				executedAt: true,
				quantity: true,
				executedValue: true,
			},
		}),
	]);

	const seenExternalIds = new Set<string>();
	for (const row of existingByExternalId) {
		if (row.externalId) seenExternalIds.add(row.externalId);
	}

	const dayBuckets = new Map<string, ExistingRangeTx[]>();
	for (const row of existingInRange) {
		const entry: ExistingRangeTx = { ...row, _used: false };
		const key = toUtcDayKey(row.executedAt);
		const bucket = dayBuckets.get(key);
		if (bucket) {
			bucket.push(entry);
		} else {
			dayBuckets.set(key, [entry]);
		}
	}

	const toInsert: Array<{
		externalId: string;
		type: ParsedXtbTransaction["type"];
		assetName: string;
		ticker: string | null;
		quantity: number;
		executedAt: Date;
		executedValue: number;
		originalPrice: ParsedXtbTransaction["originalPrice"];
		originalCurrency: ParsedXtbTransaction["currency"];
		exchangeRate: ParsedXtbTransaction["exchangeRate"];
		category: ParsedXtbTransaction["category"];
		portfolioId: string;
		comment: ParsedXtbTransaction["comment"];
	}> = [];

	for (const entry of validEntries) {
		const { item, txDate, dayKey, externalId } = entry;

		if (seenExternalIds.has(externalId)) {
			duplicates++;
			duplicateUniqueKeys.push(item.uniqueKey);
			continue;
		}

		const dayBucket = dayBuckets.get(dayKey) ?? [];
		const isCashTx = item.category === "CASH" || item.ticker === "CASH";
		const isInterest = String(item.type).toUpperCase() === "INTEREST";
		const tickerLower = item.ticker ? item.ticker.toLowerCase() : "";
		const nameLower = (item.assetName ?? "").toLowerCase();
		const itemIsXtbId = externalId.startsWith("XTB_");

		// Match 1-to-1 against pre-existing DB rows only (never against rows added earlier in the same batch)
		const matchedDbRow = dayBucket.find((tx) => {
			if (tx._used) return false;
			if (tx.type !== item.type) return false;

			if (isCashTx) {
				if (!(tx.ticker === "CASH" || tx.category === "CASH")) return false;
			} else if (tickerLower) {
				if ((tx.ticker ?? "").toLowerCase() !== tickerLower) return false;
			} else if (
				(tx.assetName ?? "").toLowerCase() !== nameLower ||
				tx.category !== item.category
			) {
				return false;
			}

			// Distinct XTB cash operation IDs are guaranteed separate trades even in the same second or chunk
			if (itemIsXtbId && tx.externalId?.startsWith("XTB_")) {
				return false;
			}

			const isManualOrUntagged =
				!tx.externalId || tx.externalId.startsWith("MANUAL_");
			// For legacy non-XTB-ID rows, require same UTC second so distinct same-day trades do not collide across chunks
			if (
				!isManualOrUntagged &&
				Math.abs(tx.executedAt.getTime() - txDate.getTime()) > 1000
			) {
				return false;
			}

			// Keep sign for INTEREST so dividends and withholding taxes of equal magnitude do not collide
			const sameValue = isInterest
				? Math.abs(tx.executedValue - item.amountPLN) <= 0.02
				: Math.abs(Math.abs(tx.executedValue) - Math.abs(item.amountPLN)) <=
					0.02;
			if (isCashTx) return sameValue;

			const sameQty =
				Math.abs(Math.abs(tx.quantity) - Math.abs(item.quantity)) <= 0.0001;
			return sameValue && sameQty;
		});

		if (matchedDbRow) {
			matchedDbRow._used = true;
			duplicates++;
			duplicateUniqueKeys.push(item.uniqueKey);
			continue;
		}

		// Intentionally do not push new items into dayBucket so identical same-day trades with distinct externalIds are preserved
		seenExternalIds.add(externalId);

		toInsert.push({
			externalId,
			type: item.type,
			assetName: item.assetName,
			ticker: item.ticker ?? null,
			quantity: item.quantity,
			executedAt: txDate,
			executedValue: item.amountPLN,
			originalPrice: item.originalPrice,
			originalCurrency: item.currency,
			exchangeRate: item.exchangeRate,
			category: item.category,
			portfolioId,
			comment: item.comment,
		});
	}

	let added = 0;
	if (toInsert.length > 0) {
		const insertResult = await db.transactionHistory.createMany({
			data: toInsert,
			skipDuplicates: true,
		});
		added = insertResult.count;
		duplicates += toInsert.length - insertResult.count;
	}

	return {
		added,
		duplicates,
		failed,
		errors,
		duplicateUniqueKeys,
		failedUniqueKeys,
	};
}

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
