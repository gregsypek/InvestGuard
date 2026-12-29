"use client";

import { Calendar, Filter } from "lucide-react";
import { startOfDay, startOfYear, subMonths } from "date-fns";
import { useMemo, useState } from "react";

import { AbsoluteDailyPnLChart } from "../dashboard/AbsoluteDailyPnLChart";
import { FilterBadge } from "../shared/FilterBadge";
import { cn } from "@/lib/utils";

const ALPHA_TIME_RANGES = ["1M", "3M", "6M", "YTD", "MAX"];

interface MinimalAsset {
	category: string;
	currentValue: number;
	investedCapital: number;
	quantity?: number;
}

interface MinimalTransaction {
	category?: string;
	type: string;
	executedValue: number;
	executedAt: string | Date;
}

interface MinimalSnapshot {
	date: string;
	globalTotalValue: number;
	globalChangePLN: number;
}

interface AlphaPnLClientProps {
	snapshotsData: MinimalSnapshot[];
	transactions: MinimalTransaction[];
	assets: MinimalAsset[];
}

type TimeRangeMode = "1M" | "3M" | "6M" | "YTD" | "MAX";
type FilterMode = "ALL" | "STOCKS" | "CRYPTO";

export function AlphaPnLClient({
	snapshotsData,
	transactions,
	assets,
}: AlphaPnLClientProps) {
	const [filterMode, setFilterMode] = useState<FilterMode>("ALL");
	const [timeRange, setTimeRange] = useState<TimeRangeMode>("1M");

	const isCrypto = (a: { category?: string }) => a.category === "CRYPTO";
	const isBooster = (a: { category?: string }) => a.category === "BOOSTER";
	const isActiveAsset = (a: MinimalAsset) =>
		a.quantity === undefined || a.quantity > 0;

	const activeAssets = useMemo(() => assets.filter(isActiveAsset), [assets]);

	const hasCrypto = activeAssets.some(isCrypto);
	const hasStocks = activeAssets.some(isBooster);
	const showPills = hasCrypto && hasStocks;
	const effectiveFilterMode: FilterMode = showPills ? filterMode : "ALL";

	const oldestSnapshotDate = useMemo(() => {
		if (!snapshotsData || snapshotsData.length === 0) return new Date();
		return new Date(snapshotsData[0].date);
	}, [snapshotsData]);

	const availableRanges = useMemo(() => {
		const today = startOfDay(new Date());
		const date1M = subMonths(today, 1);

		const date3M = subMonths(today, 3);

		return {
			"1M": true,
			"3M": oldestSnapshotDate < date1M,
			"6M": oldestSnapshotDate < date3M,
			YTD:
				oldestSnapshotDate.getFullYear() < today.getFullYear() ||
				oldestSnapshotDate < date1M,
			MAX: true,
		};
	}, [oldestSnapshotDate]);

	const handleTimeRangeChange = (range: string) => {
		const typedRange = range as TimeRangeMode;
		if (timeRange === typedRange || !availableRanges[typedRange]) return;
		setTimeRange(typedRange);
	};

	const handleFilterModeChange = (mode: string) => {
		const typedMode = mode as FilterMode;
		if (filterMode === typedMode) return;
		setFilterMode(typedMode);
	};

	const chartData = useMemo(() => {
		const filteredAssets = activeAssets.filter((a) =>
			effectiveFilterMode === "ALL"
				? true
				: effectiveFilterMode === "CRYPTO"
					? isCrypto(a)
					: isBooster(a),
		);
		const filteredTxs = transactions.filter((t) =>
			effectiveFilterMode === "ALL"
				? true
				: effectiveFilterMode === "CRYPTO"
					? isCrypto(t)
					: isBooster(t),
		);

		if (filteredAssets.length === 0 || snapshotsData.length === 0) return [];

		const currentLiveValue = filteredAssets.reduce(
			(sum, a) => sum + Number(a.currentValue),
			0,
		);
		const totalInvested = filteredAssets.reduce(
			(sum, a) => sum + Number(a.investedCapital),
			0,
		);
		const targetTotalPnL = currentLiveValue - totalInvested;

		const cashFlowsByDate: Record<string, number> = {};
		filteredTxs.forEach((tx) => {
			const dateStr = new Date(tx.executedAt).toISOString().split("T")[0];
			if (!cashFlowsByDate[dateStr]) cashFlowsByDate[dateStr] = 0;
			if (tx.type === "BUY" || tx.type === "DEPOSIT")
				cashFlowsByDate[dateStr] += Math.abs(tx.executedValue);
			if (tx.type === "SELL")
				cashFlowsByDate[dateStr] -= Math.abs(tx.executedValue);
		});

		const firstSnapDateStr = snapshotsData[0].date.split("T")[0];
		let initialCapitalBeforeSnapshots = 0;
		Object.keys(cashFlowsByDate).forEach((dateStr) => {
			if (dateStr < firstSnapDateStr) {
				initialCapitalBeforeSnapshots += cashFlowsByDate[dateStr];
			}
		});

		let sumEstimatedPnL = 0;
		let runningInvestedForEstimation = initialCapitalBeforeSnapshots;
		let activeDaysCount = 0;

		const lastGlobalTotal =
			snapshotsData[snapshotsData.length - 1]?.globalTotalValue || 0;
		const alphaRatio =
			lastGlobalTotal > 0 ? currentLiveValue / lastGlobalTotal : 0;

		const preliminaryTimeline = snapshotsData.map((snap) => {
			const dateStr = snap.date.split("T")[0];
			const cf = cashFlowsByDate[dateStr] || 0;

			runningInvestedForEstimation += cf;

			const isTransactionDay = Math.abs(cf) > 10;

			const estimatedPnL =
				runningInvestedForEstimation > 0 && !isTransactionDay
					? snap.globalChangePLN * alphaRatio
					: 0;

			if (runningInvestedForEstimation > 0) {
				sumEstimatedPnL += estimatedPnL;
				activeDaysCount++;
			}

			return {
				date: dateStr,
				cf,
				estimatedPnL,
				isActive: runningInvestedForEstimation > 0,
			};
		});

		const pnlDifference = targetTotalPnL - sumEstimatedPnL;
		const dailyCorrection =
			activeDaysCount > 0 ? pnlDifference / activeDaysCount : 0;

		const timeline: Array<{
			date: string;
			totalPortfolioValue: number;
			netCashFlow: number;
			exactChangePLN: number;
		}> = [];
		let runningValue = initialCapitalBeforeSnapshots;

		preliminaryTimeline.forEach((day) => {
			const finalDailyPnL = day.isActive
				? day.estimatedPnL + dailyCorrection
				: 0;
			runningValue += day.cf + finalDailyPnL;

			timeline.push({
				date: day.date,
				totalPortfolioValue: runningValue,
				netCashFlow: day.cf,
				exactChangePLN: finalDailyPnL,
			});
		});

		if (timeline.length > 0) {
			timeline[timeline.length - 1].totalPortfolioValue = currentLiveValue;
		}

		const today = startOfDay(new Date());
		let cutoff = new Date(0);
		if (timeRange === "1M") cutoff = subMonths(today, 1);
		else if (timeRange === "3M") cutoff = subMonths(today, 3);
		else if (timeRange === "6M") cutoff = subMonths(today, 6);
		else if (timeRange === "YTD") cutoff = startOfYear(today);

		return timeline.filter((t) => new Date(t.date) >= cutoff);
	}, [
		effectiveFilterMode,
		timeRange,
		activeAssets,
		transactions,
		snapshotsData,
	]);

	return (
		<div className="flex flex-col gap-3">
			{showPills && (
				<div className="flex items-center flex-wrap gap-2">
					<span className="hidden sm:flex text-[10px] font-bold text-t-text-tertiary uppercase tracking-wider mr-1 items-center gap-1.5">
						<Filter className="w-3.5 h-3.5" /> Aktywa:
					</span>
					<FilterBadge
						id="ALL"
						label="Całość"
						isSelected={effectiveFilterMode === "ALL"}
						onToggle={handleFilterModeChange}
					/>
					<FilterBadge
						id="STOCKS"
						label="Akcje"
						isSelected={effectiveFilterMode === "STOCKS"}
						onToggle={handleFilterModeChange}
					/>
					<FilterBadge
						id="CRYPTO"
						label="Krypto"
						isSelected={effectiveFilterMode === "CRYPTO"}
						onToggle={handleFilterModeChange}
					/>
				</div>
			)}

			<div className="relative w-full h-[430px] sm:h-[460px]">
				<AbsoluteDailyPnLChart
					data={chartData}
					activeRange={timeRange}
					onRangeChange={handleTimeRangeChange}
					timeRanges={ALPHA_TIME_RANGES}
					isRangeDisabled={(range) => !availableRanges[range as TimeRangeMode]}
				/>
			</div>
		</div>
	);
}
