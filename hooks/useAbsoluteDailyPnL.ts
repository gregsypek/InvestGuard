import { SimulatedSnapshot } from "@/components/ui/useDashboardData";
import { useChartContext } from "@/components/providers/ChartProvider";
import { useMemo } from "react";

export function useAbsoluteDailyPnL(
	snapshots: SimulatedSnapshot[] = [],
	realSnapshots: SimulatedSnapshot[] = [],
) {
	const { dataMode, activeRange, fromDate, toDate } = useChartContext();

	const absoluteChartData = useMemo(() => {
		const activeData =
			dataMode === "SIMULATED" || realSnapshots.length === 0
				? snapshots
				: realSnapshots;

		if (!activeData || activeData.length === 0) return [];

		const toDayStr = (d: string | Date): string => {
			if (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
			return new Date(d).toISOString().slice(0, 10);
		};

		// Group by exact calendar day (YYYY-MM-DD) without shifting UTC midnight backward
		const byDay = new Map<
			string,
			{
				date: string;
				totalValue: number;
				investedValue: number;
				externalCashFlow?: number;
				dailyChange: number;
				hasLive: boolean;
			}
		>();

		const sorted = [...activeData].sort((a, b) =>
			toDayStr(a.date).localeCompare(toDayStr(b.date)),
		);

		for (const snap of sorted) {
			const dayStr = toDayStr(snap.date);
			const isLiveSnap = snap.id === "LIVE" || Boolean(snap.isLive);
			const existing = byDay.get(dayStr);

			if (!existing) {
				byDay.set(dayStr, {
					date: dayStr,
					totalValue: snap.totalValue,
					investedValue: snap.investedValue,
					externalCashFlow: snap.externalCashFlow,
					dailyChange: snap.dailyChange ?? 0,
					hasLive: isLiveSnap,
				});
			} else if (isLiveSnap) {
				// Update today's bar with intraday totalValue while keeping today's true externalCashFlow
				byDay.set(dayStr, {
					...existing,
					totalValue: snap.totalValue,
					externalCashFlow: existing.externalCashFlow ?? snap.externalCashFlow,
					hasLive: true,
				});
			} else if (existing.hasLive) {
				// If LIVE arrived before the DB row, keep live totalValue and adopt DB cash flow/investedValue
				byDay.set(dayStr, {
					...existing,
					investedValue: snap.investedValue,
					externalCashFlow: snap.externalCashFlow ?? existing.externalCashFlow,
					dailyChange: snap.dailyChange ?? existing.dailyChange,
				});
			}
		}

		const orderedDays = Array.from(byDay.values()).sort((a, b) =>
			a.date.localeCompare(b.date),
		);

		const fullSeries: Array<{
			date: string;
			exactChangePLN: number;
			totalPortfolioValue: number;
			netCashFlow: number;
			isLive: boolean;
		}> = [];

		let prevTotalValue = 0;
		let prevInvestedValue = 0;

		orderedDays.forEach((entry, idx) => {
			const netCashFlow =
				entry.externalCashFlow !== undefined
					? entry.externalCashFlow
					: idx === 0
						? entry.investedValue
						: entry.investedValue - prevInvestedValue;

			const exactChangePLN =
				idx === 0
					? entry.totalValue - netCashFlow
					: entry.totalValue - prevTotalValue - netCashFlow;

			prevTotalValue = entry.totalValue;
			prevInvestedValue = entry.investedValue;

			// Keep values in raw PLN to match useDashboardData contract (AbsoluteDailyPnLChart converts on display)
			fullSeries.push({
				date: entry.date,
				exactChangePLN: Number(exactChangePLN.toFixed(2)),
				totalPortfolioValue: Number(entry.totalValue.toFixed(2)),
				netCashFlow: Number(netCashFlow.toFixed(2)),
				isLive: entry.hasLive,
			});
		});

		// Apply activeRange / custom date filter strictly in UTC
		const now = new Date();
		now.setUTCHours(0, 0, 0, 0);
		let cutoff = new Date(0);

		switch (activeRange) {
			case "1W":
				cutoff = new Date(now.setUTCDate(now.getUTCDate() - 7));
				break;
			case "1M":
				cutoff = new Date(now.setUTCMonth(now.getUTCMonth() - 1));
				break;
			case "3M":
				cutoff = new Date(now.setUTCMonth(now.getUTCMonth() - 3));
				break;
			case "6M":
				cutoff = new Date(now.setUTCMonth(now.getUTCMonth() - 6));
				break;
			case "YTD":
				cutoff = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
				break;
			case "1Y":
				cutoff = new Date(now.setUTCFullYear(now.getUTCFullYear() - 1));
				break;
			case "3Y":
				cutoff = new Date(now.setUTCFullYear(now.getUTCFullYear() - 3));
				break;
			case "5Y":
				cutoff = new Date(now.setUTCFullYear(now.getUTCFullYear() - 5));
				break;
			case "CUSTOM":
				cutoff = fromDate ? new Date(fromDate) : new Date(0);
				break;
			case "MAX":
			default:
				cutoff = new Date(0);
				break;
		}

		const cutoffStr = cutoff.toISOString().slice(0, 10);
		const toStr =
			activeRange === "CUSTOM" && toDate
				? new Date(toDate).toISOString().slice(0, 10)
				: null;

		return fullSeries.filter((point) => {
			if (point.date < cutoffStr) return false;
			if (toStr && point.date > toStr) return false;
			return true;
		});
	}, [snapshots, realSnapshots, dataMode, activeRange, fromDate, toDate]);

	return { absoluteChartData };
}
