"use client";

import { ChartDataPoint, PortfolioChart } from "../dashboard/PortfolioChart";
import { PortfolioWithAssets, Transaction } from "@/lib/types";

import AccordionInfo from "../shared/AccordionInfo";
import { Loader2 } from "lucide-react";
import { SimulatedSnapshot } from "@/components/ui/useDashboardData";
import { prepareChartAnalytics } from "@/lib/chart-helpers";
import { useChartContext } from "@/components/providers/ChartProvider";
import { useMemo } from "react";

interface HistoryChartSectionProps {
	portfolios: PortfolioWithAssets[];
	transactions: Transaction[];
	simulatedSnapshots: SimulatedSnapshot[];
	realSnapshots: SimulatedSnapshot[];
	oldestRealSnapshotDate?: Date;
}

interface AggregatedPoint {
	date: string;
	totalValue: number;
	investedValue: number;
	twrIndex: number;
}

// Normalize ISO strings, YYYY-MM-DD strings, and Date objects strictly in UTC
function getDateStr(d: string | Date): string {
	if (typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d)) {
		return d.slice(0, 10);
	}
	const dateObj = typeof d === "string" ? new Date(d) : d;
	return `${dateObj.getUTCFullYear()}-${String(dateObj.getUTCMonth() + 1).padStart(2, "0")}-${String(dateObj.getUTCDate()).padStart(2, "0")}`;
}

// Compute inclusive UTC cutoff date (YYYY-MM-DD) relative to the latest data point
function getRangeCutoffDate(
	range: string,
	anchorDateStr: string,
): string | null {
	if (!range || range === "MAX") return null;

	const [year, month, day] = anchorDateStr.split("-").map(Number);
	if (!year || !month || !day) return null;

	// Subtract months in UTC while clamping the day (e.g. Mar 31 -> Feb 28)
	const shiftMonthsUtc = (monthsBack: number): Date => {
		const totalMonths = year * 12 + (month - 1) - monthsBack;
		const targetYear = Math.floor(totalMonths / 12);
		const targetMonth = ((totalMonths % 12) + 12) % 12;
		const daysInTargetMonth = new Date(
			Date.UTC(targetYear, targetMonth + 1, 0),
		).getUTCDate();
		return new Date(
			Date.UTC(targetYear, targetMonth, Math.min(day, daysInTargetMonth)),
		);
	};

	let cutoff: Date;
	switch (range) {
		case "1W":
			cutoff = new Date(Date.UTC(year, month - 1, day - 7));
			break;
		case "1M":
			cutoff = shiftMonthsUtc(1);
			break;
		case "3M":
			cutoff = shiftMonthsUtc(3);
			break;
		case "YTD":
			cutoff = new Date(Date.UTC(year, 0, 1));
			break;
		case "1Y":
			cutoff = shiftMonthsUtc(12);
			break;
		case "3Y":
			cutoff = shiftMonthsUtc(36);
			break;
		case "5Y":
			cutoff = shiftMonthsUtc(60);
			break;
		default:
			return null;
	}

	return cutoff.toISOString().slice(0, 10);
}

