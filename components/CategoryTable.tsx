"use client";

import { CATEGORY_LABELS, COLORS } from "@/lib/constants";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useMemo, useState } from "react";

import { LayoutGrid } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { useChartContext } from "./providers/ChartProvider";

export interface CategoryStat {
	category: string;
	value: number;
	profitPLN: number;
	profitPct: number;
}

export type CategorySortKey = "VALUE" | "PROFIT" | "PROFIT_PCT";

interface CategoryTableProps {
	data: CategoryStat[];
	totalValue: number;
	sortBy?: CategorySortKey;
	hideSortControl?: boolean;
}

// Format signed numbers with a proper typographic minus and no "-0" output
function formatSignedCurrency(amount: number, decimals = 0): string {
	const threshold = decimals > 0 ? 0.5 / Math.pow(10, decimals) : 0.5;
	const normalized = Math.abs(amount) < threshold ? 0 : amount;
	const sign = normalized > 0 ? "+" : normalized < 0 ? "\u2212" : "";
	return `${sign}${formatCurrency(Math.abs(normalized), decimals)}`;
}

function formatSignedPercent(value: number): string {
	const normalized = Math.abs(value) < 0.005 ? 0 : value;
	const sign = normalized > 0 ? "+" : normalized < 0 ? "\u2212" : "";
	return `${sign}${Math.abs(normalized).toFixed(2)}%`;
}

