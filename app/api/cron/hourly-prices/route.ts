import { GLOBAL_INDICES, resolveYahooSymbol } from "@/lib/market-symbols";

import { NextResponse } from "next/server";
import YahooFinance from "yahoo-finance2";
import { db } from "@/lib/db";
// import { getLiveExchangeRate } from "@/lib/exchange-rates";
// import { revalidateTag } from "next/cache";
import { getLiveExchangeRate } from "@/lib/exchange-rates";
import { rebuildPortfolioHistory } from "@/lib/portfolio-replay";
import { revalidateTag } from "next/cache";

const yf = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

const FX_SYMBOLS: Record<"USD" | "EUR" | "GBP", string> = {
	USD: "USDPLN=X",
	EUR: "EURPLN=X",
	GBP: "GBPPLN=X",
};

const EXCLUDED_TICKERS = new Set(["CASH", "UNKNOWN", "TEST_ETF"]);

interface YahooQuoteItem {
	symbol?: string;
	regularMarketPrice?: number | null;
	regularMarketChangePercent?: number | null;
	currency?: string | null;
	shortName?: string | null;
	longName?: string | null;
}

function parseCurrencyMultiplier(rawCurrency?: string | null): {
	fxCode: string;
	multiplier: number;
} {
	const trimmed = (rawCurrency || "PLN").trim();
	// London quotes are commonly returned in pence (GBp / GBX)
	if (trimmed === "GBp" || trimmed === "GBX") {
		return { fxCode: "GBP", multiplier: 0.01 };
	}
	return { fxCode: trimmed.toUpperCase(), multiplier: 1 };
}

