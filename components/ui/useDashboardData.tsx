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

interface UseDashboardDataProps {
	portfolios: PortfolioWithAssets[];
	snapshots: SimulatedSnapshot[];
	realSnapshots?: SimulatedSnapshot[];
	userIndices?: string[];
	indexQuotes?: Record<string, number>;
	indexQuotesHistory?: Record<string, Record<string, number>>;
}

export function useDashboardData({
	portfolios,
	snapshots,
	realSnapshots = [],
	userIndices = [],
	indexQuotesHistory = {},
}: UseDashboardDataProps) {
	const router = useRouter();
	const pathname = usePathname();
	const searchParams = useSearchParams();

	const [isPending, startTransition] = useTransition();
	const [dataMode, setDataMode] = useState<"REAL" | "SIMULATED">("REAL");
	const [chartMode, setChartMode] = useState<"VALUE" | "PERCENTAGE">("VALUE");
	const [selectedIds, setSelectedIds] = useState(["ALL"]);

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
				? prev.filter((p) => p !== id)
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
		router.push(`${pathname}?${params.toString()}`, { scroll: false });
	};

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

	const getDateStr = (d: string | Date) => {
		const dateObj = typeof d === "string" ? new Date(d) : d;
		return `${dateObj.getUTCFullYear()}-${String(dateObj.getUTCMonth() + 1).padStart(2, "0")}-${String(dateObj.getUTCDate()).padStart(2, "0")}`;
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

	// STEP 1: Filter snapshots by active time window
	const timeFilteredSnapshots = useMemo(() => {
		if (activeSourceSnapshots.length === 0) return [];
		const cutoffTime = rangeCutoffDate.getTime();

		let filtered = activeSourceSnapshots.filter(
			(s) => new Date(s.date).getTime() >= cutoffTime,
		);
		if (activeRange === "CUSTOM" && toDate) {
			const toEnd = new Date(toDate);
			toEnd.setUTCHours(23, 59, 59, 999);
			const toTime = toEnd.getTime();
			filtered = filtered.filter((s) => new Date(s.date).getTime() <= toTime);
		}
		return filtered;
	}, [activeSourceSnapshots, rangeCutoffDate, activeRange, toDate]);

	// STEP 2: Deduplicate same-day DB/LIVE rows and downsample long ranges in UTC
	const compressedSnapshots = useMemo(() => {
		if (timeFilteredSnapshots.length === 0) return [];

		// Merge duplicate (portfolioId, YYYY-MM-DD) entries so cash flow/dailyChange are never double-counted
		const dedupMap = new Map<string, SimulatedSnapshot>();
		timeFilteredSnapshots.forEach((snap) => {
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
			}
		});

		const dedupedSnapshots = Array.from(dedupMap.values());
		const dates = dedupedSnapshots.map((s) => new Date(s.date).getTime());
		const minDate = Math.min(...dates);
		const maxDate = Math.max(...dates);
		const daysDiff = differenceInDays(new Date(maxDate), new Date(minDate));

		// Keep full 3M windows (90-92 days) at daily resolution
		if (daysDiff <= 95) return dedupedSnapshots;

		const getUtcPeriodEnd = (d: Date, mode: "WEEK" | "MONTH"): string => {
			const u = new Date(
				Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
			);
			if (mode === "WEEK") {
				const dow = u.getUTCDay(); // 0=Sun .. 6=Sat
				const diffToSunday = dow === 0 ? 0 : 7 - dow;
				u.setUTCDate(u.getUTCDate() + diffToSunday);
			} else {
				u.setUTCMonth(u.getUTCMonth() + 1, 0);
			}
			return u.toISOString().slice(0, 10);
		};

		// Clamp period end dates to today so the current week/month never gets a future date
		const todayIso = new Date().toISOString().slice(0, 10);
		const periodMode: "WEEK" | "MONTH" = daysDiff <= 730 ? "WEEK" : "MONTH";
		const groupedByPeriod: Record<string, SimulatedSnapshot[]> = {};

		dedupedSnapshots.forEach((snap) => {
			const rawKey = getUtcPeriodEnd(new Date(snap.date), periodMode);
			const periodKey = rawKey > todayIso ? todayIso : rawKey;

			if (!groupedByPeriod[periodKey]) groupedByPeriod[periodKey] = [];
			groupedByPeriod[periodKey].push(snap);
		});

		const downsampledSnapshots: SimulatedSnapshot[] = [];
		Object.entries(groupedByPeriod).forEach(([periodKey, periodSnaps]) => {
			const portfolioSnaps: Record<string, SimulatedSnapshot> = {};

			periodSnaps.sort(
				(a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
			);

			periodSnaps.forEach((snap) => {
				const prevSnap = portfolioSnaps[snap.portfolioId];
				portfolioSnaps[snap.portfolioId] = {
					...snap,
					date: periodKey,
				};

				if (prevSnap) {
					portfolioSnaps[snap.portfolioId].dailyChange += prevSnap.dailyChange;
					portfolioSnaps[snap.portfolioId].externalCashFlow =
						(prevSnap.externalCashFlow ?? 0) + (snap.externalCashFlow ?? 0);
				}
			});
			downsampledSnapshots.push(...Object.values(portfolioSnaps));
		});

		return downsampledSnapshots;
	}, [timeFilteredSnapshots]);
	// STEP 3: Build series for Daily PnL, Capital Value (PLN & TWR %), and Market Benchmark
	const { portfolioChartData, absoluteChartData, benchmarkChartData } =
		useMemo(() => {
			if (
				compressedSnapshots.length === 0 &&
				Object.keys(indexQuotesHistory).length === 0
			) {
				return {
					portfolioChartData: [],
					absoluteChartData: [],
					benchmarkChartData: [],
				};
			}

			const activePortfolioIds = selectedIds.includes("ALL")
				? Array.from(new Set(activeSourceSnapshots.map((s) => s.portfolioId)))
				: selectedIds;

			const sortedSnapshots = [...compressedSnapshots].sort(
				(a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
			);

			// Find baseline state immediately before rangeCutoffDate so first day in window doesn't fake a deposit
			const cutoffStr = getDateStr(rangeCutoffDate);
			const preWindowState: Record<
				string,
				{ value: number; invested: number; twrIndex: number }
			> = {};

			activePortfolioIds.forEach((pId) => {
				const priorSnaps = activeSourceSnapshots
					.filter(
						(s) => s.portfolioId === pId && getDateStr(s.date) < cutoffStr,
					)
					.sort(
						(a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
					);

				if (priorSnaps.length > 0) {
					preWindowState[pId] = {
						value: priorSnaps[0].totalValue,
						invested: priorSnaps[0].investedValue,
						twrIndex: priorSnaps[0].twrIndex ?? 1.0,
					};
				}
			});

			const portfolioDates = Array.from(
				new Set(sortedSnapshots.map((s) => getDateStr(s.date))),
			).sort();

			const lastKnownState: Record<
				string,
				{ value: number; invested: number; twrIndex: number }
			> = { ...preWindowState };

			const baseData: Array<{
				date: string;
				value: number;
				invested: number;
				change: number;
				isPositive: boolean;
				twrIndex: number;
			}> = [];
			const finalAbsoluteData: any[] = [];

			// Track aggregated TWR index across selected portfolios
			const initialAggVal = Object.values(preWindowState).reduce(
				(s, x) => s + x.value,
				0,
			);
			let prevAggVal = initialAggVal;
			let aggTwrIndex = 1.0;

			portfolioDates.forEach((dateStr) => {
				const snapsToday = sortedSnapshots.filter(
					(s) =>
						getDateStr(s.date) === dateStr &&
						activePortfolioIds.includes(s.portfolioId),
				);

				let dayTotalValue = 0;
				let dayInvestedValue = 0;
				let dayNetCashFlow = 0;
				let dayExactChangePLN = 0;
				let isLiveSnapshot = false;

				snapsToday.forEach((snap) => {
					if (snap.isLive) isLiveSnapshot = true;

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

					lastKnownState[snap.portfolioId] = {
						value: snap.totalValue,
						invested: snap.investedValue,
						twrIndex: snap.twrIndex ?? 1.0,
					};
				});

				activePortfolioIds.forEach((pId) => {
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

				baseData.push({
					date: dateStr,
					value: Number(dayTotalValue.toFixed(2)),
					invested: Number(dayInvestedValue.toFixed(2)),
					change: Number(dayExactChangePLN.toFixed(2)),
					isPositive: dayExactChangePLN >= 0,
					twrIndex: aggTwrIndex,
				});

				finalAbsoluteData.push({
					date: dateStr,
					exactChangePLN: Number(dayExactChangePLN.toFixed(2)),
					totalPortfolioValue: Number(dayTotalValue.toFixed(2)),
					netCashFlow: Number(dayNetCashFlow.toFixed(2)),
					isLive: isLiveSnapshot || dateStr === getDateStr(new Date()),
				});
			});

			// Sync today's bar with live intraday valuations only when market assets are present
			const todayStr = getDateStr(new Date());
			const dayOfWeek = new Date(`${todayStr}T00:00:00Z`).getUTCDay();
			const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

			if (!isWeekend && portfolios.length > 0 && finalAbsoluteData.length > 0) {
				// if (portfolios.length > 0 && finalAbsoluteData.length > 0) {
				let liveTotalVal = 0;
				let hasMarketAssets = false;

				activePortfolioIds.forEach((pId) => {
					const p = portfolios.find((port) => port.id === pId);
					if (p) {
						p.assets.forEach((a) => {
							liveTotalVal += a.currentValue || 0;
							if (
								a.category !== "BONDS" &&
								a.category !== "CASH" &&
								(a.quantity || 0) > 0
							) {
								hasMarketAssets = true;
							}
						});
					}
				});

				const lastIdx = finalAbsoluteData.length - 1;
				if (
					hasMarketAssets &&
					finalAbsoluteData[lastIdx].date === todayStr &&
					liveTotalVal > 0
				) {
					const prevVal =
						lastIdx > 0
							? finalAbsoluteData[lastIdx - 1].totalPortfolioValue
							: initialAggVal;
					const prevTwr = lastIdx > 0 ? baseData[lastIdx - 1].twrIndex : 1.0;
					const todayCashFlow = finalAbsoluteData[lastIdx].netCashFlow;
					const liveChange = liveTotalVal - prevVal - todayCashFlow;
					const liveCapitalAtRisk = prevVal + todayCashFlow;
					const liveDailyR =
						liveCapitalAtRisk > 0.01
							? (liveTotalVal - liveCapitalAtRisk) / liveCapitalAtRisk
							: 0;

					finalAbsoluteData[lastIdx] = {
						...finalAbsoluteData[lastIdx],
						totalPortfolioValue: Number(liveTotalVal.toFixed(2)),
						exactChangePLN: Number(liveChange.toFixed(2)),
						isLive: true,
					};
					baseData[lastIdx] = {
						...baseData[lastIdx],
						value: Number(liveTotalVal.toFixed(2)),
						change: Number(liveChange.toFixed(2)),
						isPositive: liveChange >= 0,
						twrIndex: prevTwr * (1 + liveDailyR),
					};
				}
			}

			// Capital Value chart: PLN (Value vs Net Invested) or % (Window TWR %)
			const finalChartData: ChartDataPoint[] =
				chartMode === "PERCENTAGE"
					? baseData.map((point) => ({
							date: point.date,
							value: Number(((point.twrIndex - 1) * 100).toFixed(2)),
							invested: 0,
						}))
					: baseData.map((point) => ({
							date: point.date,
							value: point.value,
							invested: point.invested,
						}));

			// ============================================================================
			// BENCHMARK CHART (Full window TWR for portfolios vs Market Indices)
			// ============================================================================
			const benchmarkDatesSet = new Set<string>();
			userIndices.forEach((idx) => {
				if (indexQuotesHistory[idx]) {
					Object.keys(indexQuotesHistory[idx]).forEach((d) => {
						const dTime = new Date(d).getTime();
						const toTime = toDate
							? new Date(toDate).getTime()
							: new Date().getTime();
						if (dTime >= rangeCutoffDate.getTime() && dTime <= toTime) {
							benchmarkDatesSet.add(d);
						}
					});
				}
			});

			let benchmarkDates = Array.from(benchmarkDatesSet).sort();
			if (benchmarkDates.length === 0) benchmarkDates = portfolioDates;

			const allCombinedDates = Array.from(
				new Set([...benchmarkDates, ...portfolioDates]),
			).sort();

			const snapsByDate: Record<string, SimulatedSnapshot[]> = {};
			sortedSnapshots.forEach((s) => {
				const d = getDateStr(s.date);
				if (!snapsByDate[d]) snapsByDate[d] = [];
				snapsByDate[d].push(s);
			});

			const runningPortState: Record<
				string,
				{ value: number; invested: number; twrIndex: number }
			> = { ...preWindowState };

			const portfolioDailyMap: Record<
				string,
				{
					value: number;
					invested: number;
					aggTwrIndex: number;
					pIdStates: Record<
						string,
						{ value: number; invested: number; twrIndex: number }
					>;
				}
			> = {};

			let runningAggPrevVal = Object.values(preWindowState).reduce(
				(s, x) => s + x.value,
				0,
			);
			let runningAggTwr = 1.0;
			let portfolioStarted = Object.keys(preWindowState).length > 0;

			allCombinedDates.forEach((dateStr) => {
				const snapsToday = snapsByDate[dateStr] || [];
				if (snapsToday.length > 0) {
					portfolioStarted = true;
					let dayCashFlow = 0;

					snapsToday.forEach((snap) => {
						if (activePortfolioIds.includes(snap.portfolioId)) {
							const prev = runningPortState[snap.portfolioId];
							const cf =
								snap.externalCashFlow !== undefined
									? snap.externalCashFlow
									: prev
										? snap.investedValue - prev.invested
										: snap.investedValue;
							dayCashFlow += cf;

							runningPortState[snap.portfolioId] = {
								value: snap.totalValue,
								invested: snap.investedValue,
								twrIndex: snap.twrIndex ?? 1.0,
							};
						}
					});

					let totalVal = 0;
					let totalInv = 0;
					activePortfolioIds.forEach((pId) => {
						if (runningPortState[pId]) {
							totalVal += runningPortState[pId].value;
							totalInv += runningPortState[pId].invested;
						}
					});

					const capAtRisk = runningAggPrevVal + dayCashFlow;
					const dailyR =
						capAtRisk > 0.01 ? (totalVal - capAtRisk) / capAtRisk : 0;
					runningAggTwr = runningAggTwr * (1 + dailyR);
					runningAggPrevVal = totalVal;

					portfolioDailyMap[dateStr] = {
						value: totalVal,
						invested: totalInv,
						aggTwrIndex: runningAggTwr,
						pIdStates: { ...runningPortState },
					};
				} else if (portfolioStarted) {
					let totalVal = 0;
					let totalInv = 0;
					activePortfolioIds.forEach((pId) => {
						if (runningPortState[pId]) {
							totalVal += runningPortState[pId].value;
							totalInv += runningPortState[pId].invested;
						}
					});

					portfolioDailyMap[dateStr] = {
						value: totalVal,
						invested: totalInv,
						aggTwrIndex: runningAggTwr,
						pIdStates: { ...runningPortState },
					};
				}
			});

			const firstBenchmarkDate = benchmarkDates[0];
			const baseIndexValues: Record<string, number> = {};
			const lastKnownIndexValues: Record<string, number> = {};

			userIndices.forEach((idx) => {
				let firstVal = indexQuotesHistory[idx]?.[firstBenchmarkDate];
				if (firstVal === undefined) {
					const availableDates = Object.keys(
						indexQuotesHistory[idx] || {},
					).sort();
					const nextDate = availableDates.find((d) => d >= firstBenchmarkDate);
					firstVal = nextDate ? indexQuotesHistory[idx][nextDate] : 0;
				}
				baseIndexValues[idx] = firstVal || 0;
				lastKnownIndexValues[idx] = firstVal || 0;
			});

			const firstPortfolioDayWithData = baseData[0];
			const anchorValueForIndices = firstPortfolioDayWithData
				? firstPortfolioDayWithData.invested > 0
					? firstPortfolioDayWithData.invested
					: firstPortfolioDayWithData.value
				: 0;

			// Baseline TWR index per individual portfolio prior to window start
			const basePortfolioTwr: Record<string, number> = {};
			activePortfolioIds.forEach((pId) => {
				basePortfolioTwr[pId] = preWindowState[pId]?.twrIndex ?? 1.0;
			});

			const finalBenchmarkData: any[] = [];
			benchmarkDates.forEach((dateStr) => {
				const dataPoint: any = { date: dateStr };
				const portState = portfolioDailyMap[dateStr];

				if (portState) {
					if (chartMode === "PERCENTAGE") {
						dataPoint["TOTAL_CAPITAL"] = Number(
							((portState.aggTwrIndex - 1) * 100).toFixed(2),
						);

						activePortfolioIds.forEach((pId) => {
							const st = portState.pIdStates[pId];
							if (st) {
								const baseIdx = basePortfolioTwr[pId] || 1.0;
								const twrPct = (st.twrIndex / baseIdx - 1) * 100;
								dataPoint[pId] = Number(twrPct.toFixed(2));
							}
						});
					} else {
						dataPoint["TOTAL_CAPITAL"] = Number(portState.value.toFixed(2));
						activePortfolioIds.forEach((pId) => {
							const st = portState.pIdStates[pId];
							if (st) dataPoint[pId] = Number(st.value.toFixed(2));
						});
					}
				}

				userIndices.forEach((idx) => {
					const rawVal = indexQuotesHistory[idx]?.[dateStr];
					if (rawVal !== undefined && rawVal > 0) {
						lastKnownIndexValues[idx] = rawVal;
					}
					const todayValue = lastKnownIndexValues[idx];
					const baseValue = baseIndexValues[idx];

					if (todayValue > 0 && baseValue > 0) {
						if (chartMode === "PERCENTAGE") {
							const idxPct = ((todayValue - baseValue) / baseValue) * 100;
							dataPoint[idx] = Number(idxPct.toFixed(2));
						} else {
							const multiplier = todayValue / baseValue;
							dataPoint[idx] = Number(
								(anchorValueForIndices * multiplier).toFixed(2),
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
			compressedSnapshots,
			activeSourceSnapshots,
			selectedIds,
			chartMode,
			rangeCutoffDate,
			toDate,
			userIndices,
			indexQuotesHistory,
			portfolios,
		]);

	// STEP 4: Strategies Comparison Chart (Window TWR % or Portfolio Value)
	const portfoliosComparisonData = useMemo(() => {
		if (compressedSnapshots.length === 0) return [];

		const cutoffStr = getDateStr(rangeCutoffDate);
		const basePortfolioTwr: Record<string, number> = {};
		portfolios.forEach((p) => {
			const priorSnaps = activeSourceSnapshots
				.filter((s) => s.portfolioId === p.id && getDateStr(s.date) < cutoffStr)
				.sort(
					(a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
				);
			basePortfolioTwr[p.id] = priorSnaps[0]?.twrIndex ?? 1.0;
		});

		const sorted = [...compressedSnapshots].sort(
			(a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
		);
		const allDates = Array.from(
			new Set(sorted.map((s) => getDateStr(s.date))),
		).sort();

		const snapsByDate: Record<string, SimulatedSnapshot[]> = {};
		sorted.forEach((s) => {
			const d = getDateStr(s.date);
			if (!snapsByDate[d]) snapsByDate[d] = [];
			snapsByDate[d].push(s);
		});

		const latestPortfolioPoint: Record<
			string,
			{ totalValue: number; twrIndex: number }
		> = {};

		return allDates.map((dateStr) => {
			const daySnaps = snapsByDate[dateStr] || [];
			daySnaps.forEach((snap) => {
				latestPortfolioPoint[snap.portfolioId] = {
					totalValue: snap.totalValue,
					twrIndex: snap.twrIndex ?? 1.0,
				};
			});

			// Explicitly include required `date` property to satisfy PortfolioDataPoint[]
			const row: { date: string; [portfolioId: string]: string | number } = {
				date: dateStr,
			};
			portfolios.forEach((p) => {
				const state = latestPortfolioPoint[p.id];
				if (!state) return;

				if (chartMode === "PERCENTAGE") {
					const baseIdx = basePortfolioTwr[p.id] || 1.0;
					const twrPct = (state.twrIndex / baseIdx - 1) * 100;
					row[p.id] = Number(twrPct.toFixed(2));
				} else {
					row[p.id] = Number(state.totalValue.toFixed(2));
				}
			});

			return row;
		});
	}, [
		compressedSnapshots,
		activeSourceSnapshots,
		portfolios,
		chartMode,
		rangeCutoffDate,
	]);

	// STEP 5: Additional myfund-style metrics (TWR total, 30d, 12m, CAGR, MWR/XIRR)
	const performanceMetrics = useMemo(() => {
		const activePortfolioIds = selectedIds.includes("ALL")
			? portfolios.map((p) => p.id)
			: selectedIds;

		const relevantSnaps = activeSourceSnapshots
			.filter((s) => activePortfolioIds.includes(s.portfolioId))
			.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

		if (relevantSnaps.length === 0) {
			return {
				twrTotal: 0,
				return30d: null as number | null,
				return12m: null as number | null,
				cagr: null as number | null,
				mwrXirr: null as number | null,
			};
		}

		// Aggregate daily series across selected portfolios
		const byDate = new Map<
			string,
			{ totalValue: number; externalCashFlow: number }
		>();
		relevantSnaps.forEach((s) => {
			const d = getDateStr(s.date);
			const curr = byDate.get(d) ?? { totalValue: 0, externalCashFlow: 0 };
			curr.totalValue += s.totalValue;
			curr.externalCashFlow += s.externalCashFlow ?? 0;
			byDate.set(d, curr);
		});

		const dates = Array.from(byDate.keys()).sort();
		let prevVal = 0;
		let aggTwr = 1.0;
		const dailySeries: Array<{
			date: string;
			totalValue: number;
			externalCashFlow: number;
			twrIndex: number;
		}> = [];

		dates.forEach((d) => {
			const item = byDate.get(d)!;
			// Use starting capital prior to end-of-day cash flow (matches AbsoluteDailyPnLChart TWR)
			const dailyProfit = item.totalValue - prevVal - item.externalCashFlow;
			const baseCapital = prevVal > 0.01 ? prevVal : item.externalCashFlow;
			const r = baseCapital > 0.01 ? dailyProfit / baseCapital : 0;

			aggTwr *= 1 + r;
			prevVal = item.totalValue;
			dailySeries.push({
				date: d,
				totalValue: item.totalValue,
				externalCashFlow: item.externalCashFlow,
				twrIndex: aggTwr,
			});
		});

		const last = dailySeries[dailySeries.length - 1];
		const first = dailySeries[0];
		const twrTotal = Number(((last.twrIndex - 1) * 100).toFixed(2));

		const trailingTwr = (days: number): number | null => {
			const target = new Date(`${last.date}T00:00:00Z`);
			target.setUTCDate(target.getUTCDate() - days);
			const targetStr = target.toISOString().slice(0, 10);
			if (first.date > targetStr) return null;
			const ref = [...dailySeries].reverse().find((p) => p.date <= targetStr);
			if (!ref || ref.twrIndex <= 0) return null;
			return Number(((last.twrIndex / ref.twrIndex - 1) * 100).toFixed(2));
		};

		let cagr: number | null = null;
		const daysElapsed = differenceInDays(
			new Date(last.date),
			new Date(first.date),
		);
		// Require at least 90 days of history before annualizing returns
		if (daysElapsed >= 90 && last.twrIndex > 0) {
			cagr = Number(
				((Math.pow(last.twrIndex, 365 / daysElapsed) - 1) * 100).toFixed(2),
			);
		}

		// MWR / XIRR via Newton-Raphson (only annualized once history >= 90 days)
		const flows: Array<{ date: string; amount: number }> = [];
		dailySeries.forEach((p) => {
			if (Math.abs(p.externalCashFlow) > 0.01) {
				flows.push({ date: p.date, amount: -p.externalCashFlow });
			}
		});
		let mwrXirr: number | null = null;
		if (daysElapsed >= 90 && flows.length > 0 && last.totalValue > 0.01) {
			flows.push({ date: last.date, amount: last.totalValue });
			const t0 = new Date(flows[0].date).getTime();
			const msPerYear = 365 * 24 * 60 * 60 * 1000;
			let rate = 0.1;

			for (let i = 0; i < 100; i++) {
				let npv = 0;
				let dNpv = 0;
				for (const cf of flows) {
					const yrs = (new Date(cf.date).getTime() - t0) / msPerYear;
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
	}, [activeSourceSnapshots, portfolios, selectedIds]);

	return {
		isPending,
		dataMode,
		setDataMode,
		chartMode,
		setChartMode,
		selectedIds,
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
