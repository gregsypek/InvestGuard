import {
	ForwardFilledPriceMap,
	getForwardFilledHistoricalPrices,
	resolveYahooSymbol,
} from "@/app/lib/historical-prices";
import {
	calculateLiveBondValue,
	getBondDictionaries,
} from "@/lib/bond-calculations";

import { db } from "@/lib/db";

interface BondLot {
	ticker: string | null;
	seriesCode: string;
	quantity: number;
	investedCapital: number;
	purchaseDate: Date;
	interestRate: number;
}

export interface BondOnlyTxInput {
	id?: string;
	ticker?: string | null;
	assetName?: string | null;
	type: string;
	category?: string | null;
	quantity: number;
	executedValue: number;
	executedAt: Date | string;
	rationale?: string | null;
}

export interface BondOnlyAssetInput {
	ticker?: string | null;
	category?: string | null;
	interestRate?: number | null;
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

const BOND_SYMBOL_REGEX = /\b(EDO|TOS|COI|ROS|ROD|DOR|ROR|OTS)\d*/i;

function isBondTransaction(tx: {
	category?: string | null;
	ticker?: string | null;
	assetName?: string | null;
}): boolean {
	return (
		tx.category === "BONDS" ||
		BOND_SYMBOL_REGEX.test(`${tx.ticker ?? ""} ${tx.assetName ?? ""}`)
	);
}

function extractBondSeriesCode(tx: {
	ticker?: string | null;
	assetName?: string | null;
}): string {
	const rawTickerPrefix = (tx.ticker || "").split("_")[0].trim().toUpperCase();
	const labelMatch = `${tx.ticker ?? ""} ${tx.assetName ?? ""}`
		.toUpperCase()
		.match(/\b(EDO|TOS|COI|ROS|ROD|DOR|ROR|OTS)\d*/)?.[0];

	return rawTickerPrefix && rawTickerPrefix !== "UNKNOWN"
		? rawTickerPrefix
		: labelMatch || "UNKNOWN";
}

/**
 * Redeems matching bond lots by quantity (exact ticker first, then series prefix),
 * returning the released cost basis instead of gross sale proceeds.
 */
function redeemBondLots(
	bondLots: BondLot[],
	tx: {
		ticker?: string | null;
		assetName?: string | null;
		quantity: number;
		executedValue: number;
	},
	dictionaries: Awaited<ReturnType<typeof getBondDictionaries>>,
	asOfDateObj: Date,
): number {
	const openLots = bondLots.filter((lot) => lot.investedCapital > 0.01);
	if (openLots.length === 0) return 0;

	const txTicker = tx.ticker?.trim() || null;
	const txSeriesCode = extractBondSeriesCode(tx);

	const exactMatches =
		txTicker && txTicker !== "UNKNOWN"
			? openLots.filter((lot) => lot.ticker === txTicker)
			: [];
	const seriesMatches =
		exactMatches.length === 0 && txSeriesCode !== "UNKNOWN"
			? openLots.filter((lot) => lot.seriesCode === txSeriesCode)
			: [];
	const candidateLots =
		exactMatches.length > 0
			? exactMatches
			: seriesMatches.length > 0
				? seriesMatches
				: openLots;

	let releasedCapital = 0;
	const soldQty = Math.abs(tx.quantity);

	if (soldQty > 1e-8) {
		let remainingQty = soldQty;
		for (const lot of candidateLots) {
			if (remainingQty <= 1e-8) break;
			if (lot.quantity <= 1e-8) continue;

			const takeQty = Math.min(lot.quantity, remainingQty);
			const ratio = takeQty / lot.quantity;
			const deducted = lot.investedCapital * ratio;

			lot.investedCapital = Math.max(0, lot.investedCapital - deducted);
			lot.quantity = Math.max(0, lot.quantity - takeQty);
			releasedCapital += deducted;
			remainingQty -= takeQty;

			if (lot.investedCapital <= 0.01 || lot.quantity <= 1e-6) {
				lot.investedCapital = 0;
				lot.quantity = 0;
			}
		}
		return releasedCapital;
	}

	// Fallback only for legacy SELL rows missing quantity: scale by live value ratio
	let remainingVal = Math.abs(tx.executedValue);
	for (const lot of candidateLots) {
		if (remainingVal <= 0.01) break;
		const computed = calculateLiveBondValue(
			lot.investedCapital,
			lot.interestRate,
			lot.purchaseDate,
			lot.seriesCode,
			dictionaries.inflationMap,
			dictionaries.configMap,
			asOfDateObj,
		).value;
		const lotLiveVal = Math.max(computed, lot.investedCapital);
		if (lotLiveVal <= 0.01) continue;

		const ratio = Math.min(1, remainingVal / lotLiveVal);
		const deducted = lot.investedCapital * ratio;

		lot.investedCapital = Math.max(0, lot.investedCapital - deducted);
		lot.quantity = Math.max(0, lot.quantity * (1 - ratio));
		releasedCapital += deducted;
		remainingVal -= lotLiveVal * ratio;

		if (lot.investedCapital <= 0.01 || lot.quantity <= 1e-6) {
			lot.investedCapital = 0;
			lot.quantity = 0;
		}
	}

	return releasedCapital;
}

const activeRebuilds = new Map<string, Promise<{ count: number }>>();

/**
 * Reconstructs the entire daily valuation & TWR history for a portfolio
 * from its earliest TransactionHistory record up to today.
 */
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
				quantity: true,
				investedCapital: true,
				currentValue: true,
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

