"use client";

import { PortfolioWithAssets, Transaction } from "@/lib/types";

import AccordionInfo from "../shared/AccordionInfo";
import { Loader2 } from "lucide-react";
import { PortfolioChart } from "../dashboard/PortfolioChart";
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

	const { portfolioChartData, earliestDate, latestDate, hasRealData } =
		useMemo(() => {
			// Filter portfolios and snapshots by currently selected IDs from context
			const activePortfolios = selectedIds.includes("ALL")
				? portfolios
				: portfolios.filter((p) => selectedIds.includes(p.id));

			const activeRealSnapshots = selectedIds.includes("ALL")
				? realSnapshots
				: realSnapshots.filter((snap) =>
						selectedIds.includes(snap.portfolioId),
					);

			let allPoints: Array<{ date: string; value: number; invested: number }> =
				[];
			const usingRealData = activeRealSnapshots.length > 0;

			if (usingRealData) {
				// Aggregate snapshot values across all selected portfolios per calendar day
				const groupedByDate = activeRealSnapshots.reduce<
					Record<
						string,
						{ date: string; totalValue: number; investedValue: number }
					>
				>((acc, snap) => {
					const dateStr = String(snap.date).slice(0, 10);
					if (!acc[dateStr]) {
						acc[dateStr] = { date: dateStr, totalValue: 0, investedValue: 0 };
					}
					acc[dateStr].totalValue += Number(snap.totalValue);
					acc[dateStr].investedValue += Number(snap.investedValue);
					return acc;
				}, {});

				const sortedAggregated = Object.values(groupedByDate).sort((a, b) =>
					a.date.localeCompare(b.date),
				);

				allPoints = sortedAggregated.map((snap) => {
					const totalVal = Number(snap.totalValue.toFixed(2));
					const investedVal = Number(snap.investedValue.toFixed(2));
					const percentageValue =
						investedVal > 0
							? ((totalVal - investedVal) / investedVal) * 100
							: 0;
					return {
						date: snap.date,
						value:
							chartMode === "PERCENTAGE"
								? Number(percentageValue.toFixed(2))
								: totalVal,
						invested: investedVal,
					};
				});
			} else {
				// Fallback to simulated analytics built from transactions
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

				allPoints = areaPoints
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
			}

			if (allPoints.length === 0) {
				return {
					portfolioChartData: [],
					earliestDate: null,
					latestDate: null,
					hasRealData: usingRealData,
				};
			}

			const firstDate = allPoints[0].date;
			const lastDate = allPoints[allPoints.length - 1].date;
			const cutoff = getRangeCutoffDate(activeRange, lastDate);
			const filtered = cutoff
				? allPoints.filter((p) => p.date >= cutoff)
				: allPoints;

			return {
				portfolioChartData:
					filtered.length > 0 ? filtered : allPoints.slice(-1),
				earliestDate: firstDate,
				latestDate: lastDate,
				hasRealData: usingRealData,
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
		<div className="flex flex-col gap-4 animate-in fade-in zoom-in-95 duration-300 w-full">
			<div className="relative h-[600px] w-full flex flex-col bg-t-bg-panel border border-t-border rounded-2xl md:p-4 shadow-sm gap-4">
				{isPending && (
					<div className="absolute inset-0 z-40 bg-slate-950/40 backdrop-blur-[2px] rounded-2xl flex items-center justify-center">
						<Loader2 className="w-8 h-8 text-blue-500 animate-spin" />
					</div>
				)}
				<PortfolioChart
					data={portfolioChartData}
					transactions={transactions}
					mode={chartMode}
					setMode={setChartMode}
					dataMode={hasRealData ? "REAL" : "SIMULATED"}
					activeRange={activeRange}
					onRangeChange={handleRangeChange}
					isRangeDisabled={isRangeDisabled}
					showBrush={true}
					titleInside="Analiza Wartości Kapitału"
					subtitleInside="Historia wyceny portfela i wkładu własnego"
					portfolios={portfolios}
					onPortfolioToggle={togglePortfolio}
					activeIds={selectedIds}
				/>
			</div>

			<AccordionInfo
				des={
					"Wykres prezentuje historyczną wartość kapitału dla wybranych	portfeli. <strong>W trybie wyceny (PLN/EUR/USD)</strong> widoczne	są dwie główne linie: zsumowana, całkowita wartość aktywów (gruba, falista) oraz wkład własny (przerywana), a odstęp między nimi to	wygenerowany wynik. Zdarzenia inwestycyjne (np. wpłaty i wypłaty)	nanoszone są punktowo, by pomóc Ci powiązać nagłe skoki portfela z							Twoją faktyczną aktywnością na koncie."
				}
			/>
		</div>
	);
}
