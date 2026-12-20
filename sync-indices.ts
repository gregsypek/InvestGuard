import "dotenv/config";

import { GLOBAL_INDICES, resolveYahooSymbol } from "./lib/market-symbols";

import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import YahooFinance from "yahoo-finance2";

const yahooFinance = new YahooFinance({
	suppressNotices: ["yahooSurvey", "ripHistorical"],
});

const EXCLUDED_TICKERS = new Set(["CASH", "UNKNOWN", "TEST_ETF"]);

// Single source of truth from market-symbols.ts prevents scale mismatches with hourly cron
const INDICES_TO_SYNC = Object.entries(GLOBAL_INDICES).map(([id, cfg]) => ({
	id,
	name: cfg.name,
	yahooSymbol: cfg.yahooSymbol,
}));

const prisma = new PrismaClient({
	adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

interface YahooChartResult {
	quotes?: Array<{
		date?: Date | string | null;
		close?: number | null;
	}>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function shiftUtcDays(date: Date, days: number): Date {
	const d = new Date(date.getTime());
	d.setUTCDate(d.getUTCDate() + days);
	return d;
}

async function main() {
	const defaultStartDate = "2020-01-01";
	const today = new Date();
	today.setUTCHours(0, 0, 0, 0);

	const todayStr = today.toISOString().slice(0, 10);
	// Add 1 day because Yahoo Finance treats period2 as exclusive
	const exclusiveEndDate = shiftUtcDays(today, 1).toISOString().slice(0, 10);

	console.log(`🌐 Sprawdzanie i aktualizacja indeksów (do ${todayStr})...`);

	for (const index of INDICES_TO_SYNC) {
		const [existingCount, latestDbRecord] = await Promise.all([
			prisma.indexHistory.count({ where: { symbol: index.id } }),
			prisma.indexHistory.findFirst({
				where: { symbol: index.id },
				orderBy: { date: "desc" },
				select: { date: true },
			}),
		]);

		const isFullBackfill = existingCount <= 50 || !latestDbRecord;
		let fetchStartDate = defaultStartDate;

		if (!isFullBackfill && latestDbRecord) {
			const diffMs = today.getTime() - latestDbRecord.date.getTime();
			const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

			// Skip completely if index already has fresh data (within last 2 days / weekend)
			if (diffDays <= 2) {
				console.log(
					`⏭️ ${index.id} jest już aktualny (${existingCount} dni, ostatni: ${latestDbRecord.date.toISOString().slice(0, 10)}). Pomijam.`,
				);
				continue;
			}

			fetchStartDate = latestDbRecord.date.toISOString().slice(0, 10);
			console.log(
				`🔄 Przyrostowa aktualizacja ${index.id} od ${fetchStartDate}...`,
			);
		} else if (existingCount > 0) {
			console.log(
				`🧹 Czyszczenie niepełnej historii dla ${index.id} (${existingCount} rekordów)...`,
			);
			await prisma.indexHistory.deleteMany({ where: { symbol: index.id } });
		}

		const minRequiredRecords = isFullBackfill ? 10 : 1;

		try {
			console.log(
				`Próba pobierania: ${index.id} (źródło: ${index.yahooSymbol}, od ${fetchStartDate})...`,
			);

			const rawResult = await yahooFinance.chart(
				index.yahooSymbol,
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
			const cleanedQuotes: {
				symbol: string;
				date: Date;
				closePrice: number;
			}[] = [];

			for (const quoteDateStr of sortedDays) {
				const currentPrice = byDay.get(quoteDateStr)!;

				// Guard against anomalous bad ticks on GOLD (>30% single-day jump)
				if (index.id === "GOLD" && lastValidPrice > 0) {
					const changeRatio =
						Math.abs(currentPrice - lastValidPrice) / lastValidPrice;
					if (changeRatio > 0.3) {
						console.warn(
							`⚠️ Odrzucono anomalny punkt cenowy dla ${index.id} (${quoteDateStr}): ${currentPrice}`,
						);
						continue;
					}

					if (
						quoteDateStr === todayStr &&
						currentPrice < lastValidPrice * 0.7
					) {
						console.warn(
							`⚠️ Pominięto niepełną dzisiejszą świecę dla ${index.id}.`,
						);
						continue;
					}
				}

				lastValidPrice = currentPrice;
				cleanedQuotes.push({
					symbol: index.id,
					date: new Date(`${quoteDateStr}T00:00:00.000Z`),
					closePrice: currentPrice,
				});
			}

			if (cleanedQuotes.length >= minRequiredRecords) {
				await prisma.indexHistory.createMany({
					data: cleanedQuotes,
					skipDuplicates: true,
				});

				// Fetch the 2 latest candles from DB to compute accurate dailyChange
				const recentCandles = await prisma.indexHistory.findMany({
					where: { symbol: index.id },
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

					await prisma.marketIndex.upsert({
						where: { symbol: index.id },
						update: {
							name: index.name,
							price: latestCandle.closePrice,
							dailyChange,
							updatedAt: new Date(),
						},
						create: {
							symbol: index.id,
							name: index.name,
							price: latestCandle.closePrice,
							dailyChange,
							updatedAt: new Date(),
						},
					});

					console.log(
						`💾 Zapisano ${cleanedQuotes.length} rekordów w IndexHistory oraz zaktualizowano MarketIndex dla ${index.id} (${latestCandle.closePrice}, ${dailyChange}%).`,
					);
				}
			} else {
				console.error(`❌ Brak wystarczających danych dla ${index.id}.`);
			}
		} catch (err) {
			console.error(
				`❌ Nie udało się pobrać danych dla ${index.id} (${index.yahooSymbol}):`,
				err,
			);
		}

		await sleep(500);
	}

	// Backfill 5-year history only for real ADMIN/SUBSCRIBER users' observed market assets
	const observedAssets = await prisma.asset.findMany({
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
	});

	const seenObserved = new Set<string>();
	const fiveYearsAgo = new Date(today.getTime());
	fiveYearsAgo.setUTCFullYear(fiveYearsAgo.getUTCFullYear() - 5);
	const observedStartStr = fiveYearsAgo.toISOString().slice(0, 10);
	const minCheckDate = shiftUtcDays(fiveYearsAgo, 14);

	for (const asset of observedAssets) {
		const symbolKey = asset.ticker?.trim().toUpperCase();
		if (
			!symbolKey ||
			EXCLUDED_TICKERS.has(symbolKey) ||
			seenObserved.has(symbolKey)
		) {
			continue;
		}
		seenObserved.add(symbolKey);

		const existing = await prisma.indexHistory.aggregate({
			where: { symbol: symbolKey },
			_min: { date: true },
			_count: { _all: true },
		});

		if (existing._min.date && existing._min.date <= minCheckDate) {
			console.log(
				`⏭️ Walor ${symbolKey} ma już pełną 5-letnią historię (${existing._count._all} dni). Pomijam.`,
			);
			continue;
		}

		const yahooSymbol = resolveYahooSymbol(symbolKey);
		if (!yahooSymbol) continue;

		try {
			const rawRes = await yahooFinance.chart(
				yahooSymbol,
				{
					period1: observedStartStr,
					period2: exclusiveEndDate,
					interval: "1d",
				},
				{ validateResult: false },
			);

			const res = rawRes as YahooChartResult | null | undefined;
			const quotes = (res?.quotes ?? []).filter(
				(q) => q.date && typeof q.close === "number" && q.close > 0,
			);

			if (quotes.length > 0) {
				const byDay = new Map<string, number>();
				for (const q of quotes) {
					const isoDay = new Date(q.date!).toISOString().slice(0, 10);
					byDay.set(isoDay, q.close as number);
				}

				const sortedDays = Array.from(byDay.keys()).sort((a, b) =>
					a.localeCompare(b),
				);
				const latestClose = byDay.get(sortedDays[sortedDays.length - 1])!;
				const prevClose =
					sortedDays.length > 1
						? byDay.get(sortedDays[sortedDays.length - 2])!
						: null;
				const dailyChange =
					prevClose && prevClose > 0
						? Number((((latestClose - prevClose) / prevClose) * 100).toFixed(2))
						: 0;

				// Do not overwrite live hourly cron data for already tracked MarketIndex rows
				await prisma.marketIndex.upsert({
					where: { symbol: symbolKey },
					update: {},
					create: {
						symbol: symbolKey,
						name: asset.name || symbolKey,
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
				for (let i = 0; i < records.length; i += CHUNK_SIZE) {
					await prisma.indexHistory.createMany({
						data: records.slice(i, i + CHUNK_SIZE),
						skipDuplicates: true,
					});
				}

				console.log(
					`✅ Dociągnięto ${records.length} dni dla ${symbolKey} (${yahooSymbol}).`,
				);
			}
		} catch {
			console.warn(
				`⚠️ Nie udało się pobrać historii dla ${symbolKey} (${yahooSymbol}).`,
			);
		}
		await sleep(400);
	}

	console.log("🎉 Sukces! Synchronizacja zakończona.");
}

main()
	.catch((e) => {
		console.error("Krytyczny Błąd Skryptu:", e);
		process.exitCode = 1;
	})
	.finally(async () => {
		await prisma.$disconnect();
	});
