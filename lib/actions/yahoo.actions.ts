"use server";

import YahooFinance from "yahoo-finance2";
import { resolveYahooSymbol } from "@/lib/market-symbols";
import { unstable_cache } from "next/cache";

const yahooFinance = new YahooFinance({
	suppressNotices: ["yahooSurvey", "ripHistorical"],
});

const EXCLUDED_TICKERS = new Set(["CASH", "UNKNOWN", "TEST_ETF"]);

interface YahooChartResult {
	meta?: {
		currency?: string | null;
	};
	quotes?: Array<{
		date?: Date | string | null;
		close?: number | null;
	}>;
}

export interface HistoricalPricePoint {
	date: string;
	price: number;
	currency: string;
}

async function fetchHistoricalData(
	mappedTicker: string,
	startDateStr: string,
): Promise<HistoricalPricePoint[]> {
	// Add 1 day because Yahoo Finance chart endpoint treats period2 as exclusive
	const exclusiveEnd = new Date();
	exclusiveEnd.setUTCHours(0, 0, 0, 0);
	exclusiveEnd.setUTCDate(exclusiveEnd.getUTCDate() + 1);
	const period2 = exclusiveEnd.toISOString().slice(0, 10);

	console.log(`[YAHOO API] Pobieranie wykresu dla: ${mappedTicker}`);

	const rawResult = await yahooFinance.chart(
		mappedTicker,
		{
			period1: startDateStr,
			period2,
			interval: "1d",
		},
		{ validateResult: false },
	);

	const result = rawResult as YahooChartResult | null | undefined;
	const rawCurrency = (result?.meta?.currency || "").trim();
	// London quotes are commonly returned in pence (GBp / GBX)
	const isPence = rawCurrency === "GBp" || rawCurrency === "GBX";
	const multiplier = isPence ? 0.01 : 1;
	const currency = isPence ? "GBP" : rawCurrency.toUpperCase();

	const quotes = (result?.quotes ?? []).filter(
		(r) => r.date && typeof r.close === "number" && r.close > 0,
	);

	// Deduplicate candles by UTC calendar day (keep latest valid close)
	const byDay = new Map<string, number>();
	for (const q of quotes) {
		const isoDay = new Date(q.date!).toISOString().slice(0, 10);
		byDay.set(isoDay, (q.close as number) * multiplier);
	}

	return Array.from(byDay.keys())
		.sort((a, b) => a.localeCompare(b))
		.map((date) => ({
			date,
			price: byDay.get(date)!,
			currency,
		}));
}

const cachedFetchHistoricalData = unstable_cache(
	async (mappedTicker: string, startDateStr: string) => {
		return await fetchHistoricalData(mappedTicker, startDateStr);
	},
	["yahoo-chart-prices-v3"],
	{ revalidate: 86400 },
);

export async function getCachedHistoricalPrices(
	ticker: string,
	startDateStr: string,
): Promise<HistoricalPricePoint[]> {
	const rawClean = ticker?.trim().toUpperCase();
	if (!rawClean || EXCLUDED_TICKERS.has(rawClean)) return [];

	const normalizedStart = startDateStr?.trim().slice(0, 10);
	if (
		!normalizedStart ||
		!/^\d{4}-\d{2}-\d{2}$/.test(normalizedStart) ||
		!Number.isFinite(Date.parse(`${normalizedStart}T00:00:00.000Z`))
	) {
		return [];
	}

	// Normalize before cache lookup so aliases (e.g. EIMI.UK / EIMI.L) share one entry
	const mappedTicker = resolveYahooSymbol(rawClean);
	if (!mappedTicker) return [];

	try {
		return await cachedFetchHistoricalData(mappedTicker, normalizedStart);
	} catch (error) {
		console.error(`[YAHOO ERROR] Błąd dla ${mappedTicker}:`, error);
		return [];
	}
}
