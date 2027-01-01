"use client";

import { differenceInDays, format } from "date-fns";
import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { ChartDataPoint } from "../dashboard/PortfolioChart";
import { DateRange } from "react-day-picker";
import { PortfolioWithAssets } from "@/lib/types";

export interface SimulatedSnapshot {
	id: string;
	portfolioId: string;
	date: string | Date;
	totalValue: number;
	investedValue: number;
	dailyChange: number;
	isPositive: boolean;
	isLive?: boolean;
	externalCashFlow?: number;
	dailyTwrReturn?: number;
	twrIndex?: number;
}

interface AggregatedDailyPoint {
	date: string;
	totalValue: number;
	investedValue: number;
	exactChangePLN: number;
	netCashFlow: number;
	twrIndex: number;
	isLive: boolean;
}

interface UseDashboardDataProps {
	portfolios: PortfolioWithAssets[];
	snapshots: SimulatedSnapshot[];
	realSnapshots?: SimulatedSnapshot[];
	userIndices?: string[];
	indexQuotes?: Record<string, number>;
	indexQuotesHistory?: Record<string, Record<string, number>>;
	// PLN-converted index history used strictly for the Benchmark tab
	indexQuotesHistoryPln?: Record<string, Record<string, number>>;
}

const getDateStr = (d: string | Date): string => {
	const dateObj = typeof d === "string" ? new Date(d) : d;
	return `${dateObj.getUTCFullYear()}-${String(dateObj.getUTCMonth() + 1).padStart(2, "0")}-${String(dateObj.getUTCDate()).padStart(2, "0")}`;
};

const getUtcWeekEnd = (dateStr: string): string => {
	const d = new Date(`${dateStr}T00:00:00Z`);
	const dow = d.getUTCDay(); // 0 = Sun .. 6 = Sat
	const diffToSunday = dow === 0 ? 0 : 7 - dow;
	d.setUTCDate(d.getUTCDate() + diffToSunday);
	const rawKey = d.toISOString().slice(0, 10);
	const todayIso = getDateStr(new Date());
	return rawKey > todayIso ? todayIso : rawKey;
};

