import YahooFinance from "yahoo-finance2";
import { db } from "@/lib/db";
import { formatYahooTicker } from "@/lib/market-api";

const yf = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

const TICKER_MAP: Record<string, string> = {
	"SP20.NL": "IS20.DE",
	"EIMI.UK": "EIMI.L",
	"ALAG.UK": "ALAG.L",
	BTC: "BTC-USD",
};

interface YahooChartResult {
	meta?: {
		currency?: string;
	};
	quotes?: Array<{
		date?: Date | string | null;
		close?: number | null;
		adjclose?: number | null;
	}>;
}

const FX_PAIRS = ["USDPLN=X", "EURPLN=X", "GBPPLN=X"];

// Map: normalizedYahooSymbol -> "YYYY-MM-DD" -> priceInNativeCurrency (with GBp normalized to GBP)
export type ForwardFilledPriceMap = Record<string, Record<string, number>>;

export function resolveYahooSymbol(rawTicker: string): string {
	const baseTicker = rawTicker.split("_")[0].trim();
	const mapped = TICKER_MAP[baseTicker] || baseTicker;
	return formatYahooTicker(mapped);
}

/**
 * Ensures daily closing candles exist in AssetPriceHistory from startDate to endDate,
 * then returns a forward-filled daily price lookup map covering weekends and holidays.
 */
export async function getForwardFilledHistoricalPrices(
	rawTickers: string[],
	startDateStr: string,
	endDateStr: string,
): Promise<ForwardFilledPriceMap> {
	const normalizedSymbols = new Set<string>(FX_PAIRS);

	for (const ticker of rawTickers) {
		if (!ticker || ticker === "CASH") continue;
		const yahooSym = resolveYahooSymbol(ticker);
		if (yahooSym) normalizedSymbols.add(yahooSym);
	}

	// Fetch 7 days earlier than startDate so the first day always has a valid prior close (especially if t0 is a weekend)
	const fetchFrom = shiftDate(startDateStr, -7);
	const fetchFromDate = new Date(`${fetchFrom}T00:00:00.000Z`);
	const endDateObj = new Date(`${endDateStr}T00:00:00.000Z`);

	const symbolsArray = Array.from(normalizedSymbols);

	// Check existing coverage in DB to avoid redundant Yahoo API calls
	const existingStats = await db.assetPriceHistory.groupBy({
		by: ["symbol"],
		where: {
			symbol: { in: symbolsArray },
			date: { gte: fetchFromDate, lte: endDateObj },
		},
		_min: { date: true },
		_max: { date: true },
		_count: { date: true },
	});

	const statsBySymbol = new Map(existingStats.map((s) => [s.symbol, s]));
	const endDayOfWeek = new Date(`${endDateStr}T00:00:00.000Z`).getUTCDay();
	// Expect Friday's close on weekends (Sat=-1, Sun=-2) and today's close on weekdays (Mon-Fri)
	const latestExpectedTradingDay =
		endDayOfWeek === 0
			? shiftDate(endDateStr, -2)
			: endDayOfWeek === 6
				? shiftDate(endDateStr, -1)
				: endDateStr;
	const symbolsToSync = symbolsArray.filter((symbol) => {
		const stat = statsBySymbol.get(symbol);
		const minStr = stat?._min.date?.toISOString().slice(0, 10);
		const maxStr = stat?._max.date?.toISOString().slice(0, 10);

		return (
			!stat ||
			stat._count.date === 0 ||
			!minStr ||
			minStr > shiftDate(startDateStr, 2) ||
			!maxStr ||
			maxStr < latestExpectedTradingDay
		);
	});

	if (symbolsToSync.length > 0) {
		await Promise.all(
			symbolsToSync.map((symbol) =>
				syncSymbolHistoryFromYahoo(symbol, fetchFrom, endDateStr),
			),
		);
	}

	// Load all stored candles for the requested range
	const rows = await db.assetPriceHistory.findMany({
		where: {
			symbol: { in: symbolsArray },
			date: { gte: fetchFromDate, lte: endDateObj },
		},
		orderBy: { date: "asc" },
	});

	const rawBySymbol: Record<string, Map<string, number>> = {};
	for (const row of rows) {
		if (!rawBySymbol[row.symbol]) {
			rawBySymbol[row.symbol] = new Map();
		}
		const dStr = row.date.toISOString().slice(0, 10);
		const normalizedPrice =
			row.currency === "GBp" ? row.closePrice * 0.01 : row.closePrice;
		rawBySymbol[row.symbol].set(dStr, normalizedPrice);
	}

	// Build forward-filled map for every calendar day in [startDateStr, endDateStr]
	const fullCalendar = generateCalendarDates(fetchFrom, endDateStr);
	const result: ForwardFilledPriceMap = {};

	for (const symbol of symbolsArray) {
		result[symbol] = {};
		const symbolQuotes = rawBySymbol[symbol] ?? new Map<string, number>();
		let lastKnownPrice = 0;

		for (const day of fullCalendar) {
			const exact = symbolQuotes.get(day);
			if (exact !== undefined && exact > 0) {
				lastKnownPrice = exact;
			}
			if (day >= startDateStr && lastKnownPrice > 0) {
				result[symbol][day] = lastKnownPrice;
			}
		}
	}

	return result;
}

async function syncSymbolHistoryFromYahoo(
	symbol: string,
	period1: string,
	period2: string,
): Promise<void> {
	try {
		// Add 1 day to period2 because Yahoo chart endpoint treats period2 as exclusive
		const exclusiveEnd = shiftDate(period2, 1);

		const chartResult = await yf.chart(
			symbol,
			{
				period1,
				period2: exclusiveEnd,
				interval: "1d",
			},
			{ validateResult: false },
		);

		// Cast Yahoo Finance chart response to explicit shape for strict TypeScript builds
		const typedResult = chartResult as YahooChartResult | null | undefined;
		const quotes = typedResult?.quotes ?? [];
		const quoteCurrency = typedResult?.meta?.currency || "PLN";
		const records = quotes

			.filter((q) => q.date && typeof q.close === "number" && q.close > 0)
			.map((q) => {
				const isoDay = new Date(q.date!).toISOString().slice(0, 10);
				return {
					symbol,
					date: new Date(`${isoDay}T00:00:00.000Z`),
					closePrice: q.close as number,
					currency: quoteCurrency,
				};
			});

		if (records.length === 0) return;

		await db.assetPriceHistory.createMany({
			data: records,
			skipDuplicates: true,
		});
	} catch (err) {
		console.error(`[HistoricalPrices] Failed to sync ${symbol}:`, err);
	}
}

function shiftDate(dateStr: string, days: number): string {
	const d = new Date(`${dateStr}T00:00:00.000Z`);
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
}

function generateCalendarDates(start: string, end: string): string[] {
	const dates: string[] = [];
	const curr = new Date(`${start}T00:00:00.000Z`);
	const last = new Date(`${end}T00:00:00.000Z`);
	while (curr <= last) {
		dates.push(curr.toISOString().slice(0, 10));
		curr.setUTCDate(curr.getUTCDate() + 1);
	}
	return dates;
}
