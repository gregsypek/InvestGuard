"use server";

import { GLOBAL_INDICES, resolveYahooSymbol } from "@/lib/market-symbols";

import YahooFinance from "yahoo-finance2";
import { db } from "@/lib/db";
import { revalidateTag } from "next/cache";

const yf = new YahooFinance({
	suppressNotices: ["yahooSurvey", "ripHistorical"],
});

const EXCLUDED_TICKERS = new Set(["CASH", "UNKNOWN", "TEST_ETF"]);

interface YahooChartResult {
	quotes?: Array<{
		date?: Date | string | null;
		close?: number | null;
	}>;
}

function shiftUtcDays(date: Date, days: number): Date {
	const d = new Date(date.getTime());
	d.setUTCDate(d.getUTCDate() + days);
	return d;
}

export async function backfillObservedAssetHistory(
	rawTicker: string,
	assetName?: string,
	force = false,
) {
	const symbolKey = rawTicker?.trim().toUpperCase();
	if (!symbolKey || EXCLUDED_TICKERS.has(symbolKey)) {
		return { skipped: true };
	}

	const endDate = new Date();
	endDate.setUTCHours(0, 0, 0, 0);

	const startDate = new Date(endDate.getTime());
	startDate.setUTCFullYear(startDate.getUTCFullYear() - 5);

	// Skip only when DB already covers the 5-year window (allow 14-day margin for holidays/weekends)
	const existing = await db.indexHistory.aggregate({
		where: { symbol: symbolKey },
		_min: { date: true },
		_count: { _all: true },
	});

	const minCheckDate = shiftUtcDays(startDate, 14);
	if (!force && existing._min.date && existing._min.date <= minCheckDate) {
		return { skipped: true, count: existing._count._all };
	}

	const yahooSymbol = resolveYahooSymbol(symbolKey);
	if (!yahooSymbol) {
		return { success: false, error: `Nieprawidłowy ticker: ${symbolKey}` };
	}

	// Add 1 day to period2 because Yahoo Finance treats period2 as exclusive
	const exclusiveEnd = shiftUtcDays(endDate, 1);

	try {
		const rawResult = await yf.chart(
			yahooSymbol,
			{
				period1: startDate.toISOString().slice(0, 10),
				period2: exclusiveEnd.toISOString().slice(0, 10),
				interval: "1d",
			},
			{ validateResult: false },
		);

		const result = rawResult as YahooChartResult | null | undefined;
		const quotes = (result?.quotes || []).filter(
			(q) => q.date && typeof q.close === "number" && q.close > 0,
		);

		if (quotes.length === 0) {
			return { success: false, error: `Brak historii dla ${yahooSymbol}` };
		}

		// Deduplicate quotes by UTC calendar day (keep last close per day)
		const byDay = new Map<string, number>();
		for (const q of quotes) {
			const isoDay = new Date(q.date!).toISOString().slice(0, 10);
			byDay.set(isoDay, q.close as number);
		}

		const sortedDays = Array.from(byDay.keys()).sort();
		const latestClose = byDay.get(sortedDays[sortedDays.length - 1])!;
		const prevClose =
			sortedDays.length > 1
				? byDay.get(sortedDays[sortedDays.length - 2])!
				: null;
		const dailyChange =
			prevClose && prevClose > 0
				? Number((((latestClose - prevClose) / prevClose) * 100).toFixed(2))
				: 0;

		const defaultName =
			assetName || GLOBAL_INDICES[symbolKey]?.name || symbolKey;

		// Ensure parent MarketIndex row exists without overwriting live hourly cron values
		await db.marketIndex.upsert({
			where: { symbol: symbolKey },
			update: {},
			create: {
				symbol: symbolKey,
				name: defaultName,
				price: latestClose,
				dailyChange,
			},
		});

		const records = sortedDays.map((isoDay) => ({
			symbol: symbolKey,
			date: new Date(`${isoDay}T00:00:00.000Z`),
			closePrice: byDay.get(isoDay)!,
		}));

		const CHUNK_SIZE = 500;
		let inserted = 0;
		for (let i = 0; i < records.length; i += CHUNK_SIZE) {
			const chunk = records.slice(i, i + CHUNK_SIZE);
			const res = await db.indexHistory.createMany({
				data: chunk,
				skipDuplicates: true,
			});
			inserted += res.count;
		}

		revalidateTag("indices", "max");
		revalidateTag("market-history", "max");

		return { success: true, count: records.length, inserted };
	} catch (error) {
		console.error(
			`[BACKFILL] Błąd pobierania historii dla ${symbolKey} (${yahooSymbol}):`,
			error,
		);
		return { success: false };
	}
}