// Pure helper to build daily-compounded TWR and cash flows for any portfolio subset
// Pure helper to build daily-compounded TWR and cash flows for any portfolio subset
function buildAggregatedDailySeries(
	dedupedAllSnapshots: SimulatedSnapshot[],
	targetPortfolioIds: string[],
	portfolios: PortfolioWithAssets[],
): AggregatedDailyPoint[] {
	if (dedupedAllSnapshots.length === 0 || targetPortfolioIds.length === 0) {
		return [];
	}

	const uniqueTargetIds = Array.from(new Set(targetPortfolioIds));
	const targetSet = new Set(uniqueTargetIds);
	const snapsByDate = new Map<string, SimulatedSnapshot[]>();
	dedupedAllSnapshots.forEach((snap) => {
		if (!targetSet.has(snap.portfolioId)) return;
		const d = getDateStr(snap.date);
		const list = snapsByDate.get(d);
		if (list) list.push(snap);
		else snapsByDate.set(d, [snap]);
	});

	const allDates = Array.from(snapsByDate.keys()).sort();
	if (allDates.length === 0) return [];

	const lastKnownState: Record<
		string,
		{ value: number; invested: number; twrIndex: number }
	> = {};
	let prevAggVal = 0;
	let aggTwrIndex = 1.0;

	const todayStr = getDateStr(new Date());
	const dailySeries: AggregatedDailyPoint[] = [];

	// Per-portfolio tracking strictly for today's live reconciliation
	const prevBeforeToday: Record<string, { value: number; invested: number }> =
		{};
	const todaySnapSet = new Set<string>();
	const todayCashFlowByPortfolio = new Map<string, number>();
	const todayChangeByPortfolio = new Map<string, number>();

	allDates.forEach((dateStr) => {
		const snapsToday = snapsByDate.get(dateStr) || [];
		let dayNetCashFlow = 0;
		let dayExactChangePLN = 0;
		let isLiveSnapshot = false;

		if (dateStr === todayStr) {
			Object.entries(lastKnownState).forEach(([pId, state]) => {
				prevBeforeToday[pId] = {
					value: state.value,
					invested: state.invested,
				};
			});
		}

		snapsToday.forEach((snap) => {
			if (snap.id === "LIVE" || snap.isLive) isLiveSnapshot = true;

			const prevState = lastKnownState[snap.portfolioId];
			const cashFlow =
				snap.externalCashFlow !== undefined
					? snap.externalCashFlow
					: prevState
						? snap.investedValue - prevState.invested
						: snap.investedValue;

			const exactChange = prevState
				? snap.totalValue - prevState.value - cashFlow
				: snap.dailyChange || 0;

			dayNetCashFlow += cashFlow;
			dayExactChangePLN += exactChange;

			if (dateStr === todayStr) {
				todaySnapSet.add(snap.portfolioId);
				todayCashFlowByPortfolio.set(
					snap.portfolioId,
					(todayCashFlowByPortfolio.get(snap.portfolioId) ?? 0) + cashFlow,
				);
				todayChangeByPortfolio.set(
					snap.portfolioId,
					(todayChangeByPortfolio.get(snap.portfolioId) ?? 0) + exactChange,
				);
			}

			lastKnownState[snap.portfolioId] = {
				value: snap.totalValue,
				invested: snap.investedValue,
				twrIndex: snap.twrIndex ?? prevState?.twrIndex ?? 1.0,
			};
		});

		let dayTotalValue = 0;
		let dayInvestedValue = 0;
		uniqueTargetIds.forEach((pId) => {
			if (lastKnownState[pId]) {
				dayTotalValue += lastKnownState[pId].value;
				dayInvestedValue += lastKnownState[pId].invested;
			}
		});

		const capitalAtRisk = prevAggVal + dayNetCashFlow;
		const dailyR =
			capitalAtRisk > 0.01
				? (dayTotalValue - capitalAtRisk) / capitalAtRisk
				: 0;
		aggTwrIndex = aggTwrIndex * (1 + dailyR);
		prevAggVal = dayTotalValue;

		dailySeries.push({
			date: dateStr,
			totalValue: dayTotalValue,
			investedValue: dayInvestedValue,
			exactChangePLN: dayExactChangePLN,
			netCashFlow: dayNetCashFlow,
			twrIndex: aggTwrIndex,
			isLive: isLiveSnapshot || dateStr === todayStr,
		});
	});

	// Reconcile today's bar per portfolio so bonds/cash or missing-snapshot portfolios stay additive
	const dayOfWeek = new Date(`${todayStr}T00:00:00Z`).getUTCDay();
	const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
	const lastIdx = dailySeries.length - 1;

	if (
		!isWeekend &&
		portfolios.length > 0 &&
		dailySeries.length > 0 &&
		dailySeries[lastIdx].date === todayStr
	) {
		let updatedTotal = dailySeries[lastIdx].totalValue;
		let updatedChange = dailySeries[lastIdx].exactChangePLN;
		let anyPortfolioLiveSynced = false;

		uniqueTargetIds.forEach((pId) => {
			if (!todaySnapSet.has(pId)) return;

			const p = portfolios.find((port) => port.id === pId);
			if (!p) return;

			let livePortfolioVal = 0;
			let hasMarketAssets = false;
			p.assets.forEach((a) => {
				livePortfolioVal += a.currentValue || 0;
				if (
					a.category !== "BONDS" &&
					a.category !== "CASH" &&
					(a.quantity || 0) > 0
				) {
					hasMarketAssets = true;
				}
			});
			console.log({
				name: p.name,
				hasSnapToday: todaySnapSet.has(pId),
				hasMarketAssets,
				livePortfolioVal,
				snapPortVal: lastKnownState[pId]?.value ?? null,
				prevPortVal: prevBeforeToday[pId]?.value ?? null,
				diff: livePortfolioVal - (lastKnownState[pId]?.value ?? 0),
			});
			if (!hasMarketAssets || livePortfolioVal <= 0) return;

			const prevPortVal = prevBeforeToday[pId]?.value ?? 0;
			const portCashFlow = todayCashFlowByPortfolio.get(pId) ?? 0;
			const livePortChange = livePortfolioVal - prevPortVal - portCashFlow;

			const snapPortVal = lastKnownState[pId]?.value ?? 0;
			const snapPortChange = todayChangeByPortfolio.get(pId) ?? 0;

			updatedTotal += livePortfolioVal - snapPortVal;
			updatedChange += livePortChange - snapPortChange;
			anyPortfolioLiveSynced = true;
		});

		if (anyPortfolioLiveSynced) {
			const prevVal = lastIdx > 0 ? dailySeries[lastIdx - 1].totalValue : 0;
			const prevTwr = lastIdx > 0 ? dailySeries[lastIdx - 1].twrIndex : 1.0;
			const todayCashFlow = dailySeries[lastIdx].netCashFlow;
			const liveCapitalAtRisk = prevVal + todayCashFlow;
			const liveDailyR =
				liveCapitalAtRisk > 0.01 ? updatedChange / liveCapitalAtRisk : 0;

			dailySeries[lastIdx] = {
				...dailySeries[lastIdx],
				totalValue: updatedTotal,
				exactChangePLN: updatedChange,
				twrIndex: prevTwr * (1 + liveDailyR),
				isLive: true,
			};
		}
	}

	return dailySeries;
}

