"use server";

import { GLOBAL_INDICES, resolveYahooSymbol } from "@/lib/market-symbols";
import { revalidatePath, revalidateTag } from "next/cache";

import YahooFinance from "yahoo-finance2";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { getLiveExchangeRate } from "../exchange-rates";
import { rebuildPortfolioHistory } from "@/lib/portfolio-replay";

const yahooFinance = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

const BASE_FX_SYMBOLS: Record<"USD" | "EUR" | "GBP", string> = {
	USD: "USDPLN=X",
	EUR: "EURPLN=X",
	GBP: "GBPPLN=X",
};

const EXCLUDED_TICKERS = new Set(["CASH", "UNKNOWN", "TEST_ETF"]);
const FREE_USER_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours
const INDICES_TTL_MS = 15 * 60 * 1000; // 15 minutes

interface YahooQuoteItem {
	symbol?: string;
	regularMarketPrice?: number | null;
	regularMarketChangePercent?: number | null;
	currency?: string | null;
	longName?: string | null;
	shortName?: string | null;
}

interface PortfolioForRefresh {
	id: string;
	lastRefreshedAt: Date | null;
	assets: Array<{
		id: string;
		name: string;
		ticker: string | null;
		category: string;
		quantity: number;
	}>;
}

export interface RefreshPricesResult {
	success?: string;
	error?: string;
	updatedAssets?: number;
	updatedPortfolios?: number;
	skippedPortfolios?: number;
	updatedIndices?: number;
	failedSymbols?: string[];
}

function isPremiumRole(role?: string | null): boolean {
	return role === "ADMIN" || role === "SUBSCRIBER";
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
		const raw = await yahooFinance.quote(
			cleanSymbols,
			{},
			{ validateResult: false },
		);
		const arr = (Array.isArray(raw) ? raw : [raw]) as Array<
			YahooQuoteItem | null | undefined
		>;
		for (const item of arr) {
			if (item?.symbol) {
				quotesBySymbol.set(item.symbol.trim().toUpperCase(), item);
			}
		}
		return { quotesBySymbol, failedSymbols: [] };
	} catch {
		// Batch failed (e.g., one delisted/invalid ticker) — retry individually so valid symbols succeed
		const failedSymbols: string[] = [];
		const settled = await Promise.allSettled(
			cleanSymbols.map((sym) =>
				yahooFinance.quote(sym, {}, { validateResult: false }),
			),
		);

		settled.forEach((result, idx) => {
			if (result.status === "fulfilled" && result.value) {
				const item = result.value as YahooQuoteItem;
				if (item.symbol) {
					quotesBySymbol.set(item.symbol.trim().toUpperCase(), item);
					return;
				}
			}
			failedSymbols.push(cleanSymbols[idx]);
		});

		return { quotesBySymbol, failedSymbols };
	}
}

