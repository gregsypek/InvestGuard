import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getLiveExchangeRate } from "@/lib/exchange-rates";
import { resolveYahooSymbol } from "@/app/lib/historical-prices";
import { revalidateTag } from "next/cache";
import yahooFinance from "yahoo-finance2";

const yf = new yahooFinance({ suppressNotices: ["yahooSurvey"] });

// Use EPOL for WIG20 and GC=F for GOLD to match historical chart scales
const YAHOO_SYMBOLS: Record<string, string> = {
	SP500: "^GSPC",
	NASDAQ: "^IXIC",
	WIG20: "EPOL",
	DAX: "^GDAXI",
	GOLD: "GC=F",
	BTC: "BTC-USD",
};

// Live Forex pairs directly from Yahoo Finance
const FX_SYMBOLS: Record<string, string> = {
	USD: "USDPLN=X",
	EUR: "EURPLN=X",
	GBP: "GBPPLN=X",
};

async function fetchQuotesResilient(symbols: string[]) {
	const cleanSymbols = Array.from(
		new Set(symbols.map((s) => s.trim()).filter(Boolean)),
	);
	if (cleanSymbols.length === 0) {
		return { quotes: [] as any[], failedSymbols: [] as string[] };
	}

	try {
		const res = await yf.quote(cleanSymbols, {}, { validateResult: false });
		const arr = Array.isArray(res) ? res : [res];
		return { quotes: arr.filter(Boolean), failedSymbols: [] as string[] };
	} catch {
		// Batch failed (e.g. one delisted/invalid symbol) — retry individually so valid tickers succeed
		const quotes: any[] = [];
		const failedSymbols: string[] = [];

		const settled = await Promise.allSettled(
			cleanSymbols.map((sym) => yf.quote(sym, {}, { validateResult: false })),
		);

		settled.forEach((item, idx) => {
			if (item.status === "fulfilled" && item.value) {
				quotes.push(item.value);
			} else {
				failedSymbols.push(cleanSymbols[idx]);
			}
		});

		return { quotes, failedSymbols };
	}
}

async function runInChunks<T>(
	tasks: Array<() => Promise<T>>,
	chunkSize = 10,
): Promise<T[]> {
	const results: T[] = [];
	for (let i = 0; i < tasks.length; i += chunkSize) {
		const batch = tasks.slice(i, i + chunkSize).map((fn) => fn());
		results.push(...(await Promise.all(batch)));
	}
	return results;
}

