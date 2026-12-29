"use client";

import {
	AreaChartPoint,
	BarChartPoint,
	SnapshotAnalyticsInput,
	mergePortfolioAreaPoints,
	mergePortfolioBarPoints,
	prepareCashBalanceAnalytics,
	prepareChartAnalytics,
	prepareSnapshotAreaAnalytics,
} from "@/lib/chart-helpers";
import { DashboardAsset, Transaction } from "@/lib/types";
import { useEffect, useMemo, useState } from "react";

import { AlphaChart } from "./alpha/AlphaChart";
import { CATEGORY_LABELS } from "@/lib/constants";
import { FilterBadge } from "./shared/FilterBadge";
import { MonthlyDepositsChart } from "./alpha/MonthlyDepositChart";

export interface PortfolioChartGroup {
	id: string;
	transactions: Transaction[];
	assets: DashboardAsset[];
}

interface Props {
	transactions: Transaction[];
	assets: DashboardAsset[];
	snapshots?: SnapshotAnalyticsInput[];
	portfolioGroups?: PortfolioChartGroup[];
}

export type AlphaPoint = AreaChartPoint;

export function InteractiveChartSection({
	transactions = [],
	assets = [],
	snapshots = [],
	portfolioGroups,
}: Props) {
	const availableCategories = useMemo(() => {
		if (!assets || assets.length === 0) return [];
		return Array.from(
			new Set(
				assets
					.map((a) => a.category)
					.filter((category) => Boolean(category) && category !== "CASH"),
			),
		);
	}, [assets]);

	const availableCategoriesKey = availableCategories.join("|");

	const hasCashTransactions = useMemo(
		() =>
			Array.isArray(transactions) &&
			transactions.some((t) => t.category === "CASH"),
		[transactions],
	);

	// Detect a standalone cash-only portfolio (no non-CASH investment assets, but has CASH history)
	const isCashOnlyView =
		availableCategories.length === 0 && hasCashTransactions;

	const [selectedCats, setSelectedCats] =
		useState<string[]>(availableCategories);

	useEffect(() => {
		setSelectedCats(availableCategories);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [availableCategoriesKey]);

	const allCategoriesSelected =
		availableCategories.length > 0 &&
		selectedCats.length === availableCategories.length;

	const { areaPoints, barPoints } = useMemo(() => {
		if (
			!Array.isArray(transactions) ||
			transactions.length === 0 ||
			(!isCashOnlyView && selectedCats.length === 0)
		) {
			return { areaPoints: [], barPoints: [] };
		}

		const snapshotArea =
			allCategoriesSelected &&
			!isCashOnlyView &&
			Array.isArray(snapshots) &&
			snapshots.length > 0
				? prepareSnapshotAreaAnalytics(snapshots)
				: [];

		if (Array.isArray(portfolioGroups) && portfolioGroups.length > 1) {
			const areaGroups: AreaChartPoint[][] = [];
			const barGroups: BarChartPoint[][] = [];

			for (const group of portfolioGroups) {
				const groupTx = isCashOnlyView
					? group.transactions.filter((t) => t.category === "CASH")
					: allCategoriesSelected
						? group.transactions.filter(
								(t) =>
									selectedCats.includes(t.category) || t.category === "CASH",
							)
						: group.transactions.filter((t) =>
								selectedCats.includes(t.category),
							);

				if (groupTx.length === 0) continue;

				const groupAssets = group.assets.filter((a) =>
					selectedCats.includes(a.category),
				);
				const groupInvested = groupAssets.reduce(
					(sum, a) => sum + Number(a.investedCapital),
					0,
				);
				const groupValue = groupAssets.reduce(
					(sum, a) => sum + Number(a.currentValue),
					0,
				);
				const groupRoiFactor =
					groupInvested > 0 ? groupValue / groupInvested : 1;

				const groupResult = prepareChartAnalytics(groupTx, groupRoiFactor);
				if (groupResult.areaPoints.length > 0) {
					areaGroups.push(groupResult.areaPoints);
				}
				if (groupResult.barPoints.length > 0) {
					barGroups.push(groupResult.barPoints);
				}
			}

			const mergedBars = mergePortfolioBarPoints(barGroups);
			return {
				areaPoints: isCashOnlyView
					? prepareCashBalanceAnalytics(mergedBars)
					: snapshotArea.length > 0
						? snapshotArea
						: mergePortfolioAreaPoints(areaGroups),
				barPoints: mergedBars,
			};
		}

		const filteredTx = isCashOnlyView
			? transactions.filter((t) => t.category === "CASH")
			: allCategoriesSelected
				? transactions.filter(
						(t) => selectedCats.includes(t.category) || t.category === "CASH",
					)
				: transactions.filter((t) => selectedCats.includes(t.category));

		if (filteredTx.length === 0) return { areaPoints: [], barPoints: [] };

		const selectedAssets = assets.filter((a) =>
			selectedCats.includes(a.category),
		);

		const totalInvoiced = selectedAssets.reduce(
			(sum, a) => sum + Number(a.investedCapital),
			0,
		);
		const totalValue = selectedAssets.reduce(
			(sum, a) => sum + Number(a.currentValue),
			0,
		);

		const currentRoiFactor = totalInvoiced > 0 ? totalValue / totalInvoiced : 1;
		const txAnalytics = prepareChartAnalytics(filteredTx, currentRoiFactor);

		return {
			areaPoints: isCashOnlyView
				? prepareCashBalanceAnalytics(txAnalytics.barPoints)
				: snapshotArea.length > 0
					? snapshotArea
					: txAnalytics.areaPoints,
			barPoints: txAnalytics.barPoints,
		};
	}, [
		transactions,
		selectedCats,
		assets,
		allCategoriesSelected,
		isCashOnlyView,
		snapshots,
		portfolioGroups,
	]);

	const validChartTransactions =
		transactions?.filter(
			(t) => availableCategories.includes(t.category) || t.category === "CASH",
		) || [];

	if (validChartTransactions.length === 0) {
		return (
			<div className="w-full bg-t-bg-panel border border-t-border p-10 rounded-2xl flex flex-col items-center justify-center text-center space-y-2">
				<p className="text-sm font-semibold text-t-text-primary">
					Brak historii transakcji dla tego widoku
				</p>
				<p className="text-xs text-t-text-tertiary max-w-md leading-relaxed">
					Nie masz jeszcze transakcji rynkowych dla aktywów przypisanych do tego
					wykresu.
				</p>
			</div>
		);
	}

	const toggleCategory = (category: string) => {
		setSelectedCats((prev) => {
			if (prev.includes(category)) {
				// Prevent unchecking the last remaining category so charts never go silently blank
				if (prev.length === 1) return prev;
				return prev.filter((c) => c !== category);
			}
			return [...prev, category];
		});
	};

	return (
		<div className="space-y-4">
			{/* Selektor Kategorii (pokazywany tylko gdy są co najmniej 2 klasy aktywów) */}
			{availableCategories.length > 1 && (
				<div className="flex flex-wrap items-center gap-2">
					{availableCategories.map((cat) => {
						const isActive = selectedCats.includes(cat);
						const label =
							CATEGORY_LABELS[cat as keyof typeof CATEGORY_LABELS] || cat;

						return (
							<FilterBadge
								key={cat}
								id={cat}
								label={label}
								isSelected={isActive}
								onToggle={toggleCategory}
							/>
						);
					})}
				</div>
			)}

			{/* KONTENERY WYKRESÓW (bez zagnieżdżonej ramki — karty mają własny ChartCardLayout) */}
			<div className="grid grid-cols-1 xl:grid-cols-3 gap-4 md:gap-6">
				<div className="xl:col-span-2 h-[420px] sm:h-[440px] w-full flex flex-col min-w-0">
					<AlphaChart data={areaPoints} isCashOnly={isCashOnlyView} />
				</div>

				<div className="h-[420px] sm:h-[440px] w-full flex flex-col min-w-0">
					<MonthlyDepositsChart data={barPoints} />
				</div>
			</div>
		</div>
	);
}