async function refreshPortfoliosInternal(
	portfolios: PortfolioForRefresh[],
	role?: string | null,
): Promise<RefreshPricesResult> {
	if (portfolios.length === 0) {
		return { error: "Brak portfeli do aktualizacji." };
	}

	const now = new Date();
	const cooldownCutoff = new Date(now.getTime() - FREE_USER_COOLDOWN_MS);
	const isPremium = isPremiumRole(role);

	const eligiblePortfolios = isPremium
		? portfolios
		: portfolios.filter(
				(p) => !p.lastRefreshedAt || p.lastRefreshedAt <= cooldownCutoff,
			);
	const skippedPortfolios = portfolios.length - eligiblePortfolios.length;

	if (eligiblePortfolios.length === 0) {
		return {
			error:
				"Wykorzystano limit. Następna darmowa aktualizacja za kilka godzin.",
			skippedPortfolios,
		};
	}

	// 1. Determine which global indices are missing or older than the 15-minute TTL
	const allIndexKeys = Object.keys(GLOBAL_INDICES);
	const existingIndices = await db.marketIndex.findMany({
		where: { symbol: { in: allIndexKeys } },
		select: { symbol: true, updatedAt: true },
	});

	const indicesFreshCutoff = new Date(now.getTime() - INDICES_TTL_MS);
	const freshIndexSymbols = new Set(
		existingIndices
			.filter((idx) => idx.updatedAt > indicesFreshCutoff)
			.map((idx) => idx.symbol),
	);
	const staleIndexKeys = allIndexKeys.filter(
		(key) => !freshIndexSymbols.has(key),
	);

	// 2. Collect updatable open market positions across all eligible portfolios
	const updatableEntries: Array<{
		portfolioId: string;
		asset: PortfolioForRefresh["assets"][number];
		searchSymbol: string;
	}> = [];
	const symbolsToFetch = new Set<string>();

	for (const portfolio of eligiblePortfolios) {
		for (const asset of portfolio.assets) {
			const rawTicker = asset.ticker?.trim();
			if (
				!rawTicker ||
				EXCLUDED_TICKERS.has(rawTicker.toUpperCase()) ||
				asset.category === "BONDS" ||
				asset.category === "CASH" ||
				asset.quantity <= 0
			) {
				continue;
			}
			const searchSymbol = resolveYahooSymbol(rawTicker);
			if (!searchSymbol) continue;
			updatableEntries.push({
				portfolioId: portfolio.id,
				asset,
				searchSymbol,
			});
			symbolsToFetch.add(searchSymbol);
		}
	}

	// Include base FX pairs only when we actually have assets to price
	if (updatableEntries.length > 0) {
		for (const fxSymbol of Object.values(BASE_FX_SYMBOLS)) {
			symbolsToFetch.add(fxSymbol);
		}
	}

	// Merge stale global indices into the same single batch Yahoo request
	for (const key of staleIndexKeys) {
		symbolsToFetch.add(GLOBAL_INDICES[key].yahooSymbol);
	}

	// Nothing to fetch from Yahoo — keep existing cached values and return early
	if (symbolsToFetch.size === 0) {
		return {
			success:
				"Dane rynkowe są już aktualne (indeksy odświeżano w ostatnich 15 min).",
			updatedAssets: 0,
			updatedPortfolios: 0,
			skippedPortfolios,
			updatedIndices: 0,
		};
	}

	// 3. Single resilient batch call to Yahoo Finance
	const { quotesBySymbol, failedSymbols } = await fetchQuotesResilient(
		Array.from(symbolsToFetch),
	);
	const allFailedSymbols = new Set<string>(failedSymbols);

	// 4. Build FX rate lookup from the batch response and fetch any unexpected foreign currencies once
	const today = new Date(now.getTime());
	today.setUTCHours(0, 0, 0, 0);
	const fxRates = new Map<string, number>([["PLN", 1]]);
	const dbTasks: Array<() => Promise<unknown>> = [];
	const assetHistoryBatch = new Map<
		string,
		{ symbol: string; date: Date; closePrice: number; currency: string }
	>();

	for (const [code, fxSymbol] of Object.entries(BASE_FX_SYMBOLS)) {
		const fxQuote = quotesBySymbol.get(fxSymbol.toUpperCase());
		const fxVal = Number(fxQuote?.regularMarketPrice);
		if (Number.isFinite(fxVal) && fxVal > 0) {
			fxRates.set(code, fxVal);
			const rateCode = `${code}PLN`;
			dbTasks.push(() =>
				db.exchangeRate.upsert({
					where: { code: rateCode },
					update: { value: fxVal, updatedAt: now },
					create: { code: rateCode, value: fxVal, change: 0 },
				}),
			);
			assetHistoryBatch.set(fxSymbol, {
				symbol: fxSymbol,
				date: today,
				closePrice: fxVal,
				currency: "PLN",
			});
		}
	}

	const missingFxCodes = new Set<string>();
	for (const { searchSymbol } of updatableEntries) {
		const quote = quotesBySymbol.get(searchSymbol.toUpperCase());
		if (!quote || quote.regularMarketPrice == null) continue;
		const { fxCode } = parseCurrencyMultiplier(quote.currency);
		if (fxCode !== "PLN" && !fxRates.has(fxCode)) {
			missingFxCodes.add(fxCode);
		}
	}

	// One extra batch solely for non-USD/EUR/GBP currencies (if any asset uses them)
	const extraFxSymbols = Array.from(missingFxCodes)
		.map((code) => ({ code, symbol: `${code}PLN=X` }))
		.filter(({ symbol }) => !symbolsToFetch.has(symbol));

	if (extraFxSymbols.length > 0) {
		const extraFx = await fetchQuotesResilient(
			extraFxSymbols.map((item) => item.symbol),
		);
		for (const { code, symbol } of extraFxSymbols) {
			const fxQuote = extraFx.quotesBySymbol.get(symbol.toUpperCase());
			const fxVal = Number(fxQuote?.regularMarketPrice);
			if (Number.isFinite(fxVal) && fxVal > 0) {
				fxRates.set(code, fxVal);
			}
		}
	}

	// Fallback via getLiveExchangeRate once per still-missing currency
	const unresolvedFxCodes = Array.from(missingFxCodes).filter(
		(code) => !fxRates.has(code),
	);
	if (unresolvedFxCodes.length > 0) {
		const fallbackSettled = await Promise.allSettled(
			unresolvedFxCodes.map((code) => getLiveExchangeRate(code)),
		);
		fallbackSettled.forEach((res, idx) => {
			if (
				res.status === "fulfilled" &&
				res.value?.value &&
				Number(res.value.value) > 0
			) {
				fxRates.set(unresolvedFxCodes[idx], Number(res.value.value));
			}
		});
	}

	// 5. Stage asset valuation updates (skip any asset whose FX rate could not be resolved)
	let updatedAssets = 0;
	const updatedPortfolioIds = new Set<string>();
	for (const { portfolioId, asset, searchSymbol } of updatableEntries) {
		const quote = quotesBySymbol.get(searchSymbol.toUpperCase());
		const rawPrice = Number(quote?.regularMarketPrice);
		if (!quote || !Number.isFinite(rawPrice) || rawPrice <= 0) {
			allFailedSymbols.add(searchSymbol);
			continue;
		}

		const { fxCode, multiplier } = parseCurrencyMultiplier(quote.currency);
		const fxRate = fxRates.get(fxCode);
		if (!fxRate || fxRate <= 0) {
			console.warn(
				`[refreshPrices] Missing FX rate ${fxCode}PLN — skipped ${searchSymbol}`,
			);
			allFailedSymbols.add(`${fxCode}PLN=X`);
			continue;
		}

		const rawCurrency = (quote.currency || "PLN").trim();
		const priceInPLN = rawPrice * multiplier * fxRate;
		const nextValue = Number((priceInPLN * asset.quantity).toFixed(2));
		const dailyChange = Number(quote.regularMarketChangePercent || 0);
		const nextName = quote.longName || quote.shortName || asset.name;

		assetHistoryBatch.set(searchSymbol, {
			symbol: searchSymbol,
			date: today,
			closePrice: rawPrice,
			currency: rawCurrency,
		});

		dbTasks.push(() =>
			db.asset.update({
				where: { id: asset.id },
				data: {
					currentValue: nextValue,
					dailyChange,
					name: nextName,
					updatedAt: now,
				},
			}),
		);
		updatedPortfolioIds.add(portfolioId);
		updatedAssets++;
	}

	// 6. Stage stale global market index updates
	let updatedIndices = 0;
	for (const indexKey of staleIndexKeys) {
		const config = GLOBAL_INDICES[indexKey];
		const quote = quotesBySymbol.get(config.yahooSymbol.toUpperCase());
		const price = Number(quote?.regularMarketPrice);
		if (!quote || !Number.isFinite(price) || price <= 0) {
			allFailedSymbols.add(config.yahooSymbol);
			continue;
		}

		const dailyChange = Number(quote.regularMarketChangePercent || 0);
		const marketName = quote.longName || quote.shortName || config.name;

		dbTasks.push(() =>
			db.marketIndex.upsert({
				where: { symbol: indexKey },
				update: {
					price,
					dailyChange,
					updatedAt: now,
				},
				create: {
					symbol: indexKey,
					name: marketName,
					price,
					dailyChange,
				},
			}),
		);
		updatedIndices++;
	}

	// Avoid consuming a free user's 6h cooldown when Yahoo failed for every requested asset
	const shouldUpdateTimestamps =
		updatableEntries.length === 0 || updatedAssets > 0;
	if (shouldUpdateTimestamps) {
		for (const portfolio of eligiblePortfolios) {
			dbTasks.push(() =>
				db.portfolio.update({
					where: { id: portfolio.id },
					data: { lastRefreshedAt: now },
				}),
			);
		}
	}

	if (dbTasks.length > 0) {
		await runInChunks(dbTasks, 10);
	}

	// Persist today's native quotes so replay snapshots stay aligned with live Asset values
	const historyRecords = Array.from(assetHistoryBatch.values());
	if (updatedAssets > 0 && historyRecords.length > 0) {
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
			console.warn("[refreshPrices] AssetPriceHistory write skipped:", histErr);
		}
	}

	// Rebuild snapshots for refreshed portfolios so the chart's live bar never lags behind
	if (updatedPortfolioIds.size > 0) {
		const rebuildTasks = Array.from(updatedPortfolioIds).map(
			(portfolioId) => async () => {
				try {
					await rebuildPortfolioHistory(portfolioId);
				} catch (rebuildErr) {
					console.warn(
						`[refreshPrices] Snapshot rebuild skipped for ${portfolioId}:`,
						rebuildErr,
					);
				}
			},
		);
		await runInChunks(rebuildTasks, 2);
		revalidateTag("market-history", "max");
		revalidateTag("snapshots", "max");
	}

	// Revalidate shared indices cache only when MarketIndex rows actually changed
	if (updatedIndices > 0) {
		revalidateTag("indices", { expire: 0 });
	}

	if (updatedAssets > 0 || updatedIndices > 0) {
		revalidatePath("/");
		revalidatePath("/dashboard");
		revalidatePath("/portfolios");
		for (const portfolio of eligiblePortfolios) {
			revalidatePath(`/dashboard/${portfolio.id}`);
		}
	}

	const summaryPayload = {
		updatedAssets,
		updatedPortfolios: shouldUpdateTimestamps ? eligiblePortfolios.length : 0,
		skippedPortfolios,
		updatedIndices,
		failedSymbols: Array.from(allFailedSymbols),
	};

	if (updatedAssets > 0) {
		const scopeLabel =
			eligiblePortfolios.length === 1
				? ""
				: ` w ${eligiblePortfolios.length} portfelach`;
		return {
			success: `Zaktualizowano ${updatedAssets} pozycji rynkowych${scopeLabel}.`,
			...summaryPayload,
		};
	}

	if (updatedIndices > 0) {
		return {
			success:
				"Zaktualizowano indeksy rynkowe (brak aktywów giełdowych do odświeżenia).",
			...summaryPayload,
		};
	}

	if (updatableEntries.length > 0 && updatedAssets === 0) {
		return {
			error: "Nie udało się pobrać aktualnych kursów z Yahoo Finance.",
			...summaryPayload,
		};
	}

	return {
		success:
			"Dane rynkowe są już aktualne (indeksy odświeżano w ostatnich 15 min).",
		...summaryPayload,
	};
}