	// Determine whether this portfolio explicitly tracks a cash balance
	const tracksCash =
		assets.some((a) => a.category === "CASH") ||
		transactions.some((tx) => tx.type === "DEPOSIT");

	// Map bond series interest rates and fallback unit prices (PLN) from current Asset table
	const bondRateBySeries = new Map<string, number>();
	const fallbackUnitPricePlnBySymbol = new Map<string, number>();

	for (const asset of assets) {
		if (
			asset.category === "BONDS" &&
			asset.ticker &&
			asset.interestRate != null &&
			asset.interestRate > 0
		) {
			const cleanSeries = asset.ticker.split("_")[0].trim().toUpperCase();
			bondRateBySeries.set(cleanSeries, asset.interestRate);
		} else if (
			asset.ticker &&
			asset.ticker !== "CASH" &&
			asset.quantity > 0 &&
			asset.currentValue > 0
		) {
			const yahooSym = resolveYahooSymbol(asset.ticker);
			if (yahooSym) {
				fallbackUnitPricePlnBySymbol.set(
					yahooSym,
					asset.currentValue / asset.quantity,
				);
			}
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
						!isBondTransaction(tx),
				)
				.map((tx) => tx.ticker!),
		),
	);

	const prices = await getForwardFilledHistoricalPrices(
		marketTickers,
		startDateStr,
		todayStr,
	);

	// Map each normalized Yahoo symbol to its latest recorded quote currency
	const yahooSymbols = Array.from(
		new Set(marketTickers.map((t) => resolveYahooSymbol(t)).filter(Boolean)),
	);
	const currencyRows =
		yahooSymbols.length > 0
			? await db.assetPriceHistory.findMany({
					where: { symbol: { in: yahooSymbols } },
					distinct: ["symbol"],
					orderBy: { date: "desc" },
					select: { symbol: true, currency: true },
				})
			: [];
	const symbolCurrencyMap = new Map(
		currencyRows.map((r) => [r.symbol, r.currency]),
	);

	// Unified classifier shared by same-day ordering and ledger replay
	const classifyTx = (tx: (typeof transactions)[number]) => {
		const txType = String(tx.type).toUpperCase();
		const isCashRow = tx.category === "CASH" || tx.ticker === "CASH";
		const rationaleStr = (tx as { rationale?: string | null }).rationale ?? "";
		const commentStr = tx.comment ?? "";
		const commentLower = commentStr.toLowerCase();

		const isPlannerCashTransfer =
			isCashRow &&
			txType === "SELL" &&
			(rationaleStr.startsWith("Transfer środków na:") ||
				commentStr.startsWith("Transfer środków na:"));

		const isWithdrawal =
			txType === "WITHDRAWAL" ||
			(isCashRow && txType === "SELL" && !isPlannerCashTransfer) ||
			(isCashRow && txType === "BUY" && tx.executedValue < 0) ||
			(tx.executedValue < 0 &&
				(txType === "DEPOSIT" ||
					commentLower.includes("withdraw") ||
					commentLower.includes("wypłat")));

		const isDeposit =
			(txType === "DEPOSIT" && !isWithdrawal) ||
			(isCashRow && txType === "BUY" && tx.executedValue >= 0);

		return {
			txType,
			isCashRow,
			isPlannerCashTransfer,
			isWithdrawal,
			isDeposit,
		};
	};

	// Base same-day order: DEPOSIT/CASH BUY -> INTEREST -> asset SELL -> asset BUY -> planner transfer -> WITHDRAWAL/CASH SELL -> UPDATE
	const getTxPriority = (tx: (typeof transactions)[number]): number => {
		const {
			txType,
			isCashRow,
			isPlannerCashTransfer,
			isWithdrawal,
			isDeposit,
		} = classifyTx(tx);
		if (isDeposit) return 1;
		if (txType === "INTEREST") return 2;
		if (!isCashRow && txType === "SELL") return 3;
		if (!isCashRow && txType === "BUY") return 4;
		if (isPlannerCashTransfer) return 4.5;
		if (isWithdrawal) return 5;
		return 6;
	};

	const txByDate = new Map<string, typeof transactions>();
	for (const tx of transactions) {
		const dStr = tx.executedAt.toISOString().slice(0, 10);
		const list = txByDate.get(dStr) ?? [];
		list.push(tx);
		txByDate.set(dStr, list);
	}

	const calendarDays = generateCalendarDates(startDateStr, todayStr);
	const holdings = new Map<string, { qty: number; costPln: number }>();
	const bondLots: BondLot[] = [];
	let untickeredAssetsPln = 0;

	let cashPln = 0;
	let netInvestedPln = 0;
	let prevTotalValuePln = 0;
	let twrIndex = 1.0;

	const snapshots: ReplayedSnapshot[] = [];

	for (const dayStr of calendarDays) {
		const dayTxs = [...(txByDate.get(dayStr) ?? [])];

		if (dayTxs.length > 1) {
			const sameDayBuySymbols = new Set<string>();
			const sameDaySellQty = new Map<string, number>();

			for (const tx of dayTxs) {
				const { txType, isCashRow } = classifyTx(tx);
				if (
					isCashRow ||
					isBondTransaction(tx) ||
					!tx.ticker ||
					tx.ticker === "UNKNOWN"
				) {
					continue;
				}
				const sym = resolveYahooSymbol(tx.ticker);
				if (!sym) continue;

				if (txType === "BUY") {
					sameDayBuySymbols.add(sym);
				} else if (txType === "SELL") {
					sameDaySellQty.set(
						sym,
						(sameDaySellQty.get(sym) ?? 0) + Math.abs(tx.quantity),
					);
				}
			}

			// Keep SELL before BUY for already-owned positions (frees cash for other buys),
			// but run intraday buy-then-sell tickers chronologically so SELL never beats BUY
			const getEffectivePriority = (tx: (typeof dayTxs)[number]): number => {
				const base = getTxPriority(tx);
				if (
					base === 3 &&
					!isBondTransaction(tx) &&
					tx.ticker &&
					tx.ticker !== "CASH" &&
					tx.ticker !== "UNKNOWN"
				) {
					const sym = resolveYahooSymbol(tx.ticker);
					if (sym && sameDayBuySymbols.has(sym)) {
						const heldQty = holdings.get(sym)?.qty ?? 0;
						const sellQty = sameDaySellQty.get(sym) ?? 0;
						if (heldQty < sellQty - 1e-8) {
							return 4;
						}
					}
				}
				return base;
			};

			dayTxs.sort((a, b) => {
				const pDiff = getEffectivePriority(a) - getEffectivePriority(b);
				if (pDiff !== 0) return pDiff;

				const tDiff = a.executedAt.getTime() - b.executedAt.getTime();
				if (tDiff !== 0) return tDiff;

				// Tie-breaker for identical timestamps: execute BUY before SELL
				const aType = String(a.type).toUpperCase();
				const bType = String(b.type).toUpperCase();
				if (aType !== bType) {
					if (aType === "BUY") return -1;
					if (bType === "BUY") return 1;
				}

				return a.id.localeCompare(b.id);
			});
		}

		// Pair same-day internal BONDS -> CASH transfers (tagged and legacy) to avoid double counting cash
		const untaggedBondSells = dayTxs.filter((tx) => {
			const rStr = (tx as { rationale?: string | null }).rationale ?? "";
			return (
				isBondTransaction(tx) &&
				String(tx.type).toUpperCase() === "SELL" &&
				!rStr.startsWith("[WYPŁATA POZA PORTFEL]") &&
				!rStr.startsWith("[TRANSFER ZEWNĘTRZNY") &&
				!rStr.startsWith("[TRANSFER WEWNĘTRZNY]")
			);
		});

		const skippedInternalCashIds = new Set<string>();
		const internalBondSellIds = new Set<string>();

		for (const tx of dayTxs) {
			const { isCashRow, txType } = classifyTx(tx);
			const rStr = (tx as { rationale?: string | null }).rationale ?? "";
			if (isCashRow && txType === "BUY") {
				if (
					rStr.startsWith("[TRANSFER WEWNĘTRZNY] Wpływ ze sprzedaży obligacji")
				) {
					skippedInternalCashIds.add(tx.id);
					continue;
				}
				if (rStr.startsWith("Wpływ ze sprzedaży obligacji")) {
					const cents = Math.round(Math.abs(tx.executedValue) * 100);
					const txMs = tx.executedAt.getTime();

					// Prefer exact timestamp + amount match when two bond sales share the same value
					const matchedSell =
						untaggedBondSells.find(
							(s) =>
								!internalBondSellIds.has(s.id) &&
								Math.round(Math.abs(s.executedValue) * 100) === cents &&
								s.executedAt.getTime() === txMs,
						) ??
						untaggedBondSells.find(
							(s) =>
								!internalBondSellIds.has(s.id) &&
								Math.round(Math.abs(s.executedValue) * 100) === cents,
						);

					if (matchedSell) {
						skippedInternalCashIds.add(tx.id);
						internalBondSellIds.add(matchedSell.id);
					}
				}
			}
		}

		const dayAsOfDate = new Date(`${dayStr}T23:59:59.000Z`);
		let externalCashFlowPln = 0;

		for (const tx of dayTxs) {
			const absVal = Math.abs(tx.executedValue);
			const { txType, isPlannerCashTransfer, isWithdrawal, isDeposit } =
				classifyTx(tx);

			// Skip internal CASH deduction created by the planner or paired BONDS -> CASH transfer
			if (isPlannerCashTransfer || skippedInternalCashIds.has(tx.id)) continue;

			if (isDeposit) {
				cashPln += absVal;
				netInvestedPln += absVal;
				externalCashFlowPln += absVal;
			} else if (isWithdrawal) {
				cashPln = Math.max(0, cashPln - absVal);
				netInvestedPln = Math.max(0, netInvestedPln - absVal);
				externalCashFlowPln -= absVal;
			} else if (txType === "BUY") {
				const availableCash = Math.max(0, cashPln);
				const usedCash = Math.min(availableCash, absVal);
				const directContribution = absVal - usedCash;

				cashPln = availableCash - usedCash;
				netInvestedPln += directContribution;
				externalCashFlowPln += directContribution;

				if (isBondTransaction(tx)) {
					const seriesCode = extractBondSeriesCode(tx);
					const bondCapital = absVal > 0 ? absVal : Math.abs(tx.quantity) * 100;
					const bondQty =
						Math.abs(tx.quantity) > 0
							? Math.abs(tx.quantity)
							: bondCapital > 0
								? bondCapital / 100
								: 0;
					const basePrefix = seriesCode.replace(/\d+$/, "");

					const fallbackRate =
						bondRateBySeries.get(seriesCode) ??
						dictionaries.configMap[seriesCode]?.firstYearRate ??
						dictionaries.configMap[basePrefix]?.firstYearRate ??
						6.0;

					bondLots.push({
						ticker: tx.ticker?.trim() || null,
						seriesCode,
						quantity: bondQty,
						investedCapital: bondCapital,
						purchaseDate: tx.executedAt,
						interestRate: fallbackRate,
					});
				} else if (
					tx.ticker &&
					tx.ticker !== "CASH" &&
					tx.ticker !== "UNKNOWN"
				) {
					const yahooSym = resolveYahooSymbol(tx.ticker);
					if (yahooSym) {
						const prev = holdings.get(yahooSym) ?? { qty: 0, costPln: 0 };
						holdings.set(yahooSym, {
							qty: prev.qty + Math.abs(tx.quantity),
							costPln: prev.costPln + absVal,
						});
					} else {
						untickeredAssetsPln += absVal;
					}
				} else if (tx.category !== "CASH") {
					// Preserve cost basis for custom/manual assets without a market ticker
					untickeredAssetsPln += absVal;
				}
			} else if (txType === "SELL") {
				const rStr = (tx as { rationale?: string | null }).rationale ?? "";

				if (isBondTransaction(tx)) {
					const releasedCost = redeemBondLots(
						bondLots,
						tx,
						dictionaries,
						dayAsOfDate,
					);

					const isInternalToCash =
						rStr.startsWith("[TRANSFER WEWNĘTRZNY]") ||
						internalBondSellIds.has(tx.id);

					// Untyped legacy bond sales without a paired local CASH BUY must leave the portfolio
					if (isInternalToCash) {
						cashPln += absVal;
					} else {
						externalCashFlowPln -= absVal;
						netInvestedPln = Math.max(0, netInvestedPln - releasedCost);
					}
				} else {
					if (tracksCash) {
						cashPln += absVal;
					} else {
						externalCashFlowPln -= absVal;
					}

					if (tx.ticker && tx.ticker !== "CASH" && tx.ticker !== "UNKNOWN") {
						const yahooSym = resolveYahooSymbol(tx.ticker);
						if (yahooSym) {
							const prev = holdings.get(yahooSym) ?? { qty: 0, costPln: 0 };
							const soldQty = Math.abs(tx.quantity);
							const soldRatio =
								prev.qty > 0 ? Math.min(1, soldQty / prev.qty) : 1;
							const releasedCost = prev.costPln * soldRatio;

							holdings.set(yahooSym, {
								qty: Math.max(0, prev.qty - soldQty),
								costPln: Math.max(0, prev.costPln - releasedCost),
							});

							if (!tracksCash) {
								netInvestedPln = Math.max(0, netInvestedPln - releasedCost);
							}
						}
					} else if (tx.category !== "CASH") {
						untickeredAssetsPln = Math.max(0, untickeredAssetsPln - absVal);
						if (!tracksCash) {
							netInvestedPln = Math.max(0, netInvestedPln - absVal);
						}
					}
				}
			} else if (txType === "INTEREST") {
				if (tracksCash) {
					cashPln += tx.executedValue;
				}
			}
		}

		// End-of-day valuation in PLN
		let marketAssetsPln = untickeredAssetsPln;
		for (const [yahooSym, pos] of holdings.entries()) {
			if (pos.qty <= 1e-8) continue;
			const closePrice = prices[yahooSym]?.[dayStr] ?? 0;

			if (closePrice > 0) {
				const rawCurrency = (symbolCurrencyMap.get(yahooSym) || "PLN").trim();
				const priceMultiplier =
					rawCurrency === "GBp" || rawCurrency === "GBX" ? 0.01 : 1;
				const fxToPln = getFxRateToPln(rawCurrency, dayStr, prices);
				marketAssetsPln += pos.qty * closePrice * priceMultiplier * fxToPln;
			} else {
				// Fallback to cost basis (or live unit price) so unquoted tickers never crash to 0 PLN
				const fallbackUnitPln = fallbackUnitPricePlnBySymbol.get(yahooSym);
				marketAssetsPln +=
					pos.costPln > 0
						? pos.costPln
						: fallbackUnitPln
							? pos.qty * fallbackUnitPln
							: 0;
			}
		}

		let bondsValuePln = 0;
		for (const lot of bondLots) {
			if (lot.investedCapital <= 0.01) continue;
			const computed = calculateLiveBondValue(
				lot.investedCapital,
				lot.interestRate,
				lot.purchaseDate,
				lot.seriesCode,
				dictionaries.inflationMap,
				dictionaries.configMap,
				dayAsOfDate,
			).value;

			// Never allow a valid bond lot to drop to 0 PLN if series metadata is missing
			bondsValuePln += computed > 0 ? computed : lot.investedCapital;
		}

		const effectiveCashPln = Math.abs(cashPln) < 1.0 ? 0 : Math.max(0, cashPln);
		const totalValuePln = Math.max(
			0,
			marketAssetsPln + bondsValuePln + effectiveCashPln,
		);

		// Add only inflows to the denominator so full redemptions/withdrawals never collapse TWR to -100%
		const capitalAtRisk = prevTotalValuePln + Math.max(0, externalCashFlowPln);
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

export async function rebuildAllPortfoliosHistory(userId?: string) {
	const portfolios = await db.portfolio.findMany({
		where: userId ? { userId } : undefined,
		select: { id: true },
	});

	await Promise.all(portfolios.map((p) => rebuildPortfolioHistory(p.id)));
	return portfolios.length;
}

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
		const capitalAtRisk = prevVal + Math.max(0, row.externalCashFlow);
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

	const getTrailingTwr = (daysBack: number): number | null => {
		if (!lastPoint || combinedSeries.length < 2) return null;
		const targetDate = shiftDateStr(lastPoint.date, -daysBack);
		if (firstPoint.date > targetDate) return null;
		const ref = [...combinedSeries].reverse().find((p) => p.date <= targetDate);
		if (!ref || ref.twrIndex <= 0) return null;
		return round2((lastPoint.twrIndex / ref.twrIndex - 1) * 100);
	};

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

	const mwrXirrPercent = calculateMwrXirrFromSeries(
		combinedSeries,
		windowEndStr,
	);

	let totalDividendsPln = 0;
	let totalBondInterestPln = 0;
	for (const tx of transactions) {
		if (tx.category === "BONDS") totalBondInterestPln += tx.executedValue;
		else totalDividendsPln += tx.executedValue;
	}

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

/**
 * Computes a standalone daily valuation, profit, and TWR series strictly for BONDS
 * (no Yahoo calls; works identically for bond-only, mixed, and fully redeemed portfolios).
 */
export function computeBondOnlyDailySeries(
	transactions: BondOnlyTxInput[],
	assets: BondOnlyAssetInput[],
	dictionaries: Awaited<ReturnType<typeof getBondDictionaries>>,
): ReplayedSnapshot[] {
	const bondTxs = transactions.filter(isBondTransaction).sort((a, b) => {
		const tDiff =
			new Date(a.executedAt).getTime() - new Date(b.executedAt).getTime();
		if (tDiff !== 0) return tDiff;
		return (a.id ?? "").localeCompare(b.id ?? "");
	});

	if (bondTxs.length === 0) return [];

	const bondRateBySeries = new Map<string, number>();
	for (const asset of assets) {
		if (
			asset.category === "BONDS" &&
			asset.ticker &&
			asset.interestRate != null &&
			asset.interestRate > 0
		) {
			const cleanSeries = asset.ticker.split("_")[0].trim().toUpperCase();
			bondRateBySeries.set(cleanSeries, asset.interestRate);
		}
	}

	const todayStr = new Date().toISOString().slice(0, 10);
	const startDateStr = new Date(bondTxs[0].executedAt)
		.toISOString()
		.slice(0, 10);
	if (startDateStr > todayStr) return [];

	const txByDate = new Map<string, BondOnlyTxInput[]>();
	for (const tx of bondTxs) {
		const dStr = new Date(tx.executedAt).toISOString().slice(0, 10);
		const list = txByDate.get(dStr) ?? [];
		list.push(tx);
		txByDate.set(dStr, list);
	}

	const bondLots: BondLot[] = [];
	let netInvestedPln = 0;
	let prevTotalValuePln = 0;
	let twrIndex = 1.0;

	return generateCalendarDates(startDateStr, todayStr).map((dayStr) => {
		const dayTxs = [...(txByDate.get(dayStr) ?? [])].sort((a, b) => {
			const aIsBuy = String(a.type).toUpperCase() === "BUY" ? 0 : 1;
			const bIsBuy = String(b.type).toUpperCase() === "BUY" ? 0 : 1;
			return aIsBuy - bIsBuy;
		});
		const dayAsOfDate = new Date(`${dayStr}T23:59:59.000Z`);
		let externalCashFlowPln = 0;

		for (const tx of dayTxs) {
			const txType = String(tx.type).toUpperCase();
			const absVal = Math.abs(Number(tx.executedValue)) || 0;

			if (txType === "BUY") {
				const seriesCode = extractBondSeriesCode(tx);
				const bondCapital = absVal > 0 ? absVal : Math.abs(tx.quantity) * 100;
				const bondQty =
					Math.abs(tx.quantity) > 0
						? Math.abs(tx.quantity)
						: bondCapital > 0
							? bondCapital / 100
							: 0;
				const basePrefix = seriesCode.replace(/\d+$/, "");
				const fallbackRate =
					bondRateBySeries.get(seriesCode) ??
					dictionaries.configMap[seriesCode]?.firstYearRate ??
					dictionaries.configMap[basePrefix]?.firstYearRate ??
					6.0;

				bondLots.push({
					ticker: tx.ticker?.trim() || null,
					seriesCode,
					quantity: bondQty,
					investedCapital: bondCapital,
					purchaseDate: new Date(tx.executedAt),
					interestRate: fallbackRate,
				});

				netInvestedPln += bondCapital;
				externalCashFlowPln += bondCapital;
			} else if (txType === "SELL") {
				const releasedCost = redeemBondLots(
					bondLots,
					tx,
					dictionaries,
					dayAsOfDate,
				);
				externalCashFlowPln -= absVal;
				netInvestedPln = Math.max(0, netInvestedPln - releasedCost);
			}
		}

		let bondsValuePln = 0;
		for (const lot of bondLots) {
			if (lot.investedCapital <= 0.01) continue;
			const computed = calculateLiveBondValue(
				lot.investedCapital,
				lot.interestRate,
				lot.purchaseDate,
				lot.seriesCode,
				dictionaries.inflationMap,
				dictionaries.configMap,
				dayAsOfDate,
			).value;
			bondsValuePln += computed > 0 ? computed : lot.investedCapital;
		}

		const totalValuePln = Math.max(0, bondsValuePln);
		const dailyProfit = totalValuePln - prevTotalValuePln - externalCashFlowPln;
		const capitalAtRisk = prevTotalValuePln + Math.max(0, externalCashFlowPln);
		const dailyTwrReturn =
			capitalAtRisk > 0.01 ? dailyProfit / capitalAtRisk : 0;

		twrIndex = twrIndex * (1 + dailyTwrReturn);
		prevTotalValuePln = totalValuePln;

		return {
			date: dayStr,
			totalValue: round2(totalValuePln),
			investedValue: round2(netInvestedPln),
			externalCashFlow: round2(externalCashFlowPln),
			dailyTwrReturn: Number(dailyTwrReturn.toFixed(8)),
			twrIndex: Number(twrIndex.toFixed(8)),
			dailyProfit: round2(dailyProfit),
		};
	});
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
	const trimmed = rawCurrency.trim();
	const normalized =
		trimmed === "GBp" || trimmed === "GBX" ? "GBP" : trimmed.toUpperCase();
	if (normalized === "PLN") return 1;

	const pairSeries = prices[`${normalized}PLN=X`];
	if (pairSeries?.[dateStr] && pairSeries[dateStr] > 0) {
		return pairSeries[dateStr];
	}

	// Prefer the most recent rate on or before dateStr instead of the earliest in window
	if (pairSeries) {
		const validEntries = Object.entries(pairSeries)
			.filter(([, v]) => Number.isFinite(v) && v > 0)
			.sort(([a], [b]) => a.localeCompare(b));

		for (let i = validEntries.length - 1; i >= 0; i--) {
			if (validEntries[i][0] <= dateStr) {
				return validEntries[i][1];
			}
		}

		if (validEntries.length > 0) {
			return validEntries[0][1];
		}
	}

	const staticFallback: Record<string, number> = {
		USD: 4.0,
		EUR: 4.3,
		GBP: 5.0,
	};
	return staticFallback[normalized] ?? 1;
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