// Build daily-compounded TWR series across the selected portfolios using full history
function buildAggregatedTwrSeries(
	snapshots: SimulatedSnapshot[],
): AggregatedPoint[] {
	if (snapshots.length === 0) return [];

	// Deduplicate by (portfolioId, YYYY-MM-DD), preferring live valuations while preserving cash flow
	const dedupMap = new Map<string, SimulatedSnapshot>();
	for (const snap of snapshots) {
		const dayKey = `${snap.portfolioId}|${getDateStr(snap.date)}`;
		const isLiveSnap = snap.id === "LIVE" || Boolean(snap.isLive);
		const existing = dedupMap.get(dayKey);

		if (!existing) {
			dedupMap.set(dayKey, snap);
			continue;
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
	}

	const deduped = Array.from(dedupMap.values());
	const portfolioIds = Array.from(new Set(deduped.map((s) => s.portfolioId)));

	const snapsByDate = new Map<string, SimulatedSnapshot[]>();
	for (const snap of deduped) {
		const d = getDateStr(snap.date);
		const list = snapsByDate.get(d);
		if (list) list.push(snap);
		else snapsByDate.set(d, [snap]);
	}

	const allDates = Array.from(snapsByDate.keys()).sort();
	const lastKnownState: Record<string, { value: number; invested: number }> =
		{};
	let prevAggVal = 0;
	let aggTwrIndex = 1.0;

	return allDates.map((dateStr) => {
		const snapsToday = snapsByDate.get(dateStr) ?? [];
		let dayNetCashFlow = 0;

		for (const snap of snapsToday) {
			const prevState = lastKnownState[snap.portfolioId];
			const cashFlow =
				snap.externalCashFlow != null
					? snap.externalCashFlow
					: prevState
						? snap.investedValue - prevState.invested
						: snap.investedValue;

			dayNetCashFlow += cashFlow;
			lastKnownState[snap.portfolioId] = {
				value: Number(snap.totalValue),
				invested: Number(snap.investedValue),
			};
		}

		let dayTotalValue = 0;
		let dayInvestedValue = 0;
		for (const pId of portfolioIds) {
			const st = lastKnownState[pId];
			if (st) {
				dayTotalValue += st.value;
				dayInvestedValue += st.invested;
			}
		}

		const capitalAtRisk = prevAggVal + dayNetCashFlow;
		const dailyR =
			capitalAtRisk > 0.01
				? (dayTotalValue - capitalAtRisk) / capitalAtRisk
				: 0;
		aggTwrIndex = aggTwrIndex * (1 + dailyR);
		prevAggVal = dayTotalValue;

		return {
			date: dateStr,
			totalValue: Number(dayTotalValue.toFixed(2)),
			investedValue: Number(dayInvestedValue.toFixed(2)),
			twrIndex: aggTwrIndex,
		};
	});
}

export function HistoryChartSection({
	portfolios,
	transactions,
	realSnapshots,
}: HistoryChartSectionProps) {
	const {
		chartMode,
		setChartMode,
		isPending,
		activeRange,
		handleRangeChange,
		selectedIds,
		togglePortfolio,
	} = useChartContext();

	const filteredTransactions = useMemo(() => {
		if (selectedIds.includes("ALL")) return transactions;
		return transactions.filter((tx) => {
			const portfolioId = (tx as { portfolioId?: string }).portfolioId;
			return (
				typeof portfolioId === "string" && selectedIds.includes(portfolioId)
			);
		});
	}, [transactions, selectedIds]);

	const { portfolioChartData, earliestDate, latestDate, hasRealData } =
		useMemo(() => {
			const activePortfolios = selectedIds.includes("ALL")
				? portfolios
				: portfolios.filter((p) => selectedIds.includes(p.id));

			const activeRealSnapshots = selectedIds.includes("ALL")
				? realSnapshots
				: realSnapshots.filter((snap) =>
						selectedIds.includes(snap.portfolioId),
					);

			if (activeRealSnapshots.length > 0) {
				const fullDailySeries = buildAggregatedTwrSeries(activeRealSnapshots);
				if (fullDailySeries.length === 0) {
					return {
						portfolioChartData: [] as ChartDataPoint[],
						earliestDate: null,
						latestDate: null,
						hasRealData: true,
					};
				}

				const firstDate = fullDailySeries[0].date;
				const lastDate = fullDailySeries[fullDailySeries.length - 1].date;
				const cutoff = getRangeCutoffDate(activeRange, lastDate);

				const preWindowEntry = cutoff
					? [...fullDailySeries].reverse().find((p) => p.date < cutoff)
					: undefined;
				const baseWindowTwr =
					preWindowEntry && preWindowEntry.twrIndex > 0
						? preWindowEntry.twrIndex
						: 1.0;

				const filtered = cutoff
					? fullDailySeries.filter((p) => p.date >= cutoff)
					: fullDailySeries;
				const windowSeries =
					filtered.length > 0 ? filtered : fullDailySeries.slice(-1);

				const chartData: ChartDataPoint[] = windowSeries.map((point) => {
					const windowTwr = point.twrIndex / baseWindowTwr;
					return {
						date: point.date,
						value:
							chartMode === "PERCENTAGE"
								? Number(((windowTwr - 1) * 100).toFixed(2))
								: point.totalValue,
						invested: point.investedValue,
						// Supply rebased TWR in both modes so drawdown ignores deposits/withdrawals
						twrIndex: windowTwr,
					};
				});

				return {
					portfolioChartData: chartData,
					earliestDate: firstDate,
					latestDate: lastDate,
					hasRealData: true,
				};
			}

			// Fallback to simulated analytics built from transactions when snapshots are unavailable
			const allAssets = activePortfolios.flatMap((p) => p.assets);
			const totalInvoiced = allAssets.reduce(
				(sum, a) => sum + Number(a.investedCapital),
				0,
			);
			const totalValue = allAssets.reduce(
				(sum, a) => sum + Number(a.currentValue),
				0,
			);
			const currentRoiFactor =
				totalInvoiced > 0 ? totalValue / totalInvoiced : 1;

			const activeTransactions = activePortfolios.flatMap(
				(p) => p.transactionHistories || [],
			) as any;

			const { areaPoints } = prepareChartAnalytics(
				activeTransactions,
				currentRoiFactor,
			);

			const simulatedPoints: ChartDataPoint[] = areaPoints
				.map((point) => {
					let normalizedDate = new Date().toISOString().split("T")[0];
					const [monthStr, yearStr] = point.name.split(".");

					if (monthStr && yearStr) {
						const pointMonth = parseInt(monthStr, 10);
						const pointYear =
							parseInt(yearStr, 10) > 50
								? 1900 + parseInt(yearStr, 10)
								: 2000 + parseInt(yearStr, 10);

						const today = new Date();
						const currentMonth = today.getMonth() + 1;
						const currentYear = today.getFullYear();

						// Clamp the current month to today so points never extend into the future
						if (pointYear === currentYear && pointMonth === currentMonth) {
							normalizedDate = today.toISOString().split("T")[0];
						} else {
							const padMonth = pointMonth.toString().padStart(2, "0");
							normalizedDate = `${pointYear}-${padMonth}-28`;
						}
					}

					const investedVal = point.wkład;
					const totalVal = point.wycena;
					const percentageValue =
						investedVal > 0
							? ((totalVal - investedVal) / investedVal) * 100
							: 0;

					return {
						date: normalizedDate,
						value:
							chartMode === "PERCENTAGE"
								? Number(percentageValue.toFixed(2))
								: totalVal,
						invested: investedVal,
					};
				})
				.sort((a, b) => a.date.localeCompare(b.date));

			if (simulatedPoints.length === 0) {
				return {
					portfolioChartData: [] as ChartDataPoint[],
					earliestDate: null,
					latestDate: null,
					hasRealData: false,
				};
			}

			const firstDate = simulatedPoints[0].date;
			const lastDate = simulatedPoints[simulatedPoints.length - 1].date;
			const cutoff = getRangeCutoffDate(activeRange, lastDate);
			const filtered = cutoff
				? simulatedPoints.filter((p) => p.date >= cutoff)
				: simulatedPoints;

			return {
				portfolioChartData:
					filtered.length > 0 ? filtered : simulatedPoints.slice(-1),
				earliestDate: firstDate,
				latestDate: lastDate,
				hasRealData: false,
			};
		}, [realSnapshots, chartMode, portfolios, selectedIds, activeRange]);

	const isRangeDisabled = useMemo(() => {
		return (range: string) => {
			if (!earliestDate || !latestDate || range === "MAX") return false;
			const cutoff = getRangeCutoffDate(range, latestDate);
			return cutoff ? earliestDate > cutoff : false;
		};
	}, [earliestDate, latestDate]);

	return (
		<div className="flex flex-col gap-4 animate-in fade-in duration-300 w-full">
			{/* Explicit height is required so Recharts ResponsiveContainer height="100%" does not collapse */}
			<div
				aria-busy={isPending}
				className="relative h-[620px] sm:h-[660px] w-full flex flex-col"
			>
				{isPending && (
					<div
						role="status"
						aria-live="polite"
						className="absolute inset-0 z-40 bg-t-bg-panel/60 backdrop-blur-[2px] rounded-2xl flex items-center justify-center select-none"
					>
						<Loader2 className="w-8 h-8 text-(--theme-primary) animate-spin" />
						<span className="sr-only">Aktualizowanie wykresu...</span>
					</div>
				)}
				<PortfolioChart
					data={portfolioChartData}
					transactions={filteredTransactions}
					mode={chartMode}
					setMode={setChartMode}
					dataMode={hasRealData ? "REAL" : "SIMULATED"}
					activeRange={activeRange}
					onRangeChange={handleRangeChange}
					isRangeDisabled={isRangeDisabled}
					showBrush={true}
					titleInside="Analiza wartości kapitału"
					subtitleInside={
						chartMode === "PERCENTAGE"
							? "Wynik procentowy i obsunięcie kapitału w wybranym okresie"
							: "Historia wyceny portfela i wkładu własnego"
					}
					portfolios={portfolios}
					onPortfolioToggle={togglePortfolio}
					activeIds={selectedIds}
				/>
			</div>

			<AccordionInfo>
				<div className="space-y-2">
					<p>
						Wykres prezentuje historyczną wartość kapitału dla wybranych
						portfeli.
					</p>
					<ul className="list-disc space-y-1 pl-4">
						<li>
							<strong>Tryb wyceny (PLN/EUR/USD):</strong> linia ciągła oznacza
							całkowitą wartość aktywów, a przerywana skumulowany wkład własny.
						</li>
						<li>
							<strong>Tryb procentowy (%):</strong> pokazuje stopę zwrotu{" "}
							<strong>TWR</strong> dla wybranego zakresu czasu (odporną na
							wpłaty i wypłaty).
						</li>
						<li>
							<strong>Panel Drawdown:</strong> liczy obsunięcie od
							dotychczasowego szczytu na tej samej krzywej TWR; możesz go ukryć
							przyciskiem nad dolnym wykresem.
						</li>
					</ul>
				</div>
			</AccordionInfo>
		</div>
	);
}
