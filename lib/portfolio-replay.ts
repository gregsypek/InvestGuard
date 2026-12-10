import {
	BondConfigDict,
	InflationDict,
	calculateLiveBondValue,
	getBondDictionaries,
} from "@/lib/bond-calculations";
import {
	ForwardFilledPriceMap,
	getForwardFilledHistoricalPrices,
	resolveYahooSymbol,
} from "@/app/lib/historical-prices";

import { db } from "@/lib/db";

interface BondLot {
	seriesCode: string;
	investedCapital: number;
	purchaseDate: Date;
	interestRate: number;
}

export interface ReplayedSnapshot {
	date: string; // YYYY-MM-DD
	totalValue: number;
	investedValue: number;
	externalCashFlow: number;
	dailyTwrReturn: number;
	twrIndex: number;
	dailyProfit: number;
}

export interface PortfolioAnalyticsResult {
	series: Array<{
		date: string;
		twrPercent: number;
		simpleRoiPercent: number;
		totalValuePln: number;
		netInvestedPln: number;
		dailyProfitPln: number;
		drawdownPercent: number;
	}>;
	summary: {
		totalValuePln: number;
		netInvestedPln: number;
		totalProfitPln: number;
		twrTotalPercent: number;
		twrWindowPercent: number;
		mwrXirrPercent: number | null;
		cagrPercent: number | null;
		simpleRoiPercent: number;
		dailyProfitPln: number;
		dailyReturnPercent: number;
		return30dPercent: number | null;
		return12mPercent: number | null;
		totalDividendsPln: number;
		totalBondInterestPln: number;
	};
	positionsSummary: {
		totalProfitable: number;
		totalNeutral: number;
		totalLosing: number;
		dailyProfitable: number;
		dailyNeutral: number;
		dailyLosing: number;
		topMovers: Array<{
			name: string;
			ticker: string;
			dailyChangePercent: number;
		}>;
	};
}

/**
 * Reconstructs the entire daily valuation & TWR history for a portfolio
 * from its earliest TransactionHistory record up to today.
 */
// Dodaj tuż nad export async function rebuildPortfolioHistory:
const activeRebuilds = new Map<string, Promise<{ count: number }>>();

export async function rebuildPortfolioHistory(
	portfolioId: string,
): Promise<{ count: number }> {
	const existing = activeRebuilds.get(portfolioId);
	if (existing) return existing;

	const task = runRebuildPortfolioHistory(portfolioId).finally(() => {
		activeRebuilds.delete(portfolioId);
	});
	activeRebuilds.set(portfolioId, task);
	return task;
}

