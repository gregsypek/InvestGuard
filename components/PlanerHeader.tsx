"use client";

import { CalendarClock, Plus, TrendingUp, Wallet2 } from "lucide-react";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useCallback, useEffect, useMemo, useState } from "react";

import { AppHeaderLayout } from "./shared/AppHeaderLayout";
import { FilterBadge } from "./shared/FilterBadge";
import Link from "next/link";
import { ValueCard } from "./shared/ValueCard";
import { cn } from "@/lib/utils";
import { useChartContext } from "./providers/ChartProvider";

interface PlannerHeaderProps {
	initialTotalPlannedValue: number;
	initialPlannedCount: number;
	portfolios: { id: string; name: string; colorTheme?: string }[];
	plans: {
		portfolioId: string;
		value: number | string;
		plannedDate?: string;
		isExecuted?: boolean;
	}[];
	customBreadcrumbs?: React.ReactNode;
	defaultPortfolioId?: string;
}

// Format local calendar date as YYYY-MM to avoid UTC boundary drift
function getLocalYearMonth(date: Date): string {
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

// Resolve initial pill selection against available portfolios to avoid empty states
function resolveInitialSelection(
	defaultPortfolioId: string,
	portfolios: { id: string }[],
): string[] {
	if (
		defaultPortfolioId !== "ALL" &&
		portfolios.some((p) => p.id === defaultPortfolioId)
	) {
		return [defaultPortfolioId];
	}
	return ["ALL"];
}

export function PlannerHeader({
	// Kept in PlannerHeaderProps for backwards compatibility with page.tsx callers
	portfolios,
	plans,
	customBreadcrumbs,
	defaultPortfolioId = "ALL",
}: PlannerHeaderProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	// Initialize pill selection from the global header portfolio
	const [selectedIds, setSelectedIds] = useState<string[]>(() =>
		resolveInitialSelection(defaultPortfolioId, portfolios),
	);

	// Keep hero preview synchronized whenever the global portfolio changes
	useEffect(() => {
		setSelectedIds(resolveInitialSelection(defaultPortfolioId, portfolios));
	}, [defaultPortfolioId, portfolios]);

	const togglePortfolio = useCallback((id: string) => {
		setSelectedIds((prev) => {
			if (id === "ALL") return ["ALL"];
			const next = prev.filter((c) => c !== "ALL");
			if (next.includes(id)) {
				const filtered = next.filter((c) => c !== id);
				return filtered.length === 0 ? ["ALL"] : filtered;
			}
			return [...next, id];
		});
	}, []);

	const currentMonthStr = useMemo(() => getLocalYearMonth(new Date()), []);

	// Recalculate current-month pending plans strictly by plannedDate and active pill selection
	const dynamicStats = useMemo(() => {
		const currentMonthPlans = plans.filter((p) => {
			const matchesMonth = p.plannedDate === currentMonthStr;
			const isPending = p.isExecuted !== true;
			const matchesPortfolio =
				selectedIds.includes("ALL") || selectedIds.includes(p.portfolioId);
			return matchesMonth && isPending && matchesPortfolio;
		});

		return {
			value: currentMonthPlans.reduce(
				(sum, plan) => sum + Number(plan.value || 0),
				0,
			),
			count: currentMonthPlans.length,
		};
	}, [selectedIds, plans, currentMonthStr]);

	// Resolve target portfolio ID for the creation link (falls back to first portfolio when "ALL" is active)
	const targetPortfolioId =
		selectedIds.find((id) => id !== "ALL") || portfolios[0]?.id;

	return (
		<AppHeaderLayout
			breadcrumbs={customBreadcrumbs}
			title="Planer Inwestycyjny"
			description="Zarządzaj przyszłymi zakupami i kontroluj przepływ gotówki. Pasek poniżej służy do podglądu sum w nagłówku — każda sekcja niżej ma własny filtr zakresu."
			filters={
				portfolios.length > 0 && (
					<>
						<span className="sticky left-0 w-max flex items-center gap-1.5 text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-widest shrink-0">
							<Wallet2 className="w-3 h-3 text-theme-primary" /> Wybierz
							portfel:
						</span>

						<div className="header-filter-pills">
							<FilterBadge
								id="ALL"
								label="Wszystkie Portfele"
								isSelected={selectedIds.includes("ALL")}
								onToggle={togglePortfolio}
								className={cn(
									"py-1 px-2.5 text-[9px] sm:text-[10px] font-bold tracking-widest rounded-lg transition-all shrink-0 border",
									selectedIds.includes("ALL")
										? "bg-theme-primary text-white border-transparent shadow-sm"
										: "bg-transparent text-slate-300 border-white/20 hover:bg-white/10",
								)}
							/>
							{portfolios.map((p) => {
								const isSelected = selectedIds.includes(p.id);
								return (
									<div
										key={p.id}
										data-theme={p.colorTheme || "blue"}
										className="shrink-0"
									>
										<FilterBadge
											id={p.id}
											label={p.name}
											isSelected={isSelected}
											onToggle={togglePortfolio}
											className={cn(
												"py-1 px-2.5 text-[9px] sm:text-[10px] font-bold tracking-widest rounded-lg transition-all shrink-0 border",
												isSelected
													? "bg-theme-soft text-theme-primary border-theme-border shadow-sm"
													: "bg-transparent text-slate-300 border-white/20 hover:bg-white/10",
											)}
										/>
									</div>
								);
							})}
						</div>

						{/* Primary creation CTA separated visually and aligned to the right edge */}
						{targetPortfolioId && (
							<Link
								href={`/dashboard/${targetPortfolioId}/add-asset?source=planner`}
								className="inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg border border-dashed border-white/30 bg-white/10 hover:bg-theme-primary hover:text-white hover:border-transparent text-white text-[9px] sm:text-[10px] font-bold uppercase tracking-widest transition-all shrink-0 sm:ml-auto cursor-pointer shadow-xs"
							>
								<Plus className="w-3.5 h-3.5" />
								<span>Nowy plan</span>
							</Link>
						)}
					</>
				)
			}
			mainStatLabel={
				<>
					<TrendingUp className="w-3.5 h-3.5 text-slate-300" />
					<span>Planowana wartość na bieżący miesiąc</span>
					<span suppressHydrationWarning className="font-mono text-slate-400">
						({currentMonthStr})
					</span>
				</>
			}
			mainStatValue={formatCurrency(convertPLN(dynamicStats.value))}
			mainStatSuffix={currencySymbol}
			secondaryStats={
				<ValueCard
					label="Oczekujące w tym miesiącu"
					icon={CalendarClock}
					className="text-white"
				>
					<div className="flex items-baseline gap-1.5 font-mono tabular-nums">
						<span className="text-xl sm:text-2xl font-bold tracking-tight text-theme-primary drop-shadow-[0_0_8px_rgba(59,130,246,0.4)]">
							{dynamicStats.count}
						</span>
						<span className="text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-widest">
							SZT.
						</span>
					</div>
				</ValueCard>
			}
		/>
	);
}