async function fetchQuotesResilient(symbols: string[]): Promise<{
	quotesBySymbol: Map<string, YahooQuoteItem>;
	failedSymbols: string[];
}> {
	const cleanSymbols = Array.from(
		new Set(symbols.map((s) => s.trim()).filter(Boolean)),
	);
	const quotesBySymbol = new Map<string, YahooQuoteItem>();

	if (cleanSymbols.length === 0) {
		return { quotesBySymbol, failedSymbols: [] };
	}

	try {
		const res = await yf.quote(cleanSymbols, {}, { validateResult: false });
		const arr = (Array.isArray(res) ? res : [res]) as Array<
			YahooQuoteItem | null | undefined
		>;
		for (const item of arr) {
			if (item?.symbol) {
				quotesBySymbol.set(item.symbol.trim().toUpperCase(), item);
			}
		}
		return { quotesBySymbol, failedSymbols: [] };
	} catch {
		// Batch failed (e.g. one delisted/invalid symbol) — retry individually so valid tickers succeed
		const failedSymbols: string[] = [];
		const settled = await Promise.allSettled(
			cleanSymbols.map((sym) => yf.quote(sym, {}, { validateResult: false })),
		);

		settled.forEach((item, idx) => {
			if (item.status === "fulfilled" && item.value) {
				const q = item.value as YahooQuoteItem;
				if (q.symbol) {
					quotesBySymbol.set(q.symbol.trim().toUpperCase(), q);
					return;
				}
			}
			failedSymbols.push(cleanSymbols[idx]);
		});

		return { quotesBySymbol, failedSymbols };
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
			!process.env.CRON_SECRET ||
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
			...Object.values(GLOBAL_INDICES).map((cfg) => cfg.yahooSymbol),
			...Object.values(FX_SYMBOLS),
		]);

		for (const p of premiumPortfolios) {
			for (const a of p.assets) {
				const normalized = a.ticker?.trim().toUpperCase();
				if (!normalized || EXCLUDED_TICKERS.has(normalized)) continue;
				const resolved = resolveYahooSymbol(normalized);
				if (resolved) symbolsToFetch.add(resolved);
			}
		}

		const { quotesBySymbol, failedSymbols } = await fetchQuotesResilient(
			Array.from(symbolsToFetch),
		);
		const allFailedSymbols = new Set<string>(failedSymbols);

		if (allFailedSymbols.size > 0) {
			console.warn(
				"[CRON HOURLY] Pominięto błędne tickery:",
				Array.from(allFailedSymbols),
			);
		}

		let updatedCount = 0;
		const now = new Date();
		const today = new Date(now.getTime());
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
		for (const [appSymbol, config] of Object.entries(GLOBAL_INDICES)) {
			const quote = quotesBySymbol.get(config.yahooSymbol.toUpperCase());
			const price = Number(quote?.regularMarketPrice);
			if (!quote || !Number.isFinite(price) || price <= 0) {
				allFailedSymbols.add(config.yahooSymbol);
				continue;
			}

			const dailyChange = Number(quote.regularMarketChangePercent || 0);

			marketIndexTasks.set(appSymbol, () =>
				db.marketIndex.upsert({
					where: { symbol: appSymbol },
					update: {
						price,
						dailyChange,
						updatedAt: now,
					},
					create: {
						symbol: appSymbol,
						name: quote.shortName || config.name,
						price,
						dailyChange,
					},
				}),
			);

			indexHistoryTasks.set(appSymbol, () =>
				db.indexHistory.upsert({
					where: { symbol_date: { symbol: appSymbol, date: today } },
					update: { closePrice: price },
					create: {
						symbol: appSymbol,
						closePrice: price,
						date: today,
					},
				}),
			);
		}

		// B. Resolve base Forex rates without polluting ExchangeRate/history with fake constants
		const fxRates = new Map<string, number>([["PLN", 1]]);

		await Promise.all(
			(
				Object.entries(FX_SYMBOLS) as Array<["USD" | "EUR" | "GBP", string]>
			).map(async ([code, fxSymbol]) => {
				const q = quotesBySymbol.get(fxSymbol.toUpperCase());
				let freshRate = Number(q?.regularMarketPrice);

				if (!Number.isFinite(freshRate) || freshRate <= 0) {
					try {
						const live = await getLiveExchangeRate(code);
						freshRate = Number(live?.value);
					} catch (fxErr) {
						console.warn(
							`[CRON HOURLY] FX fallback failed for ${code}:`,
							fxErr,
						);
						freshRate = NaN;
					}
				}

				if (Number.isFinite(freshRate) && freshRate > 0) {
					fxRates.set(code, freshRate);
					const rateCode = `${code}PLN`;

					otherDbTasks.push(() =>
						db.exchangeRate.upsert({
							where: { code: rateCode },
							update: { value: freshRate, updatedAt: now },
							create: { code: rateCode, value: freshRate, change: 0 },
						}),
					);

					assetHistoryBatch.set(fxSymbol, {
						symbol: fxSymbol,
						date: today,
						closePrice: freshRate,
						currency: "PLN",
					});
					return;
				}

				// Keep last stored rate in memory solely for asset valuation; never overwrite history
				const stored = await db.exchangeRate.findUnique({
					where: { code: `${code}PLN` },
					select: { value: true },
				});
				if (stored?.value && stored.value > 0) {
					fxRates.set(code, stored.value);
				} else {
					allFailedSymbols.add(fxSymbol);
				}
			}),
		);

		// Fetch any non-USD/EUR/GBP currencies present in portfolios in one extra batch
		const missingFxCodes = new Set<string>();
		for (const portfolio of premiumPortfolios) {
			for (const asset of portfolio.assets) {
				const normalized = asset.ticker?.trim().toUpperCase();
				if (!normalized || EXCLUDED_TICKERS.has(normalized)) continue;
				const searchSymbol = resolveYahooSymbol(normalized);
				const quote = quotesBySymbol.get(searchSymbol.toUpperCase());
				if (!quote || quote.regularMarketPrice == null) continue;
				const { fxCode } = parseCurrencyMultiplier(quote.currency);
				if (fxCode !== "PLN" && !fxRates.has(fxCode)) {
					missingFxCodes.add(fxCode);
				}
			}
		}

		if (missingFxCodes.size > 0) {
			const extraEntries = Array.from(missingFxCodes).map((code) => ({
				code,
				symbol: `${code}PLN=X`,
			}));
			const extraFx = await fetchQuotesResilient(
				extraEntries.map((item) => item.symbol),
			);
			for (const { code, symbol } of extraEntries) {
				const fxQuote = extraFx.quotesBySymbol.get(symbol.toUpperCase());
				const fxVal = Number(fxQuote?.regularMarketPrice);
				if (Number.isFinite(fxVal) && fxVal > 0) {
					fxRates.set(code, fxVal);
				}
			}

			const stillMissing = Array.from(missingFxCodes).filter(
				(code) => !fxRates.has(code),
			);
			if (stillMissing.length > 0) {
				const settled = await Promise.allSettled(
					stillMissing.map((code) => getLiveExchangeRate(code)),
				);
				settled.forEach((res, idx) => {
					if (
						res.status === "fulfilled" &&
						res.value?.value &&
						Number(res.value.value) > 0
					) {
						fxRates.set(stillMissing[idx], Number(res.value.value));
					}
				});
			}
		}

		// C. Update Premium Portfolios and stage daily prices for TWR replay
		const updatedPortfolioIds = new Set<string>();
		for (const portfolio of premiumPortfolios) {
			let portfolioUpdated = false;
			for (const asset of portfolio.assets) {
				const normalizedTicker = asset.ticker?.trim().toUpperCase();
				if (!normalizedTicker || EXCLUDED_TICKERS.has(normalizedTicker)) {
					continue;
				}

				const searchSymbol = resolveYahooSymbol(normalizedTicker);
				const quote = quotesBySymbol.get(searchSymbol.toUpperCase());
				const rawPrice = Number(quote?.regularMarketPrice);
				if (!quote || !Number.isFinite(rawPrice) || rawPrice <= 0) {
					allFailedSymbols.add(searchSymbol);
					continue;
				}

				const rawCurrency = (quote.currency || "PLN").trim();
				const { fxCode, multiplier } = parseCurrencyMultiplier(rawCurrency);
				const fxRate = fxRates.get(fxCode);
				if (!fxRate || fxRate <= 0) {
					console.warn(
						`[CRON HOURLY] Brak kursu ${fxCode}PLN — pominięto ${searchSymbol}`,
					);
					allFailedSymbols.add(`${fxCode}PLN=X`);
					continue;
				}

				const priceInPLN = rawPrice * multiplier * fxRate;
				const dailyChange = Number(quote.regularMarketChangePercent || 0);

				assetHistoryBatch.set(searchSymbol, {
					symbol: searchSymbol,
					date: today,
					closePrice: rawPrice,
					currency: rawCurrency,
				});

				otherDbTasks.push(() =>
					db.asset.update({
						where: { id: asset.id },
						data: {
							currentValue: Number((priceInPLN * asset.quantity).toFixed(2)),
							dailyChange,
							updatedAt: now,
						},
					}),
				);

				const isMacroSymbol = Object.prototype.hasOwnProperty.call(
					GLOBAL_INDICES,
					normalizedTicker,
				);

				if (asset.isObserved && !isMacroSymbol) {
					marketIndexTasks.set(normalizedTicker, () =>
						db.marketIndex.upsert({
							where: { symbol: normalizedTicker },
							update: {
								price: rawPrice,
								dailyChange,
								updatedAt: now,
							},
							create: {
								symbol: normalizedTicker,
								name: asset.name,
								price: rawPrice,
								dailyChange,
							},
						}),
					);

					indexHistoryTasks.set(normalizedTicker, () =>
						db.indexHistory.upsert({
							where: {
								symbol_date: { symbol: normalizedTicker, date: today },
							},
							update: { closePrice: rawPrice },
							create: {
								symbol: normalizedTicker,
								closePrice: rawPrice,
								date: today,
							},
						}),
					);
				}

				updatedCount++;
				portfolioUpdated = true;
			}

			if (portfolioUpdated) {
				updatedPortfolioIds.add(portfolio.id);
			}

			otherDbTasks.push(() =>
				db.portfolio.update({
					where: { id: portfolio.id },
					data: { lastRefreshedAt: now },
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

		// Rebuild today's PortfolioSnapshot rows so charts match updated Asset values
		if (updatedPortfolioIds.size > 0) {
			const rebuildTasks = Array.from(updatedPortfolioIds).map(
				(portfolioId) => async () => {
					try {
						await rebuildPortfolioHistory(portfolioId);
					} catch (rebuildErr) {
						console.warn(
							`[CRON HOURLY] Snapshot rebuild skipped for ${portfolioId}:`,
							rebuildErr,
						);
					}
				},
			);
			await runInChunks(rebuildTasks, 2);
		}

		revalidateTag("indices", "max");
		revalidateTag("market-history", "max");
		revalidateTag("snapshots", "max");

		const usdInfo = fxRates.has("USD")
			? `${fxRates.get("USD")!.toFixed(4)} PLN`
			: "brak";

		return NextResponse.json({
			success: true,
			updatedCount,
			failedSymbols: Array.from(allFailedSymbols),
			message: `Pobrano dane dla indeksów i ${updatedCount} aktywów Premium (Kurs USD: ${usdInfo}).`,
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
