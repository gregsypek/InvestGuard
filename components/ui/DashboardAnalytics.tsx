"use client";

import { CategoryStatus, PortfolioWithAssets, Transaction } from "@/lib/types";
import { useCallback, useMemo } from "react";

import { PortfolioAssetsSection } from "../dashboard/PortfolioAssetsSection";
import { PortfolioPerformanceSection } from "../dashboard/PortfolioPerformanceSection";
import { PortfolioStrategySection } from "../dashboard/PortfolioStrategySection";
import { SimulatedSnapshot } from "./useDashboardData";
import { SnapshotAnalyticsInput } from "@/lib/chart-helpers";
import { useAbsoluteDailyPnL } from "@/hooks/useAbsoluteDailyPnL";
import { useChartContext } from "../providers/ChartProvider";
import { useSearchParams } from "next/navigation";

interface Props {
	portfolio: PortfolioWithAssets;
	portfolioStatus: CategoryStatus[];
	transactions: Transaction[];
	allPortfoliosWithCash: { id: string; name: string }[];
	isDemo?: boolean;
	snapshots?: SimulatedSnapshot[];
	realSnapshots?: SimulatedSnapshot[];
	fullSnapshots?: SnapshotAnalyticsInput[];
	oldestRealSnapshotDate?: Date;
}

const DashboardAnalytics = ({
	portfolio,
	portfolioStatus,
	transactions,
	allPortfoliosWithCash,
	isDemo,
	snapshots = [],
	realSnapshots = [],
	fullSnapshots = [],
	oldestRealSnapshotDate,
}: Props) => {
	const searchParams = useSearchParams();
	const highlightedId = searchParams.get("newAssetId");
	const { dataMode } = useChartContext();

	// Match UTC range-disable thresholds used across dashboard charts
	const isRangeDisabled = useCallback(
		(range: string) => {
			if (dataMode === "SIMULATED" || !oldestRealSnapshotDate) return false;
			const oldestMs = new Date(oldestRealSnapshotDate).getTime();
			if (!Number.isFinite(oldestMs)) return false;

			const now = new Date();
			const daysAvailable = Math.floor((now.getTime() - oldestMs) / 86_400_000);

			switch (range) {
				case "3M":
					return daysAvailable < 30;
				case "6M":
					return daysAvailable < 180;
				case "YTD": {
					const utcYearStart = Date.UTC(now.getUTCFullYear(), 0, 1);
					const daysSinceYearStart = Math.floor(
						(now.getTime() - utcYearStart) / 86_400_000,
					);
					return daysAvailable < Math.min(30, daysSinceYearStart);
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
		},
		[dataMode, oldestRealSnapshotDate],
	);

	const liveTotalValue = useMemo(
		() => portfolio.assets.reduce((sum, a) => sum + (a.currentValue || 0), 0),
		[portfolio.assets],
	);

	const liveInvestedValue = useMemo(
		() =>
			portfolio.assets.reduce((sum, a) => sum + (a.investedCapital || 0), 0),
		[portfolio.assets],
	);

	// Append live intraday point to real snapshots
	const combinedRealSnapshots = useMemo(() => {
		const liveSnapshot: SimulatedSnapshot = {
			id: "LIVE",
			portfolioId: portfolio.id,
			date: new Date(),
			totalValue: liveTotalValue,
			investedValue: liveInvestedValue,
			dailyChange: 0,
			isPositive: true,
		};

		if (!realSnapshots || realSnapshots.length === 0) return [liveSnapshot];
		return [...realSnapshots, liveSnapshot];
	}, [realSnapshots, portfolio.id, liveTotalValue, liveInvestedValue]);

	const { absoluteChartData } = useAbsoluteDailyPnL(
		snapshots,
		combinedRealSnapshots,
	);

	if (!portfolio || !portfolio.assets) {
		return (
			<div className="flex flex-col items-center justify-center p-20 border border-t-border-subtle rounded-2xl bg-t-bg-panel/40">
				<div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mb-4" />
				<p className="text-t-text-secondary font-medium tracking-wide text-sm">
					Wczytywanie danych portfela...
				</p>
			</div>
		);
	}

	return (
		<div className="flex flex-col space-y-6">
			{/* 1. Strategy: rebalancing guide & allocation */}
			<PortfolioStrategySection
				portfolioId={portfolio.id}
				data={portfolioStatus}
				isDemo={isDemo}
			/>

			{/* 2. Analysis: daily PnL, capital growth & cashflows */}
			<div id="section-analysis" className="scroll-mt-20">
				<PortfolioPerformanceSection
					absoluteChartData={absoluteChartData}
					transactions={transactions}
					assets={portfolio.assets.filter((a) => a.category !== "CASH")}
					snapshots={
						fullSnapshots && fullSnapshots.length > 0
							? fullSnapshots
							: realSnapshots
					}
					isRangeDisabled={isRangeDisabled}
				/>
			</div>

			{/* 3. Positions: asset cards & full ledger table */}
			<PortfolioAssetsSection
				portfolio={portfolio}
				transactions={transactions}
				allPortfoliosWithCash={allPortfoliosWithCash}
				highlightedId={highlightedId}
				isDemo={isDemo}
			/>
		</div>
	);
};

export default DashboardAnalytics;
