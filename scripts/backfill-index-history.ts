import "dotenv/config"; // Must remain first so DATABASE_URL is loaded before importing db

import { GLOBAL_INDICES, resolveYahooSymbol } from "@/lib/market-symbols";

import YahooFinance from "yahoo-finance2";
import { db } from "@/lib/db";

const yf = new YahooFinance({
	suppressNotices: ["yahooSurvey", "ripHistorical"],
});

const EXCLUDED_TICKERS = new Set(["CASH", "UNKNOWN", "TEST_ETF"]);
const MACRO_START_DATE = "2020-01-01";
const REQUEST_DELAY_MS = 450;
const DB_CHUNK_SIZE = 500;

interface YahooChartResult {
	quotes?: Array<{
		date?: Date | string | null;
		close?: number | null;
	}>;
}

interface HistoryStats {
	minDate: Date | null;
	maxDate: Date | null;
	count: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function shiftUtcDays(date: Date, days: number): Date {
	const d = new Date(date.getTime());
	d.setUTCDate(d.getUTCDate() + days);
	return d;
}

function mergeStats(
	map: Map<string, HistoryStats>,
	symbol: string,
	minDate: Date | null,
	maxDate: Date | null,
	count: number,
) {
	const existing = map.get(symbol);
	if (!existing) {
		map.set(symbol, { minDate, maxDate, count });
		return;
	}

	map.set(symbol, {
		minDate:
			existing.minDate && minDate
				? existing.minDate < minDate
					? existing.minDate
					: minDate
				: existing.minDate || minDate,
		maxDate:
			existing.maxDate && maxDate
				? existing.maxDate > maxDate
					? existing.maxDate
					: maxDate
				: existing.maxDate || maxDate,
		count: existing.count + count,
	});
}

async function main() {
	const forceFull = process.argv.includes("--force");
	const updateLivePrices = process.argv.includes("--update-live");

	const today = new Date();
	today.setUTCHours(0, 0, 0, 0);
	const todayStr = today.toISOString().slice(0, 10);

	// Add 1 day because Yahoo Finance treats period2 as exclusive
	const exclusiveEndDate = shiftUtcDays(today, 1).toISOString().slice(0, 10);

	const fiveYearsAgo = new Date(today.getTime());
	fiveYearsAgo.setUTCFullYear(fiveYearsAgo.getUTCFullYear() - 5);
	const observedStartStr = fiveYearsAgo.toISOString().slice(0, 10);

	console.log(
		`Synchronizacja historii indeksów i obserwowanych aktywów (do ${todayStr}, force=${forceFull}, updateLive=${updateLivePrices})...`,
	);

	// Load tracked metadata and per-symbol coverage in parallel
	const [marketIndices, groupedHistory, observedAssets] = await Promise.all([
		db.marketIndex.findMany({ select: { symbol: true, name: true } }),
		db.indexHistory.groupBy({
			by: ["symbol"],
			_min: { date: true },
			_max: { date: true },
			_count: { _all: true },
		}),
		db.asset.findMany({
			where: {
				isObserved: true,
				ticker: { not: null },
				category: { notIn: ["BONDS", "CASH"] },
				portfolio: {
					user: {
						email: { not: "demo@example.com" },
						role: { in: ["ADMIN", "SUBSCRIBER"] },
					},
				},
			},
			select: { ticker: true, name: true },
		}),
	]);

	const statsBySymbol = new Map<string, HistoryStats>();
	const namesBySymbol = new Map<string, string>();

	for (const [key, cfg] of Object.entries(GLOBAL_INDICES)) {
		namesBySymbol.set(key, cfg.name);
	}
	for (const row of marketIndices) {
		const sym = row.symbol.trim().toUpperCase();
		namesBySymbol.set(sym, row.name || GLOBAL_INDICES[sym]?.name || sym);
	}
	for (const row of groupedHistory) {
		const sym = row.symbol.trim().toUpperCase();
		mergeStats(
			statsBySymbol,
			sym,
			row._min.date,
			row._max.date,
			row._count._all,
		);
		if (!namesBySymbol.has(sym)) {
			namesBySymbol.set(sym, GLOBAL_INDICES[sym]?.name || sym);
		}
	}
	for (const asset of observedAssets) {
		const sym = asset.ticker?.trim().toUpperCase();
		if (sym && !namesBySymbol.has(sym)) {
			namesBySymbol.set(sym, asset.name || sym);
		}
	}

	const symbols = Array.from(namesBySymbol.keys()).filter(
		(s) => s && !EXCLUDED_TICKERS.has(s),
	);

	const summary: Array<{
		symbol: string;
		yahoo: string;
		mode: string;
		fetched: number;
		inserted: number;
		minDate: string;
		maxDate: string;
		status: string;
	}> = [];

	for (const symbol of symbols) {
		const isMacro = Object.prototype.hasOwnProperty.call(
			GLOBAL_INDICES,
			symbol,
		);
		const targetStartStr = isMacro ? MACRO_START_DATE : observedStartStr;
		const targetStartDate = new Date(`${targetStartStr}T00:00:00.000Z`);
		// Allow 14-day margin for holidays/weekends at the start of the target window
		const minCoverageThreshold = shiftUtcDays(targetStartDate, 14);

		const stats = statsBySymbol.get(symbol);
		const hasFullHistory = Boolean(
			stats?.minDate && stats.minDate <= minCoverageThreshold,
		);
		const dbMinStr = stats?.minDate
			? stats.minDate.toISOString().slice(0, 10)
			: "-";
		const dbMaxStr = stats?.maxDate
			? stats.maxDate.toISOString().slice(0, 10)
			: null;
		const diffDays = dbMaxStr
			? Math.floor(
					(today.getTime() - new Date(`${dbMaxStr}T00:00:00.000Z`).getTime()) /
						86_400_000,
				)
			: Number.POSITIVE_INFINITY;

		if (!forceFull && hasFullHistory && diffDays <= 2) {
			summary.push({
				symbol,
				yahoo: resolveYahooSymbol(symbol) || "-",
				mode: "SKIP",
				fetched: 0,
				inserted: 0,
				minDate: dbMinStr,
				maxDate: dbMaxStr || "-",
				status: "UP_TO_DATE",
			});
			continue;
		}

		const mode =
			!forceFull && hasFullHistory && dbMaxStr && diffDays > 2
				? "INCREMENTAL"
				: "FULL";
		const fetchStartDate = mode === "INCREMENTAL" ? dbMaxStr! : targetStartStr;

		const yahooSymbol = resolveYahooSymbol(symbol);
		if (!yahooSymbol) {
			summary.push({
				symbol,
				yahoo: "-",
				mode,
				fetched: 0,
				inserted: 0,
				minDate: "-",
				maxDate: "-",
				status: "INVALID_SYMBOL",
			});
			continue;
		}

		try {
			const rawResult = await yf.chart(
				yahooSymbol,
				{
					period1: fetchStartDate,
					period2: exclusiveEndDate,
					interval: "1d",
				},
				{ validateResult: false },
			);

			const result = rawResult as YahooChartResult | null | undefined;
			const rawQuotes = (result?.quotes ?? []).filter(
				(q) => q.date && typeof q.close === "number" && q.close > 0,
			);

			// Deduplicate candles by UTC calendar day (keep latest valid close)
			const byDay = new Map<string, number>();
			for (const q of rawQuotes) {
				const isoDay = new Date(q.date!).toISOString().slice(0, 10);
				byDay.set(isoDay, q.close as number);
			}

			const sortedDays = Array.from(byDay.keys()).sort((a, b) =>
				a.localeCompare(b),
			);

			let lastValidPrice = 0;
			if (symbol === "GOLD" && mode === "INCREMENTAL") {
				// Seed reference price so the first incremental candle is also anomaly-checked
				const priorCandle = await db.indexHistory.findFirst({
					where: {
						symbol,
						date: { lt: new Date(`${fetchStartDate}T00:00:00.000Z`) },
					},
					orderBy: { date: "desc" },
					select: { closePrice: true },
				});
				if (priorCandle?.closePrice) {
					lastValidPrice = priorCandle.closePrice;
				}
			}

			const records: Array<{
				symbol: string;
				date: Date;
				closePrice: number;
			}> = [];

			for (const isoDay of sortedDays) {
				const currentPrice = byDay.get(isoDay)!;

				// Guard against anomalous bad ticks on GOLD (>30% single-day jump)
				if (symbol === "GOLD" && lastValidPrice > 0) {
					const changeRatio =
						Math.abs(currentPrice - lastValidPrice) / lastValidPrice;
					if (changeRatio > 0.3) {
						console.warn(
							`Odrzucono anomalny punkt cenowy dla ${symbol} (${isoDay}): ${currentPrice}`,
						);
						continue;
					}
					if (isoDay === todayStr && currentPrice < lastValidPrice * 0.7) {
						console.warn(
							`Pominięto niepełną dzisiejszą świecę dla ${symbol} (${isoDay}).`,
						);
						continue;
					}
				}

				lastValidPrice = currentPrice;
				records.push({
					symbol,
					date: new Date(`${isoDay}T00:00:00.000Z`),
					closePrice: currentPrice,
				});
			}

			if (records.length === 0) {
				summary.push({
					symbol,
					yahoo: yahooSymbol,
					mode,
					fetched: 0,
					inserted: 0,
					minDate: "-",
					maxDate: "-",
					status: "EMPTY",
				});
				await sleep(REQUEST_DELAY_MS);
				continue;
			}

			const latestRecord = records[records.length - 1];
			const prevRecord =
				records.length > 1 ? records[records.length - 2] : null;
			const initialDailyChange =
				prevRecord && prevRecord.closePrice > 0
					? Number(
							(
								((latestRecord.closePrice - prevRecord.closePrice) /
									prevRecord.closePrice) *
								100
							).toFixed(2),
						)
					: 0;

			// Ensure parent MarketIndex exists without overwriting live hourly cron data
			await db.marketIndex.upsert({
				where: { symbol },
				update: {},
				create: {
					symbol,
					name: namesBySymbol.get(symbol) || symbol,
					price: latestRecord.closePrice,
					dailyChange: initialDailyChange,
				},
			});

			let inserted = 0;
			for (let i = 0; i < records.length; i += DB_CHUNK_SIZE) {
				const res = await db.indexHistory.createMany({
					data: records.slice(i, i + DB_CHUNK_SIZE),
					skipDuplicates: true,
				});
				inserted += res.count;
			}

			if (updateLivePrices) {
				const recentCandles = await db.indexHistory.findMany({
					where: { symbol },
					orderBy: { date: "desc" },
					take: 2,
					select: { closePrice: true },
				});
				const latestCandle = recentCandles[0];
				const prevCandle = recentCandles[1];
				if (latestCandle) {
					const dailyChange =
						prevCandle && prevCandle.closePrice > 0
							? Number(
									(
										((latestCandle.closePrice - prevCandle.closePrice) /
											prevCandle.closePrice) *
										100
									).toFixed(2),
								)
							: 0;

					await db.marketIndex.update({
						where: { symbol },
						data: {
							name: namesBySymbol.get(symbol) || symbol,
							price: latestCandle.closePrice,
							dailyChange,
							updatedAt: new Date(),
						},
					});
				}
			}

			summary.push({
				symbol,
				yahoo: yahooSymbol,
				mode,
				fetched: records.length,
				inserted,
				minDate: records[0].date.toISOString().slice(0, 10),
				maxDate: latestRecord.date.toISOString().slice(0, 10),
				status: "OK",
			});
		} catch (err) {
			console.error(`Failed ${symbol} (${yahooSymbol}):`, err);
			summary.push({
				symbol,
				yahoo: yahooSymbol,
				mode,
				fetched: 0,
				inserted: 0,
				minDate: "-",
				maxDate: "-",
				status: "ERROR",
			});
		}

		await sleep(REQUEST_DELAY_MS);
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