async function runRebuildPortfolioHistory(
	portfolioId: string,
): Promise<{ count: number }> {
	const [transactions, assets, dictionaries] = await Promise.all([
		db.transactionHistory.findMany({
			where: { portfolioId },
			orderBy: [{ executedAt: "asc" }, { id: "asc" }],
		}),
		db.asset.findMany({
			where: { portfolioId },
			select: {
				ticker: true,
				category: true,
				interestRate: true,
				purchaseDate: true,
			},
		}),
		getBondDictionaries(),
	]);

	if (transactions.length === 0) {
		await db.portfolioSnapshot.deleteMany({ where: { portfolioId } });
		return { count: 0 };
	}

	// Map bond series interest rates from Asset table as fallback/reference
	const bondRateBySeries = new Map<string, number>();
	for (const asset of assets) {
		if (
			asset.category === "BONDS" &&
			asset.ticker &&
			asset.interestRate != null
		) {
			const cleanSeries = asset.ticker.split("_")[0];
			bondRateBySeries.set(cleanSeries, asset.interestRate);
		}
	}

	const todayStr = new Date().toISOString().slice(0, 10);
	const earliestTxDate = transactions.reduce(
		(min, tx) => (tx.executedAt < min ? tx.executedAt : min),
		transactions[0].executedAt,
	);
	const startDateStr = earliestTxDate.toISOString().slice(0, 10);

	// Collect all non-bond, non-cash tickers for Yahoo historical price sync
	const marketTickers = Array.from(
		new Set(
			transactions
				.filter(
					(tx) =>
						tx.ticker &&
						tx.ticker !== "CASH" &&
						tx.ticker !== "UNKNOWN" &&
						tx.category !== "BONDS",
				)
				.map((tx) => tx.ticker!),
		),
	);

	const prices = await getForwardFilledHistoricalPrices(
		marketTickers,
		startDateStr,
		todayStr,
	);

	// Map each normalized Yahoo symbol to its quote currency from AssetPriceHistory
	const yahooSymbols = Array.from(
		new Set(marketTickers.map((t) => resolveYahooSymbol(t)).filter(Boolean)),
	);
	const currencyRows = await db.assetPriceHistory.findMany({
		where: { symbol: { in: yahooSymbols } },
		distinct: ["symbol"],
		select: { symbol: true, currency: true },
	});
	const symbolCurrencyMap = new Map(
		currencyRows.map((r) => [r.symbol, r.currency]),
	);

	// Sort transactions within each day: DEPOSIT/WITHDRAWAL -> INTEREST -> SELL -> BUY -> UPDATE
	const typePriority: Record<string, number> = {
		DEPOSIT: 1,
		INTEREST: 2,
		SELL: 3,
		BUY: 4,
		UPDATE: 5,
	};

	const txByDate = new Map<string, typeof transactions>();
	for (const tx of transactions) {
		const dStr = tx.executedAt.toISOString().slice(0, 10);
		const list = txByDate.get(dStr) ?? [];
		list.push(tx);
		txByDate.set(dStr, list);
	}
	for (const list of txByDate.values()) {
		list.sort(
			(a, b) => (typePriority[a.type] ?? 9) - (typePriority[b.type] ?? 9),
		);
	}

	const calendarDays = generateCalendarDates(startDateStr, todayStr);
	const holdings = new Map<string, number>(); // yahooSymbol -> quantity
	const bondLots: BondLot[] = [];

	let cashPln = 0;
	let netInvestedPln = 0;
	let prevTotalValuePln = 0;
	let twrIndex = 1.0;

	const snapshots: ReplayedSnapshot[] = [];

	for (const dayStr of calendarDays) {
		const dayTxs = txByDate.get(dayStr) ?? [];
		let externalCashFlowPln = 0;

		for (const tx of dayTxs) {
			const absVal = Math.abs(tx.executedValue);
			const isWithdrawal =
				tx.executedValue < 0 &&
				(tx.type === "DEPOSIT" ||
					(tx.comment || "").toLowerCase().includes("withdraw") ||
					(tx.comment || "").toLowerCase().includes("wypłat"));

			if (tx.type === "DEPOSIT" && !isWithdrawal) {
				cashPln += absVal;
				netInvestedPln += absVal;
				externalCashFlowPln += absVal;
			} else if (isWithdrawal) {
				cashPln -= absVal;
				netInvestedPln -= absVal;
				externalCashFlowPln -= absVal;
			} else if (tx.type === "BUY") {
				cashPln -= absVal;

				if (tx.category === "BONDS") {
					const seriesCode = (tx.ticker || "UNKNOWN").split("_")[0];
					const fallbackRate =
						bondRateBySeries.get(seriesCode) ??
						dictionaries.configMap[seriesCode]?.firstYearRate ??
						6.0;
					bondLots.push({
						seriesCode,
						investedCapital: absVal,
						purchaseDate: tx.executedAt,
						interestRate: fallbackRate,
					});
				} else if (tx.ticker && tx.ticker !== "CASH") {
					const yahooSym = resolveYahooSymbol(tx.ticker);
					if (yahooSym) {
						holdings.set(
							yahooSym,
							(holdings.get(yahooSym) ?? 0) + Math.abs(tx.quantity),
						);
					}
				}
			} else if (tx.type === "SELL") {
				cashPln += absVal;

				if (tx.category === "BONDS") {
					// FIFO redemption of bond capital
					let remainingToRedeem = absVal;
					for (const lot of bondLots) {
						if (remainingToRedeem <= 0) break;
						const deducted = Math.min(lot.investedCapital, remainingToRedeem);
						lot.investedCapital -= deducted;
						remainingToRedeem -= deducted;
					}
				} else if (tx.ticker && tx.ticker !== "CASH") {
					const yahooSym = resolveYahooSymbol(tx.ticker);
					if (yahooSym) {
						const nextQty = Math.max(
							0,
							(holdings.get(yahooSym) ?? 0) - Math.abs(tx.quantity),
						);
						holdings.set(yahooSym, nextQty);
					}
				}
			} else if (tx.type === "INTEREST") {
				// Dividends (+), bond coupons (+), and withholding taxes (-) affect cash balance only
				cashPln += tx.executedValue;
			}
		}

		// End-of-day valuation in PLN
		let marketAssetsPln = 0;
		for (const [yahooSym, qty] of holdings.entries()) {
			if (qty <= 1e-8) continue;
			const closePrice = prices[yahooSym]?.[dayStr] ?? 0;
			const rawCurrency = symbolCurrencyMap.get(yahooSym) || "PLN";
			const fxToPln = getFxRateToPln(rawCurrency, dayStr, prices);
			marketAssetsPln += qty * closePrice * fxToPln;
		}

		let bondsValuePln = 0;
		const asOfDateObj = new Date(`${dayStr}T23:59:59.000Z`);
		for (const lot of bondLots) {
			if (lot.investedCapital <= 0.01) continue;
			const val = calculateLiveBondValue(
				lot.investedCapital,
				lot.interestRate,
				lot.purchaseDate,
				lot.seriesCode,
				dictionaries.inflationMap,
				dictionaries.configMap,
				asOfDateObj,
			).value;
			bondsValuePln += val;
		}

		// Clamp negligible FX rounding dust (< 1 PLN) on cash balance
		const effectiveCashPln = Math.abs(cashPln) < 1.0 ? 0 : cashPln;
		const totalValuePln = Math.max(
			0,
			marketAssetsPln + bondsValuePln + effectiveCashPln,
		);

		const capitalAtRisk = prevTotalValuePln + externalCashFlowPln;
		const dailyTwrReturn =
			capitalAtRisk > 0.01
				? (totalValuePln - capitalAtRisk) / capitalAtRisk
				: 0;

		twrIndex = twrIndex * (1 + dailyTwrReturn);
		const dailyProfit = totalValuePln - prevTotalValuePln - externalCashFlowPln;

		snapshots.push({
			date: dayStr,
			totalValue: round2(totalValuePln),
			investedValue: round2(netInvestedPln),
			externalCashFlow: round2(externalCashFlowPln),
			dailyTwrReturn: Number(dailyTwrReturn.toFixed(8)),
			twrIndex: Number(twrIndex.toFixed(8)),
			dailyProfit: round2(dailyProfit),
		});

		prevTotalValuePln = totalValuePln;
	}

	// Replace snapshots in chunks to avoid Prisma's 5000ms transaction timeout on Neon
	await db.portfolioSnapshot.deleteMany({ where: { portfolioId } });

	const CHUNK_SIZE = 250;
	for (let i = 0; i < snapshots.length; i += CHUNK_SIZE) {
		const chunk = snapshots.slice(i, i + CHUNK_SIZE);
		await db.portfolioSnapshot.createMany({
			data: chunk.map((s) => ({
				portfolioId,
				date: new Date(`${s.date}T00:00:00.000Z`),
				totalValue: s.totalValue,
				investedValue: s.investedValue,
				externalCashFlow: s.externalCashFlow,
				dailyTwrReturn: s.dailyTwrReturn,
				twrIndex: s.twrIndex,
				dailyProfit: s.dailyProfit,
			})),
			skipDuplicates: true,
		});
	}

	return { count: snapshots.length };
}