export function useDashboardData({
	portfolios,
	snapshots,
	realSnapshots = [],
	userIndices = [],
	indexQuotesHistory = {},
	indexQuotesHistoryPln,
}: UseDashboardDataProps) {
	const router = useRouter();
	const pathname = usePathname();
	const searchParams = useSearchParams();

	const [isPending, startTransition] = useTransition();
	const [dataMode, setDataMode] = useState<"REAL" | "SIMULATED">("REAL");
	const [chartMode, setChartMode] = useState<"VALUE" | "PERCENTAGE">("VALUE");
	const [selectedIds, setSelectedIds] = useState(["ALL"]);
	// null = follow global header selection; array = custom subset for benchmark TOTAL_CAPITAL
	const [benchmarkSumIds, setBenchmarkSumIds] = useState<string[] | null>(null);

	const activeRange = searchParams.get("range") || "1M";
	const currentFrom = searchParams.get("from") || "";
	const currentTo = searchParams.get("to") || "";
	const fromDate = useMemo(
		() => (currentFrom ? new Date(currentFrom) : undefined),
		[currentFrom],
	);
	const toDate = useMemo(
		() => (currentTo ? new Date(currentTo) : undefined),
		[currentTo],
	);

	const allTransactions = useMemo(() => {
		return portfolios.flatMap((p) => p.transactionHistories || []);
	}, [portfolios]);

	const filteredTransactions = useMemo(() => {
		if (selectedIds.includes("ALL")) return allTransactions;
		return allTransactions.filter((tx) => selectedIds.includes(tx.portfolioId));
	}, [allTransactions, selectedIds]);

	const togglePortfolio = (id: string) => {
		setSelectedIds((prev: string[]) => {
			if (id === "ALL") return ["ALL"];
			const newIds = prev.includes(id)
				? prev.filter((p) => p !== "ALL" && p !== id)
				: [...prev.filter((p) => p !== "ALL"), id];
			return newIds.length === 0 ? ["ALL"] : newIds;
		});
	};

	const handleRangeChange = (range: string) => {
		const params = new URLSearchParams(searchParams.toString());
		params.set("range", range);
		if (range !== "CUSTOM") {
			params.delete("from");
			params.delete("to");
		}
		startTransition(() => {
			router.push(`${pathname}?${params.toString()}`, { scroll: false });
		});
	};

	const handleDateRangeSelect = (range: DateRange | undefined) => {
		const params = new URLSearchParams(searchParams.toString());
		if (range?.from) {
			params.set("range", "CUSTOM");
			params.set("from", format(range.from, "yyyy-MM-dd"));
		} else {
			params.delete("from");
		}
		if (range?.to) {
			params.set("to", format(range.to, "yyyy-MM-dd"));
		} else {
			params.delete("to");
		}
		startTransition(() => {
			router.push(`${pathname}?${params.toString()}`, { scroll: false });
		});
	};

	const effectiveBenchmarkSumIds = useMemo(() => {
		const headerFallbackIds = selectedIds.includes("ALL")
			? portfolios.map((p) => p.id)
			: selectedIds;
		if (!benchmarkSumIds || benchmarkSumIds.length === 0) {
			return headerFallbackIds;
		}
		const validIds = benchmarkSumIds.filter((id) =>
			portfolios.some((p) => p.id === id),
		);
		return validIds.length > 0 ? validIds : headerFallbackIds;
	}, [benchmarkSumIds, selectedIds, portfolios]);

	const selectedPortfolios = selectedIds.includes("ALL")
		? portfolios
		: portfolios.filter((p) => selectedIds.includes(p.id));

	const activePortfolios = selectedPortfolios.map((p) => ({
		id: p.id,
		name: p.name,
	}));

	const totalInvested = selectedPortfolios.reduce(
		(sum, p) =>
			sum +
			p.assets.reduce((assetSum, a) => assetSum + (a.investedCapital || 0), 0),
		0,
	);
	const totalCurrent = selectedPortfolios.reduce(
		(sum, p) =>
			sum +
			p.assets.reduce((assetSum, a) => assetSum + (a.currentValue || 0), 0),
		0,
	);
	const totalPnL = totalCurrent - totalInvested;
	const totalPnLPct = totalInvested > 0 ? (totalPnL / totalInvested) * 100 : 0;

	const observedAssets = useMemo(() => {
		if (!portfolios || portfolios.length === 0) return [];
		const allAssets = portfolios.flatMap((p) => p.assets || []);
		const riskAssets = allAssets.filter(
			(a) =>
				a.category !== "BONDS" &&
				a.category !== "CASH" &&
				a.isObserved === true,
		);
		const uniqueAssets = [];
		const seenIdentifiers = new Set();
		for (const asset of riskAssets) {
			const identifier = asset.name || asset.ticker;
			if (!seenIdentifiers.has(identifier)) {
				seenIdentifiers.add(identifier);
				uniqueAssets.push(asset);
			}
		}
		return uniqueAssets;
	}, [portfolios]);

	const activeSourceSnapshots = useMemo(
		() => (dataMode === "SIMULATED" ? snapshots : realSnapshots),
		[dataMode, snapshots, realSnapshots],
	);

	const oldestRealSnapshotDate = useMemo(() => {
		if (!activeSourceSnapshots || activeSourceSnapshots.length === 0)
			return new Date();
		const oldestTime = activeSourceSnapshots.reduce((min, s) => {
			const sDate = new Date(s.date).getTime();
			return sDate < min ? sDate : min;
		}, new Date().getTime());
		return new Date(oldestTime);
	}, [activeSourceSnapshots]);

	const isRangeDisabled = (range: string) => {
		if (dataMode === "SIMULATED") return false;
		const daysAvailable = differenceInDays(new Date(), oldestRealSnapshotDate);
		switch (range) {
			case "3M":
				return daysAvailable < 30;
			case "YTD": {
				const now = new Date();
				const utcYearStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
				return (
					daysAvailable < Math.min(30, differenceInDays(now, utcYearStart))
				);
			}
			case "1Y":
				return daysAvailable < 90;
			case "3Y":
				return daysAvailable < 365;
			case "5Y":
				return daysAvailable < 1095;
			default:
				return false;
		}
	};

	// Compute cutoff date for the selected range strictly in UTC
	const rangeCutoffDate = useMemo(() => {
		const now = new Date();
		now.setUTCHours(0, 0, 0, 0);

		switch (activeRange) {
			case "1W":
				return new Date(now.setUTCDate(now.getUTCDate() - 7));
			case "1M":
				return new Date(now.setUTCMonth(now.getUTCMonth() - 1));
			case "3M":
				return new Date(now.setUTCMonth(now.getUTCMonth() - 3));
			case "6M":
				return new Date(now.setUTCMonth(now.getUTCMonth() - 6));
			case "YTD":
				return new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
			case "1Y":
				return new Date(now.setUTCFullYear(now.getUTCFullYear() - 1));
			case "3Y":
				return new Date(now.setUTCFullYear(now.getUTCFullYear() - 3));
			case "5Y":
				return new Date(now.setUTCFullYear(now.getUTCFullYear() - 5));
			case "CUSTOM":
				return fromDate ? new Date(fromDate) : new Date(0);
			case "MAX":
			default:
				return new Date(0);
		}
	}, [activeRange, fromDate]);

	// STEP 1: Deduplicate all (portfolioId, YYYY-MM-DD) snapshots globally before any calculations
	const dedupedAllSnapshots = useMemo(() => {
		if (activeSourceSnapshots.length === 0) return [];
		const dedupMap = new Map<string, SimulatedSnapshot>();

		activeSourceSnapshots.forEach((snap) => {
			const dayKey = `${snap.portfolioId}|${getDateStr(snap.date)}`;
			const isLiveSnap = snap.id === "LIVE" || Boolean(snap.isLive);
			const existing = dedupMap.get(dayKey);

			if (!existing) {
				dedupMap.set(dayKey, snap);
				return;
			}

			const existingIsLive = existing.id === "LIVE" || Boolean(existing.isLive);
			if (isLiveSnap && !existingIsLive) {
				dedupMap.set(dayKey, {
					...existing,
					totalValue: snap.totalValue,
					externalCashFlow: existing.externalCashFlow ?? snap.externalCashFlow,
					isLive: true,
				});
			} else if (!isLiveSnap && existingIsLive) {
				dedupMap.set(dayKey, {
					...snap,
					totalValue: existing.totalValue,
					externalCashFlow: snap.externalCashFlow ?? existing.externalCashFlow,
					isLive: true,
				});
			} else if (
				new Date(snap.date).getTime() >= new Date(existing.date).getTime()
			) {
				dedupMap.set(dayKey, snap);
			}
		});

		return Array.from(dedupMap.values()).sort(
			(a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
		);
	}, [activeSourceSnapshots]);

	// STEP 2: Compute daily aggregated series & TWR on full deduplicated history
	const fullAggregatedDailySeries = useMemo(() => {
		const activePortfolioIds = selectedIds.includes("ALL")
			? Array.from(new Set(dedupedAllSnapshots.map((s) => s.portfolioId)))
			: selectedIds;
		return buildAggregatedDailySeries(
			dedupedAllSnapshots,
			activePortfolioIds,
			portfolios,
		);
	}, [dedupedAllSnapshots, portfolios, selectedIds]);

	// Reuse fullAggregatedDailySeries unless the user overrode the benchmark sum composition
	const benchmarkAggregatedSeries = useMemo(() => {
		if (!benchmarkSumIds) return fullAggregatedDailySeries;
		return buildAggregatedDailySeries(
			dedupedAllSnapshots,
			effectiveBenchmarkSumIds,
			portfolios,
		);
	}, [
		benchmarkSumIds,
		fullAggregatedDailySeries,
		dedupedAllSnapshots,
		effectiveBenchmarkSumIds,
		portfolios,
	]);

	// STEP 3: Build window series for Daily PnL, Capital Value (PLN & TWR %), and PME Market Benchmark
	const { portfolioChartData, absoluteChartData, benchmarkChartData } =
		useMemo(() => {
			// Fall back to raw history only if PLN-converted series is not supplied
			const benchmarkQuotesHistory =
				indexQuotesHistoryPln ?? indexQuotesHistory;

			if (
				fullAggregatedDailySeries.length === 0 &&
				benchmarkAggregatedSeries.length === 0 &&
				Object.keys(benchmarkQuotesHistory).length === 0
			) {
				return {
					portfolioChartData: [],
					absoluteChartData: [],
					benchmarkChartData: [],
				};
			}

			const cutoffStr = getDateStr(rangeCutoffDate);
			const toStr =
				activeRange === "CUSTOM" && toDate ? getDateStr(toDate) : null;

			const preWindowEntry = [...fullAggregatedDailySeries]
				.reverse()
				.find((p) => p.date < cutoffStr);
			const baseWindowTwr = preWindowEntry?.twrIndex ?? 1.0;

			const windowSeries = fullAggregatedDailySeries.filter(
				(p) => p.date >= cutoffStr && (!toStr || p.date <= toStr),
			);

			const spanDays =
				windowSeries.length >= 2
					? differenceInDays(
							new Date(
								`${windowSeries[windowSeries.length - 1].date}T00:00:00Z`,
							),
							new Date(`${windowSeries[0].date}T00:00:00Z`),
						)
					: 0;

			// Keep daily resolution up to 2 years; beyond 2 years downsample to UTC weeks
			// while preserving the exact daily-compounded twrIndex
			let displaySeries = windowSeries;
			if (spanDays > 730) {
				const weekMap = new Map<string, AggregatedDailyPoint>();
				windowSeries.forEach((entry) => {
					const weekKey = getUtcWeekEnd(entry.date);
					const existing = weekMap.get(weekKey);
					if (!existing) {
						weekMap.set(weekKey, { ...entry, date: weekKey });
					} else {
						weekMap.set(weekKey, {
							...entry,
							date: weekKey,
							exactChangePLN: existing.exactChangePLN + entry.exactChangePLN,
							netCashFlow: existing.netCashFlow + entry.netCashFlow,
							isLive: existing.isLive || entry.isLive,
						});
					}
				});
				displaySeries = Array.from(weekMap.values());
			}

			const finalAbsoluteData = displaySeries.map((point) => ({
				date: point.date,
				exactChangePLN: Number(point.exactChangePLN.toFixed(2)),
				totalPortfolioValue: Number(point.totalValue.toFixed(2)),
				netCashFlow: Number(point.netCashFlow.toFixed(2)),
				isLive: point.isLive,
			}));

			const finalChartData: ChartDataPoint[] =
				chartMode === "PERCENTAGE"
					? displaySeries.map((point) => {
							const windowTwr = point.twrIndex / baseWindowTwr;
							return {
								date: point.date,
								value: Number(((windowTwr - 1) * 100).toFixed(2)),
								invested: 0,
								twrIndex: windowTwr,
							};
						})
					: displaySeries.map((point) => ({
							date: point.date,
							value: Number(point.totalValue.toFixed(2)),
							invested: Number(point.investedValue.toFixed(2)),
							twrIndex: point.twrIndex / baseWindowTwr,
						}));

			// ============================================================================
			// BENCHMARK CHART (PME cash-flow matched indices in VALUE mode, TWR in % mode)
			// ============================================================================
			const activePortfolioIds = selectedIds.includes("ALL")
				? Array.from(new Set(dedupedAllSnapshots.map((s) => s.portfolioId)))
				: selectedIds;

			const preBenchEntry = [...benchmarkAggregatedSeries]
				.reverse()
				.find((p) => p.date < cutoffStr);
			const baseBenchTwr = preBenchEntry?.twrIndex ?? 1.0;

			const benchWindowSeries = benchmarkAggregatedSeries.filter(
				(p) => p.date >= cutoffStr && (!toStr || p.date <= toStr),
			);
			const firstBenchDay = benchWindowSeries[0];
			const lastBenchDay = benchWindowSeries[benchWindowSeries.length - 1];

			const maxBenchStr = toStr || getDateStr(new Date());
			const benchStartStr = firstBenchDay
				? firstBenchDay.date > cutoffStr
					? firstBenchDay.date
					: cutoffStr
				: cutoffStr;

			const benchmarkDatesSet = new Set<string>();
			userIndices.forEach((idx) => {
				if (benchmarkQuotesHistory[idx]) {
					Object.keys(benchmarkQuotesHistory[idx]).forEach((d) => {
						if (d >= benchStartStr && d <= maxBenchStr) {
							benchmarkDatesSet.add(d);
						}
					});
				}
			});

			if (benchmarkDatesSet.size === 0) {
				benchWindowSeries.forEach((p) => benchmarkDatesSet.add(p.date));
			} else if (lastBenchDay && !benchmarkDatesSet.has(lastBenchDay.date)) {
				// Include the latest live portfolio valuation date even before EOD index updates
				benchmarkDatesSet.add(lastBenchDay.date);
			}

			const benchmarkDates = Array.from(benchmarkDatesSet).sort();
			const firstBenchmarkDate = benchmarkDates[0];

			const baseIndexValues: Record<string, number> = {};
			const lastKnownIndexValues: Record<string, number> = {};
			const indexUnits: Record<string, number> = {};
			const anchorValueForIndices = firstBenchDay
				? firstBenchDay.totalValue
				: 0;

			userIndices.forEach((idx) => {
				const history = benchmarkQuotesHistory[idx] || {};
				let firstVal = firstBenchmarkDate
					? history[firstBenchmarkDate]
					: undefined;
				if (firstVal === undefined && firstBenchmarkDate) {
					const availableDates = Object.keys(history).sort();
					// Prefer latest close on or before anchor date to avoid look-ahead bias
					const prevDate = [...availableDates]
						.reverse()
						.find((d) => d <= firstBenchmarkDate);
					const nextDate = availableDates.find((d) => d >= firstBenchmarkDate);
					const fallbackDate = prevDate ?? nextDate;
					firstVal = fallbackDate ? history[fallbackDate] : 0;
				}
				baseIndexValues[idx] = firstVal || 0;
				lastKnownIndexValues[idx] = firstVal || 0;
				indexUnits[idx] =
					firstVal && firstVal > 0 ? anchorValueForIndices / firstVal : 0;
			});

			// Initialize per-portfolio baseline strictly before cutoffStr
			const basePortfolioTwr: Record<string, number> = {};
			const runningPortState: Record<
				string,
				{ value: number; twrIndex: number }
			> = {};
			activePortfolioIds.forEach((pId) => {
				const priorSnaps = dedupedAllSnapshots.filter(
					(s) => s.portfolioId === pId && getDateStr(s.date) < cutoffStr,
				);
				const lastPrior = priorSnaps[priorSnaps.length - 1];
				basePortfolioTwr[pId] = lastPrior?.twrIndex ?? 1.0;
				if (lastPrior) {
					runningPortState[pId] = {
						value: lastPrior.totalValue,
						twrIndex: lastPrior.twrIndex ?? 1.0,
					};
				}
			});

			let snapPtr = 0;
			while (
				snapPtr < dedupedAllSnapshots.length &&
				getDateStr(dedupedAllSnapshots[snapPtr].date) < cutoffStr
			) {
				snapPtr++;
			}

			let benchAggPtr = 0;
			while (
				benchAggPtr < benchmarkAggregatedSeries.length &&
				benchmarkAggregatedSeries[benchAggPtr].date < cutoffStr
			) {
				benchAggPtr++;
			}
			let lastBenchAggEntry = preBenchEntry ?? null;

			const finalBenchmarkData: Array<{
				date: string;
				[key: string]: string | number;
			}> = [];
			benchmarkDates.forEach((dateStr) => {
				while (
					snapPtr < dedupedAllSnapshots.length &&
					getDateStr(dedupedAllSnapshots[snapPtr].date) <= dateStr
				) {
					const s = dedupedAllSnapshots[snapPtr];
					if (activePortfolioIds.includes(s.portfolioId)) {
						runningPortState[s.portfolioId] = {
							value: s.totalValue,
							twrIndex:
								s.twrIndex ?? runningPortState[s.portfolioId]?.twrIndex ?? 1.0,
						};
					}
					snapPtr++;
				}

				let periodCashFlow = 0;
				while (
					benchAggPtr < benchmarkAggregatedSeries.length &&
					benchmarkAggregatedSeries[benchAggPtr].date <= dateStr
				) {
					const entry = benchmarkAggregatedSeries[benchAggPtr];
					// Skip day-0 cash flow because anchorValueForIndices already reflects end-of-day totalValue
					if (firstBenchDay && entry.date > firstBenchDay.date) {
						periodCashFlow += entry.netCashFlow || 0;
					}
					lastBenchAggEntry = entry;
					benchAggPtr++;
				}

				const dataPoint: { date: string; [key: string]: string | number } = {
					date: dateStr,
				};
				if (lastBenchAggEntry) {
					if (chartMode === "PERCENTAGE") {
						dataPoint["TOTAL_CAPITAL"] = Number(
							((lastBenchAggEntry.twrIndex / baseBenchTwr - 1) * 100).toFixed(
								2,
							),
						);
						activePortfolioIds.forEach((pId) => {
							const st = runningPortState[pId];
							if (st) {
								const baseIdx = basePortfolioTwr[pId] || 1.0;
								dataPoint[pId] = Number(
									((st.twrIndex / baseIdx - 1) * 100).toFixed(2),
								);
							}
						});
					} else {
						dataPoint["TOTAL_CAPITAL"] = Number(
							lastBenchAggEntry.totalValue.toFixed(2),
						);
						activePortfolioIds.forEach((pId) => {
							const st = runningPortState[pId];
							if (st) dataPoint[pId] = Number(st.value.toFixed(2));
						});
					}
				}

				userIndices.forEach((idx) => {
					const rawVal = benchmarkQuotesHistory[idx]?.[dateStr];
					if (rawVal !== undefined && rawVal > 0) {
						lastKnownIndexValues[idx] = rawVal;
					}
					const todayValue = lastKnownIndexValues[idx];
					const baseValue = baseIndexValues[idx];

					if (todayValue > 0 && baseValue > 0) {
						if (chartMode === "PERCENTAGE") {
							dataPoint[idx] = Number(
								(((todayValue - baseValue) / baseValue) * 100).toFixed(2),
							);
						} else {
							if (periodCashFlow !== 0) {
								indexUnits[idx] = Math.max(
									0,
									indexUnits[idx] + periodCashFlow / todayValue,
								);
							}
							dataPoint[idx] = Number(
								(indexUnits[idx] * todayValue).toFixed(2),
							);
						}
					}
				});

				finalBenchmarkData.push(dataPoint);
			});

			return {
				portfolioChartData: finalChartData,
				absoluteChartData: finalAbsoluteData,
				benchmarkChartData: finalBenchmarkData,
			};
		}, [
			fullAggregatedDailySeries,
			benchmarkAggregatedSeries,
			dedupedAllSnapshots,
			selectedIds,
			chartMode,
			activeRange,
			rangeCutoffDate,
			toDate,
			userIndices,
			indexQuotesHistory,
			indexQuotesHistoryPln,
		]);
	// STEP 4: Strategies Comparison Chart (Window TWR % or Portfolio Value)
	const portfoliosComparisonData = useMemo(() => {
		if (dedupedAllSnapshots.length === 0) return [];

		const cutoffStr = getDateStr(rangeCutoffDate);
		const toStr =
			activeRange === "CUSTOM" && toDate ? getDateStr(toDate) : null;

		const basePortfolioTwr: Record<string, number> = {};
		const latestPortfolioPoint: Record<
			string,
			{ totalValue: number; twrIndex: number }
		> = {};

		portfolios.forEach((p) => {
			const priorSnaps = dedupedAllSnapshots.filter(
				(s) => s.portfolioId === p.id && getDateStr(s.date) < cutoffStr,
			);
			const lastPrior = priorSnaps[priorSnaps.length - 1];
			basePortfolioTwr[p.id] = lastPrior?.twrIndex ?? 1.0;
			if (lastPrior) {
				latestPortfolioPoint[p.id] = {
					totalValue: lastPrior.totalValue,
					twrIndex: lastPrior.twrIndex ?? 1.0,
				};
			}
		});

		const windowSnaps = dedupedAllSnapshots.filter((s) => {
			const d = getDateStr(s.date);
			return d >= cutoffStr && (!toStr || d <= toStr);
		});
		const allDates = Array.from(
			new Set(windowSnaps.map((s) => getDateStr(s.date))),
		).sort();

		const snapsByDate: Record<string, SimulatedSnapshot[]> = {};
		windowSnaps.forEach((s) => {
			const d = getDateStr(s.date);
			if (!snapsByDate[d]) snapsByDate[d] = [];
			snapsByDate[d].push(s);
		});

		const dailyRows = allDates.map((dateStr) => {
			(snapsByDate[dateStr] || []).forEach((snap) => {
				latestPortfolioPoint[snap.portfolioId] = {
					totalValue: snap.totalValue,
					twrIndex:
						snap.twrIndex ??
						latestPortfolioPoint[snap.portfolioId]?.twrIndex ??
						1.0,
				};
			});

			const row: { date: string; [portfolioId: string]: string | number } = {
				date: dateStr,
			};
			portfolios.forEach((p) => {
				const state = latestPortfolioPoint[p.id];
				if (!state) return;

				if (chartMode === "PERCENTAGE") {
					const baseIdx = basePortfolioTwr[p.id] || 1.0;
					row[p.id] = Number(((state.twrIndex / baseIdx - 1) * 100).toFixed(2));
				} else {
					row[p.id] = Number(state.totalValue.toFixed(2));
				}
			});

			return row;
		});

		const spanDays =
			allDates.length >= 2
				? differenceInDays(
						new Date(`${allDates[allDates.length - 1]}T00:00:00Z`),
						new Date(`${allDates[0]}T00:00:00Z`),
					)
				: 0;

		if (spanDays <= 730) return dailyRows;

		const weekMap = new Map<
			string,
			{ date: string; [portfolioId: string]: string | number }
		>();
		dailyRows.forEach((row) => {
			const weekKey = getUtcWeekEnd(row.date);
			weekMap.set(weekKey, { ...row, date: weekKey });
		});
		return Array.from(weekMap.values());
	}, [
		dedupedAllSnapshots,
		portfolios,
		chartMode,
		activeRange,
		rangeCutoffDate,
		toDate,
	]);

	// STEP 5: Additional metrics computed from the same deduplicated daily series
	const performanceMetrics = useMemo(() => {
		if (fullAggregatedDailySeries.length === 0) {
			return {
				twrTotal: 0,
				return30d: null as number | null,
				return12m: null as number | null,
				cagr: null as number | null,
				mwrXirr: null as number | null,
			};
		}

		const first = fullAggregatedDailySeries[0];
		const last =
			fullAggregatedDailySeries[fullAggregatedDailySeries.length - 1];
		const twrTotal = Number(((last.twrIndex - 1) * 100).toFixed(2));

		const trailingTwr = (days: number): number | null => {
			const target = new Date(`${last.date}T00:00:00Z`);
			target.setUTCDate(target.getUTCDate() - days);
			const targetStr = target.toISOString().slice(0, 10);
			if (first.date > targetStr) return null;
			const ref = [...fullAggregatedDailySeries]
				.reverse()
				.find((p) => p.date <= targetStr);
			if (!ref || ref.twrIndex <= 0) return null;
			return Number(((last.twrIndex / ref.twrIndex - 1) * 100).toFixed(2));
		};

		let cagr: number | null = null;
		const daysElapsed = differenceInDays(
			new Date(`${last.date}T00:00:00Z`),
			new Date(`${first.date}T00:00:00Z`),
		);
		if (daysElapsed >= 90 && last.twrIndex > 0) {
			cagr = Number(
				((Math.pow(last.twrIndex, 365 / daysElapsed) - 1) * 100).toFixed(2),
			);
		}

		// MWR / XIRR via Newton-Raphson (only annualized once history >= 90 days)
		const flows: Array<{ date: string; amount: number }> = [];
		fullAggregatedDailySeries.forEach((p) => {
			if (Math.abs(p.netCashFlow) > 0.01) {
				flows.push({ date: p.date, amount: -p.netCashFlow });
			}
		});
		let mwrXirr: number | null = null;
		if (daysElapsed >= 90 && flows.length > 0 && last.totalValue > 0.01) {
			flows.push({ date: last.date, amount: last.totalValue });
			const t0 = new Date(`${flows[0].date}T00:00:00Z`).getTime();
			const msPerYear = 365 * 24 * 60 * 60 * 1000;
			let rate = 0.1;

			for (let i = 0; i < 100; i++) {
				let npv = 0;
				let dNpv = 0;
				for (const cf of flows) {
					const yrs =
						(new Date(`${cf.date}T00:00:00Z`).getTime() - t0) / msPerYear;
					const factor = Math.pow(1 + rate, yrs);
					npv += cf.amount / factor;
					if (yrs !== 0) {
						dNpv -= (yrs * cf.amount) / (factor * (1 + rate));
					}
				}
				if (Math.abs(npv) < 1e-6) break;
				if (Math.abs(dNpv) < 1e-10) break;
				const next = rate - npv / dNpv;
				rate = next <= -0.999 ? -0.5 : next;
			}
			mwrXirr = Number((rate * 100).toFixed(2));
		}

		return {
			twrTotal,
			return30d: trailingTwr(30),
			return12m: trailingTwr(365),
			cagr,
			mwrXirr,
		};
	}, [fullAggregatedDailySeries]);

	return {
		isPending,
		dataMode,
		setDataMode,
		chartMode,
		setChartMode,
		selectedIds,
		benchmarkSumIds,
		setBenchmarkSumIds,
		effectiveBenchmarkSumIds,
		activeRange,
		fromDate,
		toDate,
		togglePortfolio,
		handleRangeChange,
		handleDateRangeSelect,
		isRangeDisabled,
		filteredTransactions,
		activePortfolios,
		totalInvested,
		totalCurrent,
		totalPnL,
		totalPnLPct,
		observedAssets,
		portfolioChartData,
		absoluteChartData,
		benchmarkChartData,
		portfoliosComparisonData,
		performanceMetrics,
		portfolios,
	};
}