export async function refreshPortfolioPrices(
	portfolioId: string,
): Promise<RefreshPricesResult> {
	const session = await auth();
	if (!session?.user?.id) return { error: "Błąd autoryzacji" };

	if (!portfolioId) {
		return { error: "Nie podano ID portfela do aktualizacji." };
	}

	try {
		const portfolio = await db.portfolio.findFirst({
			where: { id: portfolioId, userId: session.user.id },
			select: {
				id: true,
				lastRefreshedAt: true,
				assets: {
					select: {
						id: true,
						name: true,
						ticker: true,
						category: true,
						quantity: true,
					},
				},
			},
		});

		if (!portfolio) {
			return { error: "Portfel nie istnieje lub brak dostępu." };
		}

		return await refreshPortfoliosInternal([portfolio], session.user.role);
	} catch (error) {
		console.error("[refreshPortfolioPrices] Error:", error);
		return { error: "Wystąpił problem z połączeniem do serwera Yahoo." };
	}
}

export async function refreshAllUserPortfolios(): Promise<RefreshPricesResult> {
	const session = await auth();
	if (!session?.user?.id) return { error: "Błąd autoryzacji" };

	try {
		const portfolios = await db.portfolio.findMany({
			where: { userId: session.user.id },
			select: {
				id: true,
				lastRefreshedAt: true,
				assets: {
					select: {
						id: true,
						name: true,
						ticker: true,
						category: true,
						quantity: true,
					},
				},
			},
		});

		return await refreshPortfoliosInternal(portfolios, session.user.role);
	} catch (error) {
		console.error("[refreshAllUserPortfolios] Error:", error);
		return { error: "Wystąpił problem z połączeniem do serwera Yahoo." };
	}
}