export async function GET(req: Request) {
	try {
		if (
			req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`
		) {
			return new Response("Unauthorized", { status: 401 });
		}

		// Fetch only real Premium/Admin portfolios (exclude synthetic seed user)
		const premiumPortfolios = await db.portfolio.findMany({
			where: {
				user: {
					role: { in: ["ADMIN", "SUBSCRIBER"] },
					email: { not: "demo@example.com" },
				},
			},
			select: {
				id: true,
				assets: {
					where: {
						ticker: { not: null },
						category: { notIn: ["BONDS", "CASH"] },
						quantity: { gt: 0 },
					},
					select: {
						id: true,
						name: true,
						ticker: true,
						quantity: true,
						isObserved: true,
					},
				},
			},
		});

		const symbolsToFetch = new Set<string>([
			...Object.values(YAHOO_SYMBOLS),
			...Object.values(FX_SYMBOLS),
		]);

		premiumPortfolios.forEach((p) =>
			p.assets.forEach((a) => {
				const raw = a.ticker?.trim();
				if (!raw || raw === "CASH" || raw === "UNKNOWN" || raw === "TEST_ETF") {
					return;
				}
				const resolved = resolveYahooSymbol(raw);
				if (resolved) symbolsToFetch.add(resolved);
			}),
		);

		const { quotes: quotesArray, failedSymbols } = await fetchQuotesResilient(
			Array.from(symbolsToFetch),
		);

		if (failedSymbols.length > 0) {
			console.warn("[CRON HOURLY] Pominięto błędne tickery:", failedSymbols);
		}

		let updatedCount = 0;
		const today = new Date();
		today.setUTCHours(0, 0, 0, 0);

		// Separate parent MarketIndex upserts from child IndexHistory upserts to prevent FK race conditions
		const marketIndexTasks = new Map<string, () => Promise<unknown>>();
		const indexHistoryTasks = new Map<string, () => Promise<unknown>>();
		const otherDbTasks: Array<() => Promise<unknown>> = [];

		const assetHistoryBatch = new Map<
			string,
			{ symbol: string; date: Date; closePrice: number; currency: string }
		>();

		// A. Stage Yahoo Market Indices
		for (const [appSymbol, yahooSymbol] of Object.entries(YAHOO_SYMBOLS)) {
			const quote = quotesArray.find((q) => q && q.symbol === yahooSymbol);
			if (!quote || !quote.regularMarketPrice) continue;

			marketIndexTasks.set(appSymbol, () =>
				db.marketIndex.upsert({
					where: { symbol: appSymbol },
					update: {
						price: quote.regularMarketPrice,
						dailyChange: quote.regularMarketChangePercent || 0,
						updatedAt: new Date(),
					},
					create: {
						symbol: appSymbol,
						name: quote.shortName || appSymbol,
						price: quote.regularMarketPrice,
						dailyChange: quote.regularMarketChangePercent || 0,
					},
				}),
			);

			indexHistoryTasks.set(appSymbol, () =>
				db.indexHistory.upsert({
					where: { symbol_date: { symbol: appSymbol, date: today } },
					update: { closePrice: quote.regularMarketPrice },
					create: {
						symbol: appSymbol,
						closePrice: quote.regularMarketPrice,
						date: today,
					},
				}),
			);
		}

		// B. Extract real-time Forex rates safely (never crash route if FX fallback fails)
		const getFxRate = async (
			symbol: string,
			code: "USD" | "EUR" | "GBP",
			staticFallback: number,
		) => {
			const q = quotesArray.find((item) => item && item.symbol === symbol);
			if (q?.regularMarketPrice && q.regularMarketPrice > 0) {
				return Number(q.regularMarketPrice);
			}
			try {
				const live = await getLiveExchangeRate(code);
				if (live?.value && live.value > 0) return Number(live.value);
			} catch (fxErr) {
				console.warn(`[CRON HOURLY] FX fallback failed for ${code}:`, fxErr);
			}
			return staticFallback;
		};

		const [gbpRate, usdRate, eurRate] = await Promise.all([
			getFxRate(FX_SYMBOLS.GBP, "GBP", 5.0),
			getFxRate(FX_SYMBOLS.USD, "USD", 4.0),
			getFxRate(FX_SYMBOLS.EUR, "EUR", 4.3),
		]);

		const ratesToUpdate = [
			{ code: "USDPLN", yahooSymbol: FX_SYMBOLS.USD, value: usdRate },
			{ code: "EURPLN", yahooSymbol: FX_SYMBOLS.EUR, value: eurRate },
			{ code: "GBPPLN", yahooSymbol: FX_SYMBOLS.GBP, value: gbpRate },
		];

		for (const rate of ratesToUpdate) {
			otherDbTasks.push(() =>
				db.exchangeRate.upsert({
					where: { code: rate.code },
					update: { value: rate.value, updatedAt: new Date() },
					create: { code: rate.code, value: rate.value, change: 0 },
				}),
			);

			assetHistoryBatch.set(rate.yahooSymbol, {
				symbol: rate.yahooSymbol,
				date: today,
				closePrice: rate.value,
				currency: "PLN",
			});
		}

		// C. Update Premium Portfolios and stage daily prices for TWR replay
		for (const portfolio of premiumPortfolios) {
			for (const asset of portfolio.assets) {
				const rawTicker = asset.ticker?.trim();
				if (!rawTicker) continue;

				const searchSymbol = resolveYahooSymbol(rawTicker);
				const quote = quotesArray.find((q) => q && q.symbol === searchSymbol);

				if (!quote || quote.regularMarketPrice == null) continue;

				const rawPrice = Number(quote.regularMarketPrice);
				if (!Number.isFinite(rawPrice) || rawPrice <= 0) continue;

				const currency = quote.currency || "PLN";
				let priceInPLN = rawPrice;

				if (currency !== "PLN") {
					if (currency === "GBp" || currency === "GBP")
						priceInPLN = rawPrice * (currency === "GBp" ? 0.01 : 1) * gbpRate;
					else if (currency === "USD") priceInPLN = rawPrice * usdRate;
					else if (currency === "EUR") priceInPLN = rawPrice * eurRate;
				}

				assetHistoryBatch.set(searchSymbol, {
					symbol: searchSymbol,
					date: today,
					closePrice: rawPrice,
					currency,
				});

				otherDbTasks.push(() =>
					db.asset.update({
						where: { id: asset.id },
						data: {
							currentValue: Number((priceInPLN * asset.quantity).toFixed(2)),
							dailyChange: quote.regularMarketChangePercent || 0,
							updatedAt: new Date(),
						},
					}),
				);

				const isMacroSymbol = Object.prototype.hasOwnProperty.call(
					YAHOO_SYMBOLS,
					rawTicker,
				);

				if (asset.isObserved && !isMacroSymbol) {
					marketIndexTasks.set(rawTicker, () =>
						db.marketIndex.upsert({
							where: { symbol: rawTicker },
							update: {
								price: rawPrice,
								dailyChange: quote.regularMarketChangePercent || 0,
								updatedAt: new Date(),
							},
							create: {
								symbol: rawTicker,
								name: asset.name,
								price: rawPrice,
								dailyChange: quote.regularMarketChangePercent || 0,
							},
						}),
					);

					indexHistoryTasks.set(rawTicker, () =>
						db.indexHistory.upsert({
							where: { symbol_date: { symbol: rawTicker, date: today } },
							update: { closePrice: rawPrice },
							create: {
								symbol: rawTicker,
								closePrice: rawPrice,
								date: today,
							},
						}),
					);
				}

				updatedCount++;
			}

			otherDbTasks.push(() =>
				db.portfolio.update({
					where: { id: portfolio.id },
					data: { lastRefreshedAt: new Date() },
				}),
			);
		}

		// 1. Upsert parent MarketIndex rows first so FK constraints are satisfied
		await runInChunks(Array.from(marketIndexTasks.values()), 10);

		// 2. Upsert child IndexHistory rows and remaining asset/FX updates
		await runInChunks(Array.from(indexHistoryTasks.values()), 10);
		await runInChunks(otherDbTasks, 10);

		// 3. Persist today's native quotes in AssetPriceHistory without blocking cron completion
		const historyRecords = Array.from(assetHistoryBatch.values());
		if (historyRecords.length > 0) {
			try {
				await db.assetPriceHistory.deleteMany({
					where: {
						date: today,
						symbol: { in: historyRecords.map((r) => r.symbol) },
					},
				});
				await db.assetPriceHistory.createMany({
					data: historyRecords,
					skipDuplicates: true,
				});
			} catch (histErr) {
				console.warn("[CRON HOURLY] AssetPriceHistory write skipped:", histErr);
			}
		}

		revalidateTag("indices", "max");
		revalidateTag("market-history", "max");

		return NextResponse.json({
			success: true,
			updatedCount,
			failedSymbols,
			message: `Pobrano dane dla indeksów i ${updatedCount} aktywów Premium (Kurs USD: ${usdRate.toFixed(4)} PLN).`,
		});
	} catch (error) {
		const errMsg = error instanceof Error ? error.message : "Błąd serwera";
		console.error("[CRON HOURLY] Błąd:", error);
		return NextResponse.json(
			{ success: false, error: errMsg },
			{ status: 500 },
		);
	}
}
