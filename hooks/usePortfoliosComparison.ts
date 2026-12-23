import { PortfolioWithAssets } from "@/lib/types";
import { SimulatedSnapshot } from "@/components/ui/useDashboardData";
import { useChartContext } from "@/components/providers/ChartProvider";
import { useMemo } from "react";

interface PortfolioPointState {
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

// Compute inclusive UTC cutoff date (YYYY-MM-DD) relative to the latest snapshot date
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

export function usePortfoliosComparison(
	portfolios: PortfolioWithAssets[],
	snapshots: SimulatedSnapshot[] = [],
	realSnapshots: SimulatedSnapshot[] = [],
) {
	// Keep raw PLN values here; PortfoliosComparisonChart converts currency on display
	const { chartMode, dataMode, activeRange, fromDate, toDate } =
		useChartContext();

	const portfoliosComparisonData = useMemo(() => {
		const activeData =
			dataMode === "SIMULATED" || realSnapshots.length === 0
				? snapshots
				: realSnapshots;

		if (!activeData || activeData.length === 0) return [];

		// Deduplicate by (portfolioId, YYYY-MM-DD), preferring live valuations without reusing stale EOD TWR
		const dedupMap = new Map<string, SimulatedSnapshot>();
		for (const snap of activeData) {
			const dateStr = getDateStr(snap.date);
			const key = `${snap.portfolioId}|${dateStr}`;
			const isLiveSnap = snap.id === "LIVE" || Boolean(snap.isLive);
			const existing = dedupMap.get(key);

			if (!existing) {
				dedupMap.set(key, snap);
				continue;
			}

			const existingIsLive = existing.id === "LIVE" || Boolean(existing.isLive);
			if (isLiveSnap && !existingIsLive) {
				dedupMap.set(key, {
					...existing,
					totalValue: snap.totalValue,
					externalCashFlow: existing.externalCashFlow ?? snap.externalCashFlow,
					twrIndex: snap.twrIndex,
					isLive: true,
				});
			} else if (!isLiveSnap && existingIsLive) {
				dedupMap.set(key, {
					...snap,
					totalValue: existing.totalValue,
					externalCashFlow: snap.externalCashFlow ?? existing.externalCashFlow,
					twrIndex: existing.twrIndex,
					isLive: true,
				});
			} else if (
				new Date(snap.date).getTime() >= new Date(existing.date).getTime()
			) {
				dedupMap.set(key, snap);
			}
		}

		const snapsByDate = new Map<string, SimulatedSnapshot[]>();
		for (const snap of dedupMap.values()) {
			const d = getDateStr(snap.date);
			const list = snapsByDate.get(d);
			if (list) list.push(snap);
			else snapsByDate.set(d, [snap]);
		}

		const allDates = Array.from(snapsByDate.keys()).sort();
		if (allDates.length === 0) return [];

		const targetPortfolioIds =
			portfolios.length > 0
				? portfolios.map((p) => p.id)
				: Array.from(new Set(activeData.map((s) => s.portfolioId)));

		const lastDate = allDates[allDates.length - 1];
		const isCustom = activeRange === "CUSTOM";
		const cutoffStr = isCustom
			? fromDate && !Number.isNaN(fromDate.getTime())
				? getDateStr(fromDate)
				: null
			: getRangeCutoffDate(activeRange, lastDate);
		const toStr =
			isCustom && toDate && !Number.isNaN(toDate.getTime())
				? getDateStr(toDate)
				: null;

		const runningState = new Map<string, PortfolioPointState>();
		const baseTwrByPortfolio = new Map<string, number>();
		const rows: Array<{
			date: string;
			[portfolioId: string]: string | number;
		}> = [];

		for (const dateStr of allDates) {
			const daySnaps = snapsByDate.get(dateStr) ?? [];

			for (const snap of daySnaps) {
				const prev = runningState.get(snap.portfolioId);
				const totalValue = Number(snap.totalValue);
				const investedValue = Number(snap.investedValue);

				let twrIndex: number;
				if (
					typeof snap.twrIndex === "number" &&
					Number.isFinite(snap.twrIndex) &&
					snap.twrIndex > 0
				) {
					twrIndex = snap.twrIndex;
				} else {
					const cashFlow =
						snap.externalCashFlow != null
							? snap.externalCashFlow
							: prev
								? investedValue - prev.investedValue
								: investedValue;
					const prevVal = prev?.totalValue ?? 0;
					const prevTwr = prev?.twrIndex ?? 1.0;
					const capitalAtRisk = prevVal + cashFlow;
					const dailyR =
						capitalAtRisk > 0.01
							? (totalValue - capitalAtRisk) / capitalAtRisk
							: 0;
					twrIndex = prevTwr * (1 + dailyR);
				}

				runningState.set(snap.portfolioId, {
					totalValue,
					investedValue,
					twrIndex,
				});
			}

			// Capture baseline TWR strictly before the visible window starts
			if (cutoffStr && dateStr < cutoffStr) {
				for (const pId of targetPortfolioIds) {
					const st = runningState.get(pId);
					if (st) baseTwrByPortfolio.set(pId, st.twrIndex);
				}
				continue;
			}

			if (toStr && dateStr > toStr) break;

			const row: { date: string; [portfolioId: string]: string | number } = {
				date: dateStr,
			};

			for (const pId of targetPortfolioIds) {
				const st = runningState.get(pId);
				if (!st) continue;

				if (chartMode === "PERCENTAGE") {
					const baseTwr = baseTwrByPortfolio.get(pId) ?? 1.0;
					const windowReturnPct =
						baseTwr > 0 ? (st.twrIndex / baseTwr - 1) * 100 : 0;
					row[pId] = Number(windowReturnPct.toFixed(2));
				} else {
					// Cumulative PnL in PLN (preserves original "Wyścig Portfeli" metric)
					row[pId] = Number((st.totalValue - st.investedValue).toFixed(2));
				}
			}

			rows.push(row);
		}

		return rows;
	}, [
		portfolios,
		snapshots,
		realSnapshots,
		chartMode,
		dataMode,
		activeRange,
		fromDate,
		toDate,
	]);

	return { portfoliosComparisonData };
}
