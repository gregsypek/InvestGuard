// import { getCachedSession, getCachedUser } from "@/lib/data/session-cache";

import {
	GLOBAL_INDICES,
	inferCurrencyFromTicker,
	resolveYahooSymbol,
} from "@/lib/market-symbols";
import { getCachedSession, getCachedUser } from "../lib/data/session-cache";

import GuestOnboarding from "@/components/GuestOnboarding";
import { UserDashboard } from "@/components/UserDashboard";
import { db } from "@/lib/db";
import { getPortfolioSnapshotsHistory } from "../../lib/history-engine";
import { syncBondsWithMarket } from "@/lib/actions/bond-actions";
import { unstable_cache } from "next/cache";

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ [key: string]: string | undefined }>;

type FxPoint = { date: string; rate: number };

type HistoryMap = Record<string, Record<string, number>>;
type MarketHistoryResult = {
	raw: HistoryMap;
	pln: HistoryMap;
};
function parseCurrencyInfo(rawCurrency?: string | null): {
	fxCode: string;
	unitMultiplier: number;
} {
	const trimmed = (rawCurrency || "PLN").trim();
	// London quotes returned in pence (GBp / GBX) must be scaled to GBP before FX conversion
	if (trimmed === "GBp" || trimmed === "GBX") {
		return { fxCode: "GBP", unitMultiplier: 0.01 };
	}
	return { fxCode: trimmed.toUpperCase(), unitMultiplier: 1 };
}

function getRateOnOrBefore(series: FxPoint[], targetDate: string): number {
	// Binary search for the latest FX close on or before targetDate
	let low = 0;
	let high = series.length - 1;
	let matchIdx = -1;

	while (low <= high) {
		const mid = (low + high) >> 1;
		if (series[mid].date <= targetDate) {
			matchIdx = mid;
			low = mid + 1;
		} else {
			high = mid - 1;
		}
	}

	// Fall back to the earliest stored FX rate if history starts later (keeps earlier ratios flat)
	return matchIdx >= 0 ? series[matchIdx].rate : series[0].rate;
}

// Cache 5-year market index & observed asset history (raw quote currency + PLN) for 1 hour
const getCachedMarketHistory = unstable_cache(
	async (symbols: string[]): Promise<MarketHistoryResult> => {
		if (symbols.length === 0) return { raw: {}, pln: {} };

		const marketHistoryStartDate = new Date();
		marketHistoryStartDate.setFullYear(
			marketHistoryStartDate.getFullYear() - 5,
		);
		// Fetch FX 14 days earlier so the first index point has a prior FX close
		const fxStartDate = new Date(marketHistoryStartDate);
		fxStartDate.setDate(fxStartDate.getDate() - 14);

		const yahooSymbolByAppSymbol = new Map<string, string>();
		const nonMacroYahooSymbols = new Set<string>();

		for (const symbol of symbols) {
			const normalized = symbol.trim().toUpperCase();
			if (GLOBAL_INDICES[normalized]) continue;
			const yahooSym = resolveYahooSymbol(normalized);
			if (yahooSym) {
				yahooSymbolByAppSymbol.set(symbol, yahooSym);
				nonMacroYahooSymbols.add(yahooSym);
			}
		}

		const [rawIndexHistory, observedCurrencyRows] = await Promise.all([
			db.indexHistory.findMany({
				where: {
					symbol: { in: symbols },
					date: { gte: marketHistoryStartDate },
				},
				orderBy: { date: "asc" },
				select: {
					symbol: true,
					date: true,
					closePrice: true,
				},
			}),
			nonMacroYahooSymbols.size > 0
				? db.assetPriceHistory.findMany({
						where: { symbol: { in: Array.from(nonMacroYahooSymbols) } },
						distinct: ["symbol"],
						orderBy: { date: "desc" },
						select: { symbol: true, currency: true },
					})
				: Promise.resolve([]),
		]);

		const currencyByYahooSymbol = new Map(
			observedCurrencyRows.map((row) => [row.symbol, row.currency]),
		);

		const metaBySymbol = new Map<
			string,
			{ fxCode: string; unitMultiplier: number }
		>();
		const fxSymbolsNeeded = new Set<string>();

		for (const symbol of symbols) {
			const normalized = symbol.trim().toUpperCase();
			const globalCfg = GLOBAL_INDICES[normalized];
			const yahooSym = yahooSymbolByAppSymbol.get(symbol);

			const rawCurrency = globalCfg
				? globalCfg.currency
				: (yahooSym && currencyByYahooSymbol.get(yahooSym)) ||
					inferCurrencyFromTicker(normalized);

			const meta = parseCurrencyInfo(rawCurrency);
			metaBySymbol.set(symbol, meta);

			if (meta.fxCode !== "PLN") {
				fxSymbolsNeeded.add(`${meta.fxCode}PLN=X`);
			}
		}

		const fxSeriesByCode = new Map<string, FxPoint[]>();
		if (fxSymbolsNeeded.size > 0) {
			const rawFxRows = await db.assetPriceHistory.findMany({
				where: {
					symbol: { in: Array.from(fxSymbolsNeeded) },
					date: { gte: fxStartDate },
				},
				orderBy: { date: "asc" },
				select: {
					symbol: true,
					date: true,
					closePrice: true,
				},
			});

			for (const row of rawFxRows) {
				if (!Number.isFinite(row.closePrice) || row.closePrice <= 0) continue;
				const fxCode = row.symbol.replace(/PLN=X$/i, "").toUpperCase();
				const list = fxSeriesByCode.get(fxCode) ?? [];
				list.push({
					date: row.date.toISOString().slice(0, 10),
					rate: row.closePrice,
				});
				fxSeriesByCode.set(fxCode, list);
			}
		}

		const missingFxCodes = Array.from(fxSymbolsNeeded)
			.map((pair) => pair.replace(/PLN=X$/i, "").toUpperCase())
			.filter((code) => !fxSeriesByCode.has(code));
		if (missingFxCodes.length > 0) {
			console.warn(
				"[MARKET HISTORY] Missing FX series in AssetPriceHistory (leaving raw prices):",
				missingFxCodes,
			);
		}

		const indexQuotesHistory: Record<string, Record<string, number>> = {};
		symbols.forEach((symbol) => {
			indexQuotesHistory[symbol] = {};
		});
		const raw: HistoryMap = {};
		const pln: HistoryMap = {};
		symbols.forEach((symbol) => {
			raw[symbol] = {};
			pln[symbol] = {};
		});

		for (const record of rawIndexHistory) {
			if (!raw[record.symbol]) continue;
			const dateStr = record.date.toISOString().slice(0, 10);
			const meta = metaBySymbol.get(record.symbol);

			// Keep native quote currency for Index cards and currency-aware charts
			raw[record.symbol][dateStr] = record.closePrice;

			if (!meta || meta.fxCode === "PLN") {
				pln[record.symbol][dateStr] = record.closePrice;
				continue;
			}

			const fxSeries = fxSeriesByCode.get(meta.fxCode);
			if (!fxSeries || fxSeries.length === 0) {
				// Leave raw price unscaled when FX series is missing (constant scale cancels in ratios)
				pln[record.symbol][dateStr] = record.closePrice;
				continue;
			}

			const fxRate = getRateOnOrBefore(fxSeries, dateStr);
			pln[record.symbol][dateStr] = Number(
				(record.closePrice * meta.unitMultiplier * fxRate).toFixed(4),
			);
		}

		return { raw, pln };
	},
	["dashboard-market-history-5y-v5"],
	{
		revalidate: 3600, // 1 hour
		tags: ["market-history", "indices"],
	},
);

