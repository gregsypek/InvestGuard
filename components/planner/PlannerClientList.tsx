"use client";

import type { InvestmentPlan, Portfolio } from "@prisma/client";
import { useMemo, useState } from "react";

import { CATEGORY_LABELS } from "@/lib/constants";
import { Inbox } from "lucide-react";
import { PlanCard } from "./PlanCard";
import { cn } from "@/lib/utils";

// Extended type so TypeScript properly maps portfolio relation
type PlanWithPortfolio = InvestmentPlan & {
	portfolio?: Portfolio | null;
};

interface TransactionSummary {
	id: string;
	portfolioId: string;
	category: string;
	executedValue: number;
	assetName: string;
	ticker: string | null;
	executedAt: Date;
	originalPrice: number | null;
	originalCurrency: string | null;
	quantity: number;
}

interface PlannerClientListProps {
	plans: PlanWithPortfolio[];
	cashPortfolioIds: string[];
	allPortfoliosWithCash: {
		id: string;
		name: string;
		assets?: {
			id: string;
			name: string;
			ticker: string | null;
			category: string;
		}[];
	}[];
	currentMonthTransactions?: TransactionSummary[];
}

export function PlannerClientList({
	plans,
	cashPortfolioIds,
	allPortfoliosWithCash,
	currentMonthTransactions = [],
}: PlannerClientListProps) {
	const [filterCategory, setFilterCategory] = useState("ALL");
	const [sortBy, setSortBy] = useState("DATE_ASC");

	// Dynamic category options derived from current plans list
	const availableCategories = useMemo(() => {
		const cats = Array.from(
			new Set(plans.map((p) => p.targetCategory).filter(Boolean)),
		) as string[];
		return cats.map((cat) => ({
			id: cat,
			label: CATEGORY_LABELS[cat as keyof typeof CATEGORY_LABELS] || cat,
		}));
	}, [plans]);

	// Fall back to "ALL" if switching portfolio removes the selected category
	const effectiveCategory =
		filterCategory === "ALL" ||
		availableCategories.some((cat) => cat.id === filterCategory)
			? filterCategory
			: "ALL";

	// Clone array before filtering/sorting to avoid mutating the plans prop
	const filteredAndSorted = useMemo(() => {
		const filtered =
			effectiveCategory === "ALL"
				? [...plans]
				: plans.filter((p) => p.targetCategory === effectiveCategory);

		return filtered.sort((a, b) => {
			if (sortBy === "DATE_ASC")
				return a.plannedDate.localeCompare(b.plannedDate);
			if (sortBy === "DATE_DESC")
				return b.plannedDate.localeCompare(a.plannedDate);
			if (sortBy === "VALUE_DESC") return Number(b.value) - Number(a.value);
			if (sortBy === "VALUE_ASC") return Number(a.value) - Number(b.value);
			return 0;
		});
	}, [plans, effectiveCategory, sortBy]);

	// Current local year and month for lock verification
	const now = new Date();
	const currentYear = now.getFullYear();
	const currentMonth = now.getMonth() + 1;

	// Avoid orphan empty grid columns when fewer than 3 plans are visible
	const gridColsClass =
		filteredAndSorted.length === 1
			? "grid-cols-1"
			: filteredAndSorted.length === 2
				? "grid-cols-1 xl:grid-cols-2"
				: "grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3";

	return (
		<div className="flex flex-col gap-6">
			{/* Flat inline filter bar */}
			{plans.length > 0 && (
				<div className="flex flex-row justify-end items-center gap-2 sm:gap-3 w-full">
					{availableCategories.length > 0 && (
						<div className="flex flex-1 sm:flex-none sm:w-56 items-center gap-2 bg-black/5 dark:bg-white/5 border border-t-border-subtle rounded-lg px-2.5 py-2 focus-within:border-t-border transition-colors overflow-hidden min-w-0">
							<span className="hidden sm:block text-[10px] font-bold text-slate-500 uppercase tracking-widest shrink-0">
								Kategoria:
							</span>
							<select
								aria-label="Filtruj oczekujące plany według kategorii"
								value={effectiveCategory}
								onChange={(e) => setFilterCategory(e.target.value)}
								className="w-full bg-transparent text-t-text-primary text-[10px] font-bold uppercase tracking-widest outline-none cursor-pointer truncate min-w-0"
							>
								<option value="ALL" className="bg-t-bg-panel">
									Wszystkie
								</option>
								{availableCategories.map((cat) => (
									<option key={cat.id} value={cat.id} className="bg-t-bg-panel">
										{cat.label}
									</option>
								))}
							</select>
						</div>
					)}

					<div className="flex flex-1 sm:flex-none sm:w-56 items-center gap-2 bg-black/5 dark:bg-white/5 border border-t-border-subtle rounded-lg px-2.5 py-2 focus-within:border-t-border transition-colors overflow-hidden min-w-0">
						<span className="hidden sm:block text-[10px] font-bold text-slate-500 uppercase tracking-widest shrink-0">
							Sortuj:
						</span>
						<select
							aria-label="Sortuj oczekujące plany"
							value={sortBy}
							onChange={(e) => setSortBy(e.target.value)}
							className="w-full bg-transparent text-t-text-primary text-[10px] font-bold uppercase tracking-widest outline-none cursor-pointer truncate min-w-0"
						>
							<option value="DATE_ASC" className="bg-t-bg-panel">
								Data (Najbliższe)
							</option>
							<option value="DATE_DESC" className="bg-t-bg-panel">
								Data (Najdalsze)
							</option>
							<option value="VALUE_DESC" className="bg-t-bg-panel">
								Wartość (Malejąco)
							</option>
							<option value="VALUE_ASC" className="bg-t-bg-panel">
								Wartość (Rosnąco)
							</option>
						</select>
					</div>
				</div>
			)}

			{/* Plans grid or empty state */}
			{filteredAndSorted.length === 0 ? (
				<div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-t-border bg-t-bg-panel/50 px-6 py-12 text-center">
					<Inbox className="w-8 h-8 text-t-text-tertiary" />
					<p className="text-sm font-bold text-t-text-primary">
						{plans.length === 0
							? "Brak oczekujących planów dla wybranego zakresu"
							: "Brak planów pasujących do wybranej kategorii"}
					</p>
					<p className="text-xs text-t-text-tertiary max-w-md">
						{plans.length === 0
							? "Dodaj nowy plan przyciskiem w nagłówku lub zmień filtr zakresu portfela."
							: "Zmień kategorię lub wyczyść filtr, aby zobaczyć wszystkie zaplanowane zakupy."}
					</p>
					{effectiveCategory !== "ALL" && (
						<button
							type="button"
							onClick={() => setFilterCategory("ALL")}
							className="mt-2 px-3 py-1.5 rounded-lg border border-t-border text-[10px] font-bold uppercase tracking-widest text-theme-primary hover:bg-t-hover transition-colors cursor-pointer"
						>
							Pokaż wszystkie
						</button>
					)}
				</div>
			) : (
				<div className={cn("grid gap-4", gridColsClass)}>
					{filteredAndSorted.map((plan) => {
						const [pYear, pMonth] = (plan.plannedDate || "")
							.split("-")
							.map(Number);
						const isLocked =
							Number.isFinite(pYear) &&
							Number.isFinite(pMonth) &&
							(pYear > currentYear ||
								(pYear === currentYear && pMonth > currentMonth));

						return (
							<PlanCard
								key={plan.id}
								plan={plan}
								isLocked={isLocked}
								hasCashInPortfolio={cashPortfolioIds.includes(plan.portfolioId)}
								allPortfoliosWithCash={allPortfoliosWithCash}
								currentMonthTransactions={currentMonthTransactions}
							/>
						);
					})}
				</div>
			)}
		</div>
	);
}