/**
 * Rebuilds historical snapshots for all portfolios of a user (or entire database).
 */
export async function rebuildAllPortfoliosHistory(userId?: string) {
	const portfolios = await db.portfolio.findMany({
		where: userId ? { userId } : undefined,
		select: { id: true },
	});

	for (const p of portfolios) {
		await rebuildPortfolioHistory(p.id);
	}
}

/**
 * Computes full analytics, TWR series, MWR (XIRR), CAGR, 30d/12m returns,
 * and daily winners/losers across one or multiple portfolios.
 */
export async function getPortfolioAnalytics(
	portfolioIds: string[],
	windowStartStr: string,
	windowEndStr: string,
): Promise<PortfolioAnalyticsResult> {
	const [allSnapshots, transactions, openAssets] = await Promise.all([
		db.portfolioSnapshot.findMany({
			where: { portfolioId: { in: portfolioIds } },
			orderBy: { date: "asc" },
		}),
		db.transactionHistory.findMany({
			where: { portfolioId: { in: portfolioIds }, type: "INTEREST" },
			select: { executedValue: true, category: true },
		}),
		db.asset.findMany({
			where: {
				portfolioId: { in: portfolioIds },
				quantity: { gt: 0 },
				category: { not: "CASH" },
			},
			select: {
				name: true,
				ticker: true,
				investedCapital: true,
				currentValue: true,
				dailyChange: true,
			},
		}),
	]);

	// Aggregate daily snapshots across selected portfolios (supports single portfolio or "ALL")
	const byDate = new Map<
		string,
		{ totalValue: number; investedValue: number; externalCashFlow: number }
	>();

	for (const snap of allSnapshots) {
		const dStr = snap.date.toISOString().slice(0, 10);
		const curr = byDate.get(dStr) ?? {
			totalValue: 0,
			investedValue: 0,
			externalCashFlow: 0,
		};
		curr.totalValue += snap.totalValue;
		curr.investedValue += snap.investedValue;
		curr.externalCashFlow += snap.externalCashFlow;
		byDate.set(dStr, curr);
	}

	const sortedDates = Array.from(byDate.keys()).sort();

	// Recompute combined TWR index across the aggregated portfolio set
	interface CombinedPoint {
		date: string;
		totalValue: number;
		investedValue: number;
		externalCashFlow: number;
		dailyTwrReturn: number;
		twrIndex: number;
		dailyProfit: number;
	}

	const combinedSeries: CombinedPoint[] = [];
	let prevVal = 0;
	let aggTwrIndex = 1.0;

	for (const dStr of sortedDates) {
		const row = byDate.get(dStr)!;
		const capitalAtRisk = prevVal + row.externalCashFlow;
		const dailyR =
			capitalAtRisk > 0.01
				? (row.totalValue - capitalAtRisk) / capitalAtRisk
				: 0;
		aggTwrIndex = aggTwrIndex * (1 + dailyR);
		const dailyProfit = row.totalValue - prevVal - row.externalCashFlow;

		combinedSeries.push({
			date: dStr,
			totalValue: round2(row.totalValue),
			investedValue: round2(row.investedValue),
			externalCashFlow: round2(row.externalCashFlow),
			dailyTwrReturn: dailyR,
			twrIndex: aggTwrIndex,
			dailyProfit: round2(dailyProfit),
		});

		prevVal = row.totalValue;
	}

	// Build chart window with 0% baseline at windowStartStr (padded with 0% prior to first tx)
	let baseTwrIndex = 1.0;
	for (let i = combinedSeries.length - 1; i >= 0; i--) {
		if (combinedSeries[i].date < windowStartStr) {
			baseTwrIndex = combinedSeries[i].twrIndex;
			break;
		}
	}

	const combinedByDate = new Map(combinedSeries.map((p) => [p.date, p]));
	const windowDays = generateCalendarDates(windowStartStr, windowEndStr);

	let peakTwrIndex = baseTwrIndex;
	const series = windowDays.map((dStr) => {
		const point = combinedByDate.get(dStr);
		if (!point) {
			return {
				date: dStr,
				twrPercent: 0,
				simpleRoiPercent: 0,
				totalValuePln: 0,
				netInvestedPln: 0,
				dailyProfitPln: 0,
				drawdownPercent: 0,
			};
		}

		if (point.twrIndex > peakTwrIndex) {
			peakTwrIndex = point.twrIndex;
		}
		const drawdownPercent =
			peakTwrIndex > 0
				? ((point.twrIndex - peakTwrIndex) / peakTwrIndex) * 100
				: 0;

		const twrPercent = (point.twrIndex / baseTwrIndex - 1) * 100;
		const simpleRoiPercent =
			point.investedValue > 0.01
				? ((point.totalValue - point.investedValue) / point.investedValue) * 100
				: 0;

		return {
			date: dStr,
			twrPercent: round2(twrPercent),
			simpleRoiPercent: round2(simpleRoiPercent),
			totalValuePln: point.totalValue,
			netInvestedPln: point.investedValue,
			dailyProfitPln: point.dailyProfit,
			drawdownPercent: round2(drawdownPercent),
		};
	});

	const lastPoint = combinedSeries[combinedSeries.length - 1];
	const firstPoint = combinedSeries[0];

	const totalValuePln = lastPoint?.totalValue ?? 0;
	const netInvestedPln = lastPoint?.investedValue ?? 0;
	const totalProfitPln = round2(totalValuePln - netInvestedPln);
	const twrTotalPercent = lastPoint
		? round2((lastPoint.twrIndex - 1) * 100)
		: 0;
	const twrWindowPercent = series[series.length - 1]?.twrPercent ?? 0;
	const simpleRoiPercent =
		netInvestedPln > 0.01
			? round2(((totalValuePln - netInvestedPln) / netInvestedPln) * 100)
			: 0;

	// Trailing 30d & 12m TWR returns
	const getTrailingTwr = (daysBack: number): number | null => {
		if (!lastPoint || combinedSeries.length < 2) return null;
		const targetDate = shiftDateStr(lastPoint.date, -daysBack);
		if (firstPoint.date > targetDate) return null;
		const ref = [...combinedSeries].reverse().find((p) => p.date <= targetDate);
		if (!ref || ref.twrIndex <= 0) return null;
		return round2((lastPoint.twrIndex / ref.twrIndex - 1) * 100);
	};

	// Annualized CAGR based on TWR
	let cagrPercent: number | null = null;
	if (firstPoint && lastPoint && firstPoint.date < lastPoint.date) {
		const daysElapsed = Math.max(
			1,
			(new Date(lastPoint.date).getTime() -
				new Date(firstPoint.date).getTime()) /
				(1000 * 60 * 60 * 24),
		);
		if (daysElapsed >= 30 && lastPoint.twrIndex > 0) {
			cagrPercent = round2(
				(Math.pow(lastPoint.twrIndex, 365 / daysElapsed) - 1) * 100,
			);
		}
	}

	// MWR (XIRR)
	const mwrXirrPercent = calculateMwrXirrFromSeries(
		combinedSeries,
		windowEndStr,
	);

	// Dividends & bond interest sums
	let totalDividendsPln = 0;
	let totalBondInterestPln = 0;
	for (const tx of transactions) {
		if (tx.category === "BONDS") totalBondInterestPln += tx.executedValue;
		else totalDividendsPln += tx.executedValue;
	}

	// Open positions win/loss summary (overall & last session)
	let totalProfitable = 0;
	let totalNeutral = 0;
	let totalLosing = 0;
	let dailyProfitable = 0;
	let dailyNeutral = 0;
	let dailyLosing = 0;

	for (const asset of openAssets) {
		const pnl = asset.currentValue - asset.investedCapital;
		if (pnl > 0.01) totalProfitable++;
		else if (pnl < -0.01) totalLosing++;
		else totalNeutral++;

		const dChg = asset.dailyChange ?? 0;
		if (dChg > 0.001) dailyProfitable++;
		else if (dChg < -0.001) dailyLosing++;
		else dailyNeutral++;
	}

	const topMovers = [...openAssets]
		.filter((a) => a.ticker)
		.sort((a, b) => Math.abs(b.dailyChange ?? 0) - Math.abs(a.dailyChange ?? 0))
		.slice(0, 3)
		.map((a) => ({
			name: a.name,
			ticker: a.ticker!,
			dailyChangePercent: round2(a.dailyChange ?? 0),
		}));

	return {
		series,
		summary: {
			totalValuePln,
			netInvestedPln,
			totalProfitPln,
			twrTotalPercent,
			twrWindowPercent,
			mwrXirrPercent,
			cagrPercent,
			simpleRoiPercent,
			dailyProfitPln: lastPoint?.dailyProfit ?? 0,
			dailyReturnPercent: lastPoint
				? round2(lastPoint.dailyTwrReturn * 100)
				: 0,
			return30dPercent: getTrailingTwr(30),
			return12mPercent: getTrailingTwr(365),
			totalDividendsPln: round2(totalDividendsPln),
			totalBondInterestPln: round2(totalBondInterestPln),
		},
		positionsSummary: {
			totalProfitable,
			totalNeutral,
			totalLosing,
			dailyProfitable,
			dailyNeutral,
			dailyLosing,
			topMovers,
		},
	};
}