export const CategoryTable = ({
	data,
	totalValue,
	sortBy: controlledSortBy,
	hideSortControl = false,
}: CategoryTableProps) => {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const [internalSortBy, setInternalSortBy] =
		useState<CategorySortKey>("VALUE");
	const sortBy = controlledSortBy ?? internalSortBy;

	const sortedCategories = useMemo(() => {
		return [...data].sort((a, b) => {
			if (sortBy === "PROFIT") return b.profitPLN - a.profitPLN;
			if (sortBy === "PROFIT_PCT") return b.profitPct - a.profitPct;
			return b.value - a.value;
		});
	}, [data, sortBy]);

	if (sortedCategories.length === 0) {
		return (
			<div className="w-full rounded-xl border border-t-border-subtle bg-t-bg-panel flex flex-col items-center justify-center py-14 text-center space-y-2.5">
				<div className="p-3 rounded-full bg-black/5 dark:bg-white/5 border border-t-border-subtle">
					<LayoutGrid className="h-6 w-6 text-t-text-tertiary" />
				</div>
				<div className="space-y-1">
					<p className="text-sm font-semibold text-t-text-primary tracking-tight">
						Brak danych alokacji
					</p>
					<p className="text-xs text-t-text-tertiary">
						Dodaj pierwsze aktywa do swoich portfeli, aby zobaczyć podsumowanie.
					</p>
				</div>
			</div>
		);
	}

	const totalProfitPLN = data.reduce((sum, stat) => sum + stat.profitPLN, 0);
	const totalInvested = data.reduce(
		(sum, stat) => sum + (stat.value - stat.profitPLN),
		0,
	);
	const totalProfitPct =
		totalInvested > 0 ? (totalProfitPLN / totalInvested) * 100 : 0;

	return (
		<div className="w-full flex flex-col gap-3">
			{/* Single recessed sort control (hidden when controlled externally) */}
			{!hideSortControl && (
				<div className="flex justify-end w-full">
					<div className="inline-flex items-center gap-2 rounded-lg border border-t-border-subtle bg-black/5 dark:bg-white/5 px-2.5 py-1.5 focus-within:border-t-border transition-colors">
						<span className="text-[10px] font-semibold uppercase tracking-wider text-t-text-tertiary shrink-0">
							Sortuj:
						</span>
						<select
							value={sortBy}
							onChange={(e) =>
								setInternalSortBy(e.target.value as CategorySortKey)
							}
							className="bg-transparent text-t-text-secondary text-[10px] font-bold uppercase tracking-wider outline-none cursor-pointer"
						>
							<option value="VALUE" className="bg-t-bg-panel">
								Wartość
							</option>
							<option value="PROFIT" className="bg-t-bg-panel">
								Zysk {currencySymbol}
							</option>
							<option value="PROFIT_PCT" className="bg-t-bg-panel">
								Zysk %
							</option>
						</select>
					</div>
				</div>
			)}

			{/* Clean panel table matching AssetLedgerTable styling */}
			<div className="rounded-xl border border-t-border-subtle bg-t-bg-panel overflow-hidden">
				<div className="w-full overflow-x-auto no-scrollbar">
					<Table className="w-full sm:min-w-[600px]">
						<TableHeader>
							<TableRow className="border-b border-t-border-subtle bg-black/[0.02] dark:bg-white/[0.02] hover:bg-black/[0.02] dark:hover:bg-white/[0.02]">
								<TableHead className="sticky left-0 z-20 bg-t-bg-sticky border-r border-t-border-subtle/70 sm:border-r-0 min-w-[112px] sm:min-w-[200px] lg:min-w-[240px] h-10 px-2.5 sm:px-4 text-[10px] font-semibold uppercase tracking-wider text-t-text-tertiary">
									Kategoria
								</TableHead>
								<TableHead className="hidden md:table-cell h-10 px-4 text-right text-[10px] font-semibold uppercase tracking-wider text-t-text-tertiary md:w-32 lg:w-40">
									Zainwestowano
								</TableHead>
								<TableHead className="h-10 px-2 sm:px-4 text-right text-[10px] font-semibold uppercase tracking-wider text-t-text-tertiary w-16 sm:w-40 lg:w-52">
									Udział
								</TableHead>
								<TableHead className="h-10 px-2 sm:px-4 text-right text-[10px] font-semibold uppercase tracking-wider text-t-text-tertiary w-20 sm:w-36 lg:w-40">
									P&amp;L
								</TableHead>
								<TableHead className="h-10 px-2.5 sm:px-4 text-right text-[10px] font-semibold uppercase tracking-wider text-t-text-tertiary w-24 sm:w-36 lg:w-40">
									Wartość
								</TableHead>
							</TableRow>
						</TableHeader>

						<TableBody>
							{sortedCategories.map((stat) => {
								const percentage =
									totalValue > 0
										? Math.min(
												100,
												Math.max(0, (stat.value / totalValue) * 100),
											)
										: 0;
								const investedValue = stat.value - stat.profitPLN;
								const categoryColor =
									COLORS[stat.category as keyof typeof COLORS] || "#64748b";
								const isCash = stat.category === "CASH";

								return (
									<TableRow
										key={stat.category}
										className="border-b border-t-border-subtle hover:bg-t-hover/60 transition-colors group"
									>
										{/* Sticky category identity */}
										<TableCell className="sticky left-0 z-10 py-3 px-2.5 sm:px-4 bg-t-bg-sticky group-hover:bg-t-bg-sticky-hover border-r border-t-border-subtle/70 sm:border-r-0 transition-colors">
											<div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
												<span
													className="w-2 h-2 rounded-full shrink-0"
													style={{ backgroundColor: categoryColor }}
												/>
												<span className="text-[13px] font-semibold text-t-text-primary truncate leading-tight">
													{CATEGORY_LABELS[
														stat.category as keyof typeof CATEGORY_LABELS
													] || stat.category}
												</span>
											</div>
										</TableCell>

										{/* Invested capital (hidden below md to keep mobile compact) */}
										<TableCell className="hidden md:table-cell py-3 px-4 text-right tabular-nums whitespace-nowrap">
											<span className="text-xs font-medium text-t-text-secondary">
												{formatCurrency(convertPLN(investedValue), 0)}
											</span>
											<span className="ml-1 text-[10px] font-medium text-t-text-tertiary uppercase">
												{currencySymbol}
											</span>
										</TableCell>

										{/* Allocation share + slim progress bar (bar shown from sm up) */}
										<TableCell className="py-3 px-2 sm:px-4 text-right">
											<div className="flex flex-col items-end gap-1 ml-auto sm:max-w-[140px] lg:max-w-[180px]">
												<span className="text-xs font-semibold text-t-text-primary tabular-nums leading-none">
													{percentage.toFixed(1)}%
												</span>
												<Progress
													value={percentage}
													indicatorColor={categoryColor}
													className="hidden sm:block h-1 bg-black/[0.07] dark:bg-white/[0.08]"
												/>
											</div>
										</TableCell>

										{/* Profit / Loss */}
										<TableCell className="py-3 px-2 sm:px-4 text-right tabular-nums">
											{isCash ? (
												<span className="text-xs text-t-text-tertiary">—</span>
											) : (
												<div
													className={cn(
														"flex flex-col items-end gap-0.5 whitespace-nowrap",
														stat.profitPLN >= 0
															? "text-emerald-600 dark:text-emerald-400"
															: "text-rose-600 dark:text-rose-400",
													)}
												>
													<span className="text-xs font-bold leading-tight">
														{formatSignedCurrency(convertPLN(stat.profitPLN))}
													</span>
													<span className="text-[10px] font-semibold opacity-80 leading-none">
														{formatSignedPercent(stat.profitPct)}
													</span>
												</div>
											)}
										</TableCell>

										{/* Market value */}
										<TableCell className="py-3 px-2.5 sm:px-4 text-right tabular-nums whitespace-nowrap">
											<span className="text-[13px] font-bold text-t-text-primary">
												{formatCurrency(convertPLN(stat.value), 0)}
											</span>
											<span className="ml-1 text-[10px] font-semibold text-t-text-tertiary uppercase">
												{currencySymbol}
											</span>
										</TableCell>
									</TableRow>
								);
							})}

							{/* Summary footer row */}
							<TableRow className="bg-black/[0.015] dark:bg-white/[0.015] hover:bg-black/[0.025] dark:hover:bg-white/[0.025] border-b-0 border-t border-t-border-subtle group">
								<TableCell className="sticky left-0 z-10 py-3.5 px-2.5 sm:px-4 bg-t-bg-sticky group-hover:bg-t-bg-sticky-hover border-r border-t-border-subtle/70 sm:border-r-0 transition-colors">
									<span className="text-[11px] font-bold uppercase tracking-wider text-t-text-primary">
										Razem
									</span>
								</TableCell>

								<TableCell className="hidden md:table-cell py-3.5 px-4 text-right tabular-nums whitespace-nowrap">
									<span className="text-xs font-bold text-t-text-secondary">
										{formatCurrency(convertPLN(totalInvested), 0)}
									</span>
									<span className="ml-1 text-[10px] font-semibold text-t-text-tertiary uppercase">
										{currencySymbol}
									</span>
								</TableCell>

								<TableCell className="py-3.5 px-2 sm:px-4 text-right tabular-nums">
									<span className="text-xs font-bold text-t-text-primary">
										100.0%
									</span>
								</TableCell>

								<TableCell className="py-3.5 px-2 sm:px-4 text-right tabular-nums">
									<div
										className={cn(
											"flex flex-col items-end gap-0.5 whitespace-nowrap",
											totalProfitPLN >= 0
												? "text-emerald-600 dark:text-emerald-400"
												: "text-rose-600 dark:text-rose-400",
										)}
									>
										<span className="text-xs font-bold leading-tight">
											{formatSignedCurrency(convertPLN(totalProfitPLN))}
										</span>
										<span className="text-[10px] font-semibold opacity-80 leading-none">
											{formatSignedPercent(totalProfitPct)}
										</span>
									</div>
								</TableCell>

								<TableCell className="py-3.5 px-2.5 sm:px-4 text-right tabular-nums whitespace-nowrap">
									<span className="text-[13px] font-black text-t-text-primary">
										{formatCurrency(convertPLN(totalValue), 0)}
									</span>
									<span className="ml-1 text-[10px] font-semibold text-t-text-tertiary uppercase">
										{currencySymbol}
									</span>
								</TableCell>
							</TableRow>
						</TableBody>
					</Table>
				</div>
			</div>
		</div>
	);
};
