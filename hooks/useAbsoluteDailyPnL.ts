import { SimulatedSnapshot } from "@/components/ui/useDashboardData";
import { startOfYear } from "date-fns";
import { useChartContext } from "@/components/providers/ChartProvider";
import { useMemo } from "react";

export function useAbsoluteDailyPnL(
	snapshots: SimulatedSnapshot[] = [],
	realSnapshots: SimulatedSnapshot[] = [],
) {
	const { dataMode, activeRange, fromDate, toDate, convertPLN } =
		useChartContext();

	const absoluteChartData = useMemo(() => {
		const activeData =
			dataMode === "SIMULATED" || realSnapshots.length === 0
				? snapshots
				: realSnapshots;

		if (!activeData || activeData.length === 0) return [];

		// 1. Sort chronologically and deduplicate same-day LIVE vs DB snapshot
		const sortedSnapshots = [...activeData].sort(
			(a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
		);

		const normalizedByDate = new Map<
			string,
			SimulatedSnapshot & { isLivePoint: boolean }
		>();

		sortedSnapshots.forEach((snap) => {
			const adjustedDate = new Date(snap.date);
			if (snap.id !== "LIVE" && adjustedDate.getUTCHours() < 5) {
				adjustedDate.setUTCDate(adjustedDate.getUTCDate() - 1);
			}
			const dateStr = adjustedDate.toISOString().slice(0, 10);
			const existing = normalizedByDate.get(dateStr);

			if (!existing) {
				normalizedByDate.set(dateStr, {
					...snap,
					date: dateStr,
					isLivePoint: snap.id === "LIVE" || Boolean(snap.isLive),
				});
			} else if (snap.id === "LIVE") {
				// Merge live intraday valuation into today's entry without duplicating the date bar
				normalizedByDate.set(dateStr, {
					...existing,
					totalValue: snap.totalValue,
					investedValue: snap.investedValue,
					isLivePoint: true,
				});
			}
		});

		const dailyEntries = Array.from(normalizedByDate.values()).sort((a, b) =>
			String(a.date).localeCompare(String(b.date)),
		);

		// 2. Compute exact daily market PnL & cash flows across full history before slicing
		const fullSeries: Array<{
			date: string;
			exactChangePLN: number;
			totalPortfolioValue: number;
			netCashFlow: number;
			isLive: boolean;
		}> = [];

		let lastInvested = 0;
		let lastValue = 0;

		dailyEntries.forEach((snap, index) => {
			const dateStr = String(snap.date);
			let dayNetCashFlow = 0;
			let dayExactChangePLN = 0;

			if (index === 0) {
				dayNetCashFlow =
					snap.externalCashFlow !== undefined
						? snap.externalCashFlow
						: snap.investedValue || 0;
				dayExactChangePLN = snap.dailyChange || 0;
			} else {
				dayNetCashFlow =
					snap.externalCashFlow !== undefined
						? snap.externalCashFlow
						: snap.investedValue - lastInvested;
				dayExactChangePLN = snap.totalValue - lastValue - dayNetCashFlow;
			}

			lastInvested = snap.investedValue;
			lastValue = snap.totalValue;

			fullSeries.push({
				date: dateStr,
				exactChangePLN: Number(convertPLN(dayExactChangePLN).toFixed(2)),
				totalPortfolioValue: Number(convertPLN(snap.totalValue).toFixed(2)),
				netCashFlow: Number(convertPLN(dayNetCashFlow).toFixed(2)),
				isLive: snap.isLivePoint,
			});
		});

		// 3. Apply activeRange / custom date filter client-side
		const now = new Date();
		now.setUTCHours(0, 0, 0, 0);
		let cutoff = new Date(0);

		switch (activeRange) {
			case "1W":
				cutoff = new Date(now.setDate(now.getDate() - 7));
				break;
			case "1M":
				cutoff = new Date(now.setMonth(now.getMonth() - 1));
				break;
			case "3M":
				cutoff = new Date(now.setMonth(now.getMonth() - 3));
				break;
			case "6M":
				cutoff = new Date(now.setMonth(now.getMonth() - 6));
				break;
			case "YTD":
				cutoff = startOfYear(new Date());
				break;
			case "1Y":
				cutoff = new Date(now.setFullYear(now.getFullYear() - 1));
				break;
			case "3Y":
				cutoff = new Date(now.setFullYear(now.getFullYear() - 3));
				break;
			case "5Y":
				cutoff = new Date(now.setFullYear(now.getFullYear() - 5));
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
	}, [
		snapshots,
		realSnapshots,
		dataMode,
		activeRange,
		fromDate,
		toDate,
		convertPLN,
	]);

	return { absoluteChartData };
}