function calculateMwrXirrFromSeries(
	series: Array<{ date: string; externalCashFlow: number; totalValue: number }>,
	endDateStr: string,
): number | null {
	if (series.length === 0) return null;

	const flows: Array<{ date: string; amount: number }> = [];
	for (const p of series) {
		if (Math.abs(p.externalCashFlow) > 0.01) {
			flows.push({ date: p.date, amount: -p.externalCashFlow });
		}
	}

	const last = series[series.length - 1];
	if (last.totalValue <= 0.01 || flows.length === 0) return 0;

	flows.push({ date: endDateStr, amount: last.totalValue });

	const t0 = new Date(flows[0].date).getTime();
	const msPerYear = 365 * 24 * 60 * 60 * 1000;
	let rate = 0.1;

	for (let iter = 0; iter < 100; iter++) {
		let npv = 0;
		let dNpv = 0;

		for (const cf of flows) {
			const years = (new Date(cf.date).getTime() - t0) / msPerYear;
			const factor = Math.pow(1 + rate, years);
			npv += cf.amount / factor;
			if (years !== 0) {
				dNpv -= (years * cf.amount) / (factor * (1 + rate));
			}
		}

		if (Math.abs(npv) < 1e-6) return round2(rate * 100);
		if (Math.abs(dNpv) < 1e-10) break;

		const next = rate - npv / dNpv;
		rate = next <= -0.999 ? -0.5 : next;
	}

	return round2(rate * 100);
}

function getFxRateToPln(
	rawCurrency: string,
	dateStr: string,
	prices: ForwardFilledPriceMap,
): number {
	const normalized = rawCurrency === "GBp" ? "GBP" : rawCurrency.toUpperCase();
	if (normalized === "PLN") return 1;
	return prices[`${normalized}PLN=X`]?.[dateStr] ?? 1;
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

function shiftDateStr(dateStr: string, days: number): string {
	const d = new Date(`${dateStr}T00:00:00.000Z`);
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
}

function round2(val: number): number {
	return Math.round(val * 100) / 100;
}
