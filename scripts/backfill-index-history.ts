// scripts/backfill-index-history.ts
import YahooFinance from "yahoo-finance2";
import { db } from "@/lib/db";
import { formatYahooTicker } from "@/lib/market-api";

const yf = new YahooFinance({
	suppressNotices: ["yahooSurvey", "ripHistorical"],
});

// Keep macro index mappings identical to app/api/cron/hourly-prices/route.ts
const YAHOO_SYMBOLS: Record<string, string> = {
	SP500: "^GSPC",
	NASDAQ: "^IXIC",
	WIG20: "EPOL",
	DAX: "^GDAXI",
	GOLD: "GC=F",
	BTC: "BTC-USD",
};

const TICKER_MAP: Record<string, string> = {
	...YAHOO_SYMBOLS,
	"SP20.NL": "IS20.DE",
	"EIMI.UK": "EIMI.L",
	"ALAG.UK": "ALAG.L",
	"OWL.US": "OWL",
};

const EXCLUDED = new Set(["CASH", "UNKNOWN", "TEST_ETF"]);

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

function resolveSymbol(rawTicker: string): string {
	const base = rawTicker.split("_")[0].trim().toUpperCase();
	return formatYahooTicker(TICKER_MAP[base] || base);
}

async function main() {
	const endDate = new Date();
	endDate.setUTCHours(0, 0, 0, 0);

	const startDate = new Date(endDate.getTime());
	startDate.setUTCFullYear(startDate.getUTCFullYear() - 5);

	const period1 = startDate.toISOString().slice(0, 10);
	// Add 1 day because Yahoo Finance treats period2 as exclusive
	const period2 = shiftUtcDays(endDate, 1).toISOString().slice(0, 10);

	// Gather every tracked symbol from indices, existing history, and observed assets
	const [marketIndices, existingHistory, observedAssets] = await Promise.all([
		db.marketIndex.findMany({ select: { symbol: true, name: true } }),
		db.indexHistory.findMany({
			distinct: ["symbol"],
			select: { symbol: true },
		}),
		db.asset.findMany({
			where: { isObserved: true, ticker: { not: null } },
			select: { ticker: true, name: true },
		}),
	]);

	const namesBySymbol = new Map<string, string>();
	for (const sym of Object.keys(YAHOO_SYMBOLS)) {
		namesBySymbol.set(sym, sym);
	}
	for (const row of marketIndices) {
		namesBySymbol.set(row.symbol, row.name || row.symbol);
	}
	for (const row of existingHistory) {
		if (!namesBySymbol.has(row.symbol)) {
			namesBySymbol.set(row.symbol, row.symbol);
		}
	}
	for (const asset of observedAssets) {
		const ticker = asset.ticker?.trim();
		if (ticker && !namesBySymbol.has(ticker)) {
			namesBySymbol.set(ticker, asset.name || ticker);
		}
	}

	const symbols = Array.from(namesBySymbol.keys()).filter(
		(s) => s && !EXCLUDED.has(s),
	);

	console.log(
		`Backfilling ${symbols.length} symbols into IndexHistory (${period1} -> ${endDate.toISOString().slice(0, 10)})...`,
	);

	const summary: Array<{
		symbol: string;
		yahoo: string;
		fetched: number;
		inserted: number;
		minDate: string;
		maxDate: string;
		status: string;
	}> = [];

	for (const symbol of symbols) {
		const yahooSymbol = resolveSymbol(symbol);
		try {
			const rawResult = await yf.chart(
				yahooSymbol,
				{ period1, period2, interval: "1d" },
				{ validateResult: false },
			);

			const result = rawResult as YahooChartResult | null | undefined;
			const quotes = (result?.quotes || []).filter(
				(q) => q.date && typeof q.close === "number" && q.close > 0,
			);

			if (quotes.length === 0) {
				summary.push({
					symbol,
					yahoo: yahooSymbol,
					fetched: 0,
					inserted: 0,
					minDate: "-",
					maxDate: "-",
					status: "EMPTY",
				});
				continue;
			}

			// Deduplicate by UTC day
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

			// Ensure parent MarketIndex exists without overwriting live hourly cron data
			await db.marketIndex.upsert({
				where: { symbol },
				update: {},
				create: {
					symbol,
					name: namesBySymbol.get(symbol) || symbol,
					price: latestClose,
					dailyChange,
				},
			});

			const records = sortedDays.map((isoDay) => ({
				symbol,
				date: new Date(`${isoDay}T00:00:00.000Z`),
				closePrice: byDay.get(isoDay)!,
			}));

			let inserted = 0;
			const CHUNK_SIZE = 500;
			for (let i = 0; i < records.length; i += CHUNK_SIZE) {
				const chunk = records.slice(i, i + CHUNK_SIZE);
				const res = await db.indexHistory.createMany({
					data: chunk,
					skipDuplicates: true,
				});
				inserted += res.count;
			}

			summary.push({
				symbol,
				yahoo: yahooSymbol,
				fetched: records.length,
				inserted,
				minDate: sortedDays[0],
				maxDate: sortedDays[sortedDays.length - 1],
				status: "OK",
			});
		} catch (err) {
			console.error(`Failed ${symbol} (${yahooSymbol}):`, err);
			summary.push({
				symbol,
				yahoo: yahooSymbol,
				fetched: 0,
				inserted: 0,
				minDate: "-",
				maxDate: "-",
				status: "ERROR",
			});
		}
	}

	console.table(summary);
}

main()
	.catch((err) => {
		console.error("Backfill failed:", err);
		process.exitCode = 1;
	})
	.finally(async () => {
		await db.$disconnect();
	});