export default async function HomePage(props: { searchParams: SearchParams }) {
	const searchParams = await props.searchParams;
	const session = await getCachedSession();

	if (!session?.user?.id) {
		return <GuestOnboarding />;
	}

	const userId = session.user.id;

	// Fetch portfolios + deduplicated user record in parallel
	const [portfolios, dbUser] = await Promise.all([
		db.portfolio.findMany({
			where: { userId },
			include: {
				assets: true,
				// Limit transaction history payload on dashboard to recent records
				transactionHistories: {
					orderBy: { executedAt: "desc" },
					// take: 150,
				},
			},
		}),
		getCachedUser(userId),
	]);

	// Only sync portfolios that actually hold treasury bonds
	const bondPortfolioIds = portfolios
		.filter((p) => p.assets.some((a) => a.category === "BONDS"))
		.map((p) => p.id);

	const allAssets = portfolios.flatMap((p) => p.assets);
	const userIndices = dbUser?.observedIndices || [];

	const observedAssetTickers = allAssets
		.filter((a) => a.isObserved && a.ticker)
		.map((a) => a.ticker as string);

	const combinedSymbolsForHistory = Array.from(
		new Set([...userIndices, ...observedAssetTickers]),
	).sort();

	// Run bond sync + snapshot history in parallel with market indices & cached 5Y history
	const [snapshotsResult, dbIndices, marketHistory] = await Promise.all([
		(async () => {
			if (bondPortfolioIds.length > 0) {
				await Promise.all(
					bondPortfolioIds.map((portfolioId) =>
						syncBondsWithMarket(portfolioId),
					),
				);
			}
			return getPortfolioSnapshotsHistory(portfolios, searchParams, userId);
		})(),
		userIndices.length > 0
			? db.marketIndex.findMany({
					where: { symbol: { in: userIndices } },
					select: {
						symbol: true,
						dailyChange: true,
						updatedAt: true,
					},
				})
			: Promise.resolve([]),
		getCachedMarketHistory(combinedSymbolsForHistory),
	]);

	const { simulatedSnapshots, realSnapshots } = snapshotsResult;

	let latestUpdate = new Date(0);
	const indexQuotes: Record<string, number> = {};

	dbIndices.forEach((idx) => {
		indexQuotes[idx.symbol] = idx.dailyChange;
		if (idx.updatedAt > latestUpdate) latestUpdate = idx.updatedAt;
	});

	allAssets.forEach((asset) => {
		if (asset.updatedAt > latestUpdate) latestUpdate = asset.updatedAt;
	});

	const lastUpdated =
		latestUpdate.getTime() > 0 ? latestUpdate.toISOString() : null;

	return (
		<UserDashboard
			portfolios={portfolios}
			snapshots={simulatedSnapshots}
			realSnapshots={realSnapshots}
			userIndices={userIndices}
			indexQuotes={indexQuotes}
			indexQuotesHistory={marketHistory.raw}
			indexQuotesHistoryPln={marketHistory.pln}
			lastUpdated={lastUpdated}
			currentRange={searchParams.range || "1M"}
			role={session.user.role}
		/>
	);
}
