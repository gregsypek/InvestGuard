"use client";

import { CategoryStatus, PortfolioWithAssets, Transaction } from "@/lib/types";
import { useEffect, useState } from "react";

import DashboardAnalytics from "./DashboardAnalytics";
import { SimulatedSnapshot } from "./useDashboardData";
import { SnapshotAnalyticsInput } from "@/lib/chart-helpers";

interface Props {
	portfolio: PortfolioWithAssets;
	portfolioStatus: CategoryStatus[];
	allPortfoliosWithCash: { id: string; name: string }[];
	transactions: Transaction[];
	userName?: string | null;
	isDemo?: boolean;
	snapshots?: SimulatedSnapshot[];
	realSnapshots?: SimulatedSnapshot[];
	fullSnapshots?: SnapshotAnalyticsInput[];
	oldestRealSnapshotDate?: Date;
}

export default function DashboardClientView({
	portfolio,
	portfolioStatus,
	allPortfoliosWithCash,
	transactions,
	isDemo,
	snapshots = [],
	realSnapshots = [],
	fullSnapshots = [],
	oldestRealSnapshotDate,
}: Props) {
	const [hasMounted, setHasMounted] = useState(false);

	useEffect(() => {
		const t = setTimeout(() => setHasMounted(true), 0);
		return () => clearTimeout(t);
	}, []);

	if (!hasMounted) return null;

	return (
		<div className="space-y-10">
			{/* 3. REBALANCING & CHARTS (Analytics section) */}
			<DashboardAnalytics
				portfolio={portfolio}
				portfolioStatus={portfolioStatus}
				allPortfoliosWithCash={allPortfoliosWithCash}
				isDemo={isDemo}
				transactions={transactions}
				snapshots={snapshots}
				realSnapshots={realSnapshots}
				fullSnapshots={fullSnapshots}
				oldestRealSnapshotDate={oldestRealSnapshotDate}
			/>
		</div>
	);
}
