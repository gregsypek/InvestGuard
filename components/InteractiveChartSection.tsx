"use client";

import { AreaChartPoint, prepareChartAnalytics } from "@/lib/chart-helpers";
import { DashboardAsset, Transaction } from "@/lib/types";
import { useEffect, useMemo, useState } from "react";

import { AlphaChart } from "./alpha/AlphaChart";
import { CATEGORY_LABELS } from "@/lib/constants";
import { FilterBadge } from "./shared/FilterBadge";
import { MonthlyDepositsChart } from "./alpha/MonthlyDepositChart";

interface Props {
	transactions: Transaction[];
	assets: DashboardAsset[];
}

export type AlphaPoint = AreaChartPoint;

export function InteractiveChartSection({
	transactions = [],
	assets = [],
}: Props) {
	const availableCategories = useMemo(() => {
		if (!assets || assets.length === 0) return [];
		return Array.from(new Set(assets.map((a) => a.category)));
	}, [assets]);

	const [selectedCats, setSelectedCats] =
		useState<string[]>(availableCategories);

	useEffect(() => {
		setSelectedCats(availableCategories);
	}, [availableCategories]);

	const allCategoriesSelected =
		availableCategories.length > 0 &&
		selectedCats.length === availableCategories.length;

	const { areaPoints, barPoints } = useMemo(() => {
		if (
			!Array.isArray(transactions) ||
			transactions.length === 0 ||
			selectedCats.length === 0
		) {
			return { areaPoints: [], barPoints: [] };
		}

		// When viewing the whole portfolio, include CASH deposits/withdrawals in the flow pool
		const filteredTx = allCategoriesSelected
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

		return prepareChartAnalytics(filteredTx, currentRoiFactor);
	}, [transactions, selectedCats, assets, allCategoriesSelected]);

	const validChartTransactions =
		transactions?.filter(
			(t) => availableCategories.includes(t.category) || t.category === "CASH",
		) || [];

	if (validChartTransactions.length === 0) {
		return (
			<div className="w-full bg-t-bg-panel border-t-border p-12 rounded-2xl flex flex-col items-center justify-center text-center space-y-3 my-4">
				<p className="text-sm font-semibold text-slate-300">
					Brak historii transakcji dla tego widoku
				</p>
				<p className="text-xs text-slate-500 max-w-md leading-relaxed">
					Nie masz jeszcze transakcji rynkowych dla aktywów przypisanych do tego
					wykresu.
				</p>
			</div>
		);
	}

	const toggleCategory = (category: string) => {
		setSelectedCats((prev) =>
			prev.includes(category)
				? prev.filter((c) => c !== category)
				: [...prev, category],
		);
	};

	return (
		<div className="space-y-6">
			{/* Selektor Kategorii */}
			<div className="flex flex-wrap items-center gap-x-2 gap-y-2 py-1.5 px-1.5 dark:bg-transparent rounded-2xl w-fit">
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

			{/* KONTENERY WYKRESÓW */}
			<div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
				{/* Wykres Wzrostu (Wartość / Stopa zwrotu %) */}
				<div className="xl:col-span-2 bg-t-bg-panel border border-t-border rounded-2xl h-[370px] min-h-[370px] relative w-full flex flex-col p-3">
					<AlphaChart data={areaPoints} />
				</div>

				{/* Wykres Słupkowy (Wpłaty / Wypłaty) */}
				<div className="bg-t-bg-panel p-3 border border-t-border h-[370px] min-h-[370px] rounded-2xl relative w-full flex flex-col">
					<MonthlyDepositsChart data={barPoints} />
				</div>
			</div>
		</div>
	);
}
