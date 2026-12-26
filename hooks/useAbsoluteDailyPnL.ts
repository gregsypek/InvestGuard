import { SimulatedSnapshot } from "@/components/ui/useDashboardData";
import { format } from "date-fns";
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
				timestamp: number;
				totalValue: number;
				investedValue: number;
				externalCashFlow?: number;
				dailyChange: number;
				hasLive: boolean;
			}
		>();

		// Sort by calendar day and then by exact timestamp ascending
		const sorted = [...activeData].sort((a, b) => {
			const dayDiff = toDayStr(a.date).localeCompare(toDayStr(b.date));
			if (dayDiff !== 0) return dayDiff;
			return new Date(a.date).getTime() - new Date(b.date).getTime();
		});

		for (const snap of sorted) {
			const dayStr = toDayStr(snap.date);
			const rawTs = new Date(snap.date).getTime();
			const snapTs = Number.isFinite(rawTs) ? rawTs : 0;
			const isLiveSnap = snap.id === "LIVE" || Boolean(snap.isLive);
			const existing = byDay.get(dayStr);

			if (!existing) {
				byDay.set(dayStr, {
					date: dayStr,
					timestamp: snapTs,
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
					timestamp: Math.max(existing.timestamp, snapTs),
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
			} else if (snapTs >= existing.timestamp) {
				// Keep the latest non-live snapshot when multiple DB rows share the same calendar day
				byDay.set(dayStr, {
					date: dayStr,
					timestamp: snapTs,
					totalValue: snap.totalValue,
					investedValue: snap.investedValue,
					externalCashFlow: snap.externalCashFlow ?? existing.externalCashFlow,
					dailyChange: snap.dailyChange ?? existing.dailyChange,
					hasLive: false,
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

			// Guard day 0 so an existing portfolio snapshot does not spike as a 1-day gain
			const exactChangePLN =
				idx === 0
					? entry.externalCashFlow !== undefined && entry.externalCashFlow > 0
						? entry.totalValue - entry.externalCashFlow
						: 0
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

		// Anchor range cutoff to the latest available snapshot date in UTC
		const anchorDateStr =
			fullSeries.length > 0
				? fullSeries[fullSeries.length - 1].date
				: new Date().toISOString().slice(0, 10);
		const [year, month, day] = anchorDateStr.split("-").map(Number);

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

		let cutoff = new Date(0);
		switch (activeRange) {
			case "1W":
				cutoff = new Date(Date.UTC(year, month - 1, day - 7));
				break;
			case "1M":
				cutoff = shiftMonthsUtc(1);
				break;
			case "3M":
				cutoff = shiftMonthsUtc(3);
				break;
			case "6M":
				cutoff = shiftMonthsUtc(6);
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
			case "CUSTOM":
			case "MAX":
			default:
				cutoff = new Date(0);
				break;
		}

		// Use local calendar day keys for CUSTOM range dates picked via the date picker
		const toLocalDayKey = (d: Date): string => format(d, "yyyy-MM-dd");

		const cutoffStr =
			activeRange === "CUSTOM"
				? fromDate
					? toLocalDayKey(fromDate)
					: "1970-01-01"
				: cutoff.toISOString().slice(0, 10);

		const toStr =
			activeRange === "CUSTOM" && toDate ? toLocalDayKey(toDate) : null;

		return fullSeries.filter((point) => {
			if (point.date < cutoffStr) return false;
			if (toStr && point.date > toStr) return false;
			return true;
		});
	}, [snapshots, realSnapshots, dataMode, activeRange, fromDate, toDate]);

	return { absoluteChartData };
}
