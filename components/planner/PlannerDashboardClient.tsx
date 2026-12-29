"use client";

import type {
	Asset,
	InvestmentPlan,
	Portfolio,
	TransactionHistory,
} from "@prisma/client";
import { CATEGORY_LABELS, COLORS } from "@/lib/constants";
import {
	Calculator,
	CheckSquare,
	ChevronDown,
	ChevronUp,
	Clock,
	PiggyBank,
	Target,
	TrendingUp,
	X,
} from "lucide-react";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "../ui/select";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useEffect, useMemo, useState } from "react";

import { GoalProjectionChart } from "./GoalProjectionChart";
import { PlannerClientList } from "./PlannerClientList";
import { SectionLayout } from "../shared/SectionLayout";
import { cn } from "@/lib/utils";
import { useChartContext } from "../providers/ChartProvider";

type PlanWithPortfolio = InvestmentPlan & {
	portfolio?: Portfolio | null;
};

interface TransactionData {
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

type PortfolioWithAssets = Portfolio & {
	assets: Asset[];
	transactionHistories?: TransactionHistory[];
};

interface PlannerDashboardClientProps {
	portfolios: PortfolioWithAssets[];
	plans: PlanWithPortfolio[];
	cashPortfolioIds: string[];
	monthlyInvested?: number;
	currentMonthTransactions?: TransactionData[];
	defaultPortfolioId?: string;
}

// Format local calendar date as YYYY-MM to avoid UTC boundary drift
function getLocalYearMonth(date: Date): string {
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

// Format Polish plural forms for queued deposits
function formatDepositsLabel(count: number): string {
	if (count === 1) return "1 wpłata";
	const mod10 = count % 10;
	const mod100 = count % 100;
	if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) {
		return `${count} wpłaty`;
	}
	return `${count} wpłat`;
}

// Guard against stale cookie or URL portfolio IDs
function resolveValidPortfolioId(
	portfolioId: string,
	portfolios: { id: string }[],
): string {
	if (portfolioId !== "ALL" && portfolios.some((p) => p.id === portfolioId)) {
		return portfolioId;
	}
	return "ALL";
}

// Resolve theme key for a portfolio scope ("indigo" matches global consolidated view)
function getScopeTheme(
	portfolioId: string,
	portfolios: { id: string; colorTheme?: string }[],
): string {
	if (portfolioId === "ALL") return "indigo";
	return portfolios.find((p) => p.id === portfolioId)?.colorTheme || "blue";
}

export function PlannerDashboardClient({
	portfolios,
	plans,
	cashPortfolioIds,
	monthlyInvested = 0,
	currentMonthTransactions = [],
	defaultPortfolioId = "ALL",
}: PlannerDashboardClientProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	// Independent section-level portfolio filters initialized from the global default
	const [listPortfolioId, setListPortfolioId] = useState(() =>
		resolveValidPortfolioId(defaultPortfolioId, portfolios),
	);
	const [projPortfolioId, setProjPortfolioId] = useState(() =>
		resolveValidPortfolioId(defaultPortfolioId, portfolios),
	);
	const [monthPortfolioId, setMonthPortfolioId] = useState(() =>
		resolveValidPortfolioId(defaultPortfolioId, portfolios),
	);
	const [monthCategoryId, setMonthCategoryId] = useState("ALL");

	// Selected transaction IDs for quick subtotal calculator
	const [selectedTxs, setSelectedTxs] = useState<string[]>([]);

	// Accordion panel states
	const [isCurrentMonthOpen, setIsCurrentMonthOpen] = useState(false);
	const [isNextMonthOpen, setIsNextMonthOpen] = useState(false);

	// Synchronize section filters when the global default portfolio prop changes
	useEffect(() => {
		const validId = resolveValidPortfolioId(defaultPortfolioId, portfolios);
		setListPortfolioId(validId);
		setProjPortfolioId(validId);
		setMonthPortfolioId(validId);
		setSelectedTxs([]);
	}, [defaultPortfolioId, portfolios]);

	// Compute current and next month keys consistently in local time
	const { currentMonthStr, nextMonthStr } = useMemo(() => {
		const now = new Date();
		const nextMonthDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
		return {
			currentMonthStr: getLocalYearMonth(now),
			nextMonthStr: getLocalYearMonth(nextMonthDate),
		};
	}, []);

	const portfolioOptions = useMemo(
		() => [
			{ id: "ALL", label: "Wszystkie portfele", colorTheme: "indigo" },
			...portfolios.map((p) => ({
				id: p.id,
				label: p.name,
				colorTheme: p.colorTheme || "blue",
			})),
		],
		[portfolios],
	);

	// Independent color themes so each section clearly indicates which portfolio data it displays
	const monthTheme = useMemo(
		() => getScopeTheme(monthPortfolioId, portfolios),
		[monthPortfolioId, portfolios],
	);
	const listTheme = useMemo(
		() => getScopeTheme(listPortfolioId, portfolios),
		[listPortfolioId, portfolios],
	);
	const projTheme = useMemo(
		() => getScopeTheme(projPortfolioId, portfolios),
		[projPortfolioId, portfolios],
	);

	const activeMonthLabel = useMemo(
		() =>
			portfolioOptions.find((opt) => opt.id === monthPortfolioId)?.label ||
			"Wszystkie portfele",
		[portfolioOptions, monthPortfolioId],
	);

	// Section 2: pending plans filtered by listPortfolioId
	const listPlans = useMemo(() => {
		return listPortfolioId === "ALL"
			? plans
			: plans.filter((p) => p.portfolioId === listPortfolioId);
	}, [plans, listPortfolioId]);

	const listTotalValue = useMemo(
		() => listPlans.reduce((sum, p) => sum + Number(p.value || 0), 0),
		[listPlans],
	);

	// Section 3: projection input filtered by projPortfolioId
	const projPortfolios = useMemo(() => {
		const activePorts =
			projPortfolioId === "ALL"
				? portfolios
				: portfolios.filter((p) => p.id === projPortfolioId);

		return activePorts.map((p) => {
			const pPlans = plans.filter((plan) => plan.portfolioId === p.id);
			const currentValue = p.assets.reduce(
				(aSum: number, a: { currentValue: number }) =>
					aSum + (a.currentValue || 0),
				0,
			);
			const targetValue = Number(p.goal) || 100000;
			const monthlyDeposit = pPlans.reduce(
				(sum, plan) => sum + Number(plan.value || 0),
				0,
			);
			return {
				id: p.id,
				name: p.name,
				currentValue,
				targetValue,
				monthlyDeposit,
			};
		});
	}, [portfolios, plans, projPortfolioId]);

	// Section 1: current month KPIs aligned strictly with monthPortfolioId
	const displayMonthlyInvested = useMemo(() => {
		if (monthPortfolioId === "ALL") return monthlyInvested;
		return currentMonthTransactions
			.filter((tx) => tx.portfolioId === monthPortfolioId)
			.reduce((sum, tx) => sum + tx.executedValue, 0);
	}, [monthPortfolioId, monthlyInvested, currentMonthTransactions]);

	const currentMonthPendingPlans = useMemo(() => {
		return plans.filter((p) => {
			const matchesPortfolio =
				monthPortfolioId === "ALL" ? true : p.portfolioId === monthPortfolioId;
			const matchesMonth = p.plannedDate === currentMonthStr;
			return matchesPortfolio && matchesMonth;
		});
	}, [plans, monthPortfolioId, currentMonthStr]);

	const pendingCurrentMonthTotal = useMemo(
		() =>
			currentMonthPendingPlans.reduce(
				(sum, p) => sum + Number(p.value || 0),
				0,
			),
		[currentMonthPendingPlans],
	);

	const totalMonthlyGoal = pendingCurrentMonthTotal + displayMonthlyInvested;

	// Use filtered displayMonthlyInvested so progress matches the selected portfolio
	const progressPercentage =
		totalMonthlyGoal > 0
			? Math.min(
					Math.round((displayMonthlyInvested / totalMonthlyGoal) * 100),
					100,
				)
			: 0;

	const { categoryBreakdown, breakdownTotal } = useMemo(() => {
		const txsForBreakdown = currentMonthTransactions.filter(
			(tx) => monthPortfolioId === "ALL" || tx.portfolioId === monthPortfolioId,
		);

		if (txsForBreakdown.length === 0) {
			return { categoryBreakdown: [], breakdownTotal: 0 };
		}

		const breakdown: Record<string, number> = {};
		let total = 0;
		txsForBreakdown.forEach((tx) => {
			breakdown[tx.category] = (breakdown[tx.category] || 0) + tx.executedValue;
			total += tx.executedValue;
		});

		const items = Object.entries(breakdown)
			.map(([category, value]) => ({
				category,
				value,
				percentage: total > 0 ? (value / total) * 100 : 0,
			}))
			.sort((a, b) => b.value - a.value);

		return { categoryBreakdown: items, breakdownTotal: total };
	}, [currentMonthTransactions, monthPortfolioId]);

	const filteredMonthTransactions = useMemo(() => {
		return currentMonthTransactions.filter((tx) => {
			const matchPortfolio =
				monthPortfolioId === "ALL" || tx.portfolioId === monthPortfolioId;
			const matchCategory =
				monthCategoryId === "ALL" || tx.category === monthCategoryId;
			return matchPortfolio && matchCategory;
		});
	}, [currentMonthTransactions, monthPortfolioId, monthCategoryId]);

	const filteredMonthSum = useMemo(
		() =>
			filteredMonthTransactions.reduce((sum, tx) => sum + tx.executedValue, 0),
		[filteredMonthTransactions],
	);

	const filteredNextMonthPlans = useMemo(() => {
		return plans.filter((p) => {
			const isNextMonth = p.plannedDate === nextMonthStr;
			const matchPortfolio =
				monthPortfolioId === "ALL" || p.portfolioId === monthPortfolioId;
			const matchCategory =
				monthCategoryId === "ALL" || p.targetCategory === monthCategoryId;
			return isNextMonth && matchPortfolio && matchCategory;
		});
	}, [plans, nextMonthStr, monthPortfolioId, monthCategoryId]);

	const nextMonthTotal = useMemo(
		() =>
			filteredNextMonthPlans.reduce((sum, p) => sum + Number(p.value || 0), 0),
		[filteredNextMonthPlans],
	);

	const toggleTx = (id: string) => {
		setSelectedTxs((prev) =>
			prev.includes(id) ? prev.filter((txId) => txId !== id) : [...prev, id],
		);
	};

	const selectedSum = useMemo(() => {
		return filteredMonthTransactions
			.filter((tx) => selectedTxs.includes(tx.id))
			.reduce((sum, tx) => sum + tx.executedValue, 0);
	}, [selectedTxs, filteredMonthTransactions]);

	const renderInlinePortfolioSelector = (
		value: string,
		onChange: (val: string) => void,
		ariaLabel: string,
		theme: string,
	) => {
		const selectedOption =
			portfolioOptions.find((opt) => opt.id === value) || portfolioOptions[0];

		return (
			<div
				data-theme={theme}
				className="flex items-center gap-2 h-9 bg-theme-soft/45 border border-theme-border rounded-lg px-2.5 transition-colors w-full sm:w-auto sm:min-w-[210px] min-w-0 shrink-0"
			>
				<span
					className="w-2 h-2 rounded-full bg-theme-primary shrink-0"
					aria-hidden="true"
				/>
				<span className="hidden sm:inline-block text-[10px] font-bold text-t-text-tertiary uppercase tracking-widest shrink-0">
					Zakres:
				</span>
				<Select value={value} onValueChange={onChange}>
					<SelectTrigger
						aria-label={ariaLabel}
						className="h-full flex-1 min-w-0 border-0 bg-transparent px-0 py-0 text-[10px] font-bold uppercase tracking-widest text-theme-primary shadow-none focus:ring-0 focus-visible:ring-0 cursor-pointer"
					>
						<SelectValue>{selectedOption?.label}</SelectValue>
					</SelectTrigger>
					<SelectContent
						data-theme={theme}
						className="rounded-xl border border-theme-border bg-t-bg-panel shadow-xl p-1 z-50"
					>
						{portfolioOptions.map((opt) => (
							<SelectItem
								key={opt.id}
								value={opt.id}
								data-theme={opt.colorTheme}
								className="text-[11px] font-bold tracking-wide rounded-lg cursor-pointer py-2 focus:bg-theme-soft focus:text-theme-primary"
							>
								<div
									data-theme={opt.colorTheme}
									className="flex items-center gap-2"
								>
									<span
										className="w-2 h-2 rounded-full bg-theme-primary shrink-0"
										aria-hidden="true"
									/>
									<span className="truncate">{opt.label}</span>
								</div>
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>
		);
	};

	const renderInlineCategorySelector = (
		value: string,
		onChange: (val: string) => void,
	) => (
		<div className="flex items-center gap-2 h-9 bg-black/5 dark:bg-white/5 border border-t-border-subtle rounded-lg px-2.5 focus-within:border-t-border transition-colors w-full sm:w-auto sm:min-w-[170px] min-w-0 shrink-0">
			<span className="hidden sm:inline-block text-[10px] font-bold text-slate-500 uppercase tracking-widest shrink-0">
				Kategoria:
			</span>
			<select
				aria-label="Filtruj transakcje miesiąca według kategorii"
				value={value}
				onChange={(e) => {
					onChange(e.target.value);
					setSelectedTxs([]);
				}}
				className="bg-transparent text-t-text-primary text-[10px] font-bold uppercase tracking-widest outline-none cursor-pointer truncate w-full min-w-0"
			>
				<option value="ALL" className="bg-t-bg-panel">
					Wszystkie
				</option>
				{Object.entries(CATEGORY_LABELS)
					.filter(([id]) => id !== "CASH")
					.map(([id, label]) => (
						<option key={id} value={id} className="bg-t-bg-panel">
							{label}
						</option>
					))}
			</select>
		</div>
	);

	return (
		<>
			{/* SECTION 1: Monthly Overview */}
			<div
				id="section-monthly"
				data-theme={monthTheme}
				className="scroll-mt-20"
			>
				<SectionLayout
					title="Zestawienie Miesiąca"
					titleIcon={Target}
					subtitle="Monitor bieżących operacji"
					description="Śledź swój miesięczny postęp wpłat i weryfikuj najnowsze zaksięgowane transakcje."
					action={
						<div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto justify-end">
							{renderInlinePortfolioSelector(
								monthPortfolioId,
								(val) => {
									setMonthPortfolioId(val);
									setSelectedTxs([]);
								},
								"Zakres portfela dla zestawienia miesiąca",
								monthTheme,
							)}
							{renderInlineCategorySelector(
								monthCategoryId,
								setMonthCategoryId,
							)}
						</div>
					}
				>
					<div className="w-full bg-t-bg-panel border border-theme-border/70 rounded-2xl p-4 sm:p-6 shadow-sm space-y-5">
						{/* Progress header */}
						<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
							<div className="flex items-center gap-2.5 flex-wrap">
								<h3 className="text-sm font-black tracking-tight text-t-text-primary">
									Cel inwestycyjny
								</h3>
								<span
									suppressHydrationWarning
									className="text-[10px] font-mono font-bold text-t-text-tertiary bg-black/5 dark:bg-white/5 border border-t-border-subtle px-2 py-0.5 rounded-md"
								>
									{currentMonthStr}
								</span>
								<span className="inline-flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-widest text-theme-primary bg-theme-soft/50 border border-theme-border px-2 py-0.5 rounded-md">
									<span
										className="w-1.5 h-1.5 rounded-full bg-theme-primary shrink-0"
										aria-hidden="true"
									/>
									{activeMonthLabel}
								</span>
								{monthCategoryId !== "ALL" && (
									<span className="text-[9px] font-bold uppercase tracking-widest text-amber-600 dark:text-amber-400">
										Filtr kategorii dotyczy list poniżej
									</span>
								)}
							</div>
							<div className="text-left sm:text-right tabular-nums">
								<span className="text-base font-black text-t-text-primary">
									{formatCurrency(convertPLN(displayMonthlyInvested))}{" "}
									{currencySymbol}
								</span>
								<span
									className="text-[11px] font-bold text-t-text-tertiary ml-1.5 cursor-help underline decoration-dotted decoration-t-text-tertiary"
									title="Całkowity cel wybranego zakresu na bieżący miesiąc: suma zaksięgowanych inwestycji oraz oczekujących planów z tego miesiąca (bez filtra kategorii)."
								>
									/ {formatCurrency(convertPLN(totalMonthlyGoal))}{" "}
									{currencySymbol}
								</span>
							</div>
						</div>

						{/* Progress bar */}
						<div className="flex flex-col sm:flex-row gap-2.5 sm:gap-6 items-stretch sm:items-center justify-between">
							<div className="h-3.5 flex-1 bg-black/5 dark:bg-white/5 rounded-full overflow-hidden border border-t-border-subtle">
								<div
									className="h-full bg-emerald-500 transition-all duration-700 ease-out rounded-full"
									style={{ width: `${progressPercentage}%` }}
								/>
							</div>
							<p className="text-[10px] font-bold uppercase tracking-widest text-left sm:text-right text-t-text-secondary shrink-0 tabular-nums">
								Zrealizowano {progressPercentage}% (
								{formatDepositsLabel(currentMonthPendingPlans.length)} w
								kolejce)
							</p>
						</div>

						{/* Booked transactions accordion */}
						{filteredMonthTransactions.length > 0 && (
							<div className="border-t border-t-border-subtle pt-5">
								<div className="flex flex-wrap items-center justify-between gap-2 mb-4">
									<div className="flex items-center gap-2 min-w-0">
										<CheckSquare className="w-4 h-4 text-emerald-500 shrink-0" />
										<h4 className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
											Zaksięgowane w tym miesiącu (
											{filteredMonthTransactions.length})
										</h4>
									</div>

									<div className="flex items-center gap-3 flex-wrap">
										<span className="text-[10px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-500 tabular-nums">
											Suma: {formatCurrency(convertPLN(filteredMonthSum))}{" "}
											{currencySymbol}
										</span>
										<button
											type="button"
											aria-expanded={isCurrentMonthOpen}
											onClick={() => setIsCurrentMonthOpen((prev) => !prev)}
											className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary hover:text-t-text-primary transition-colors flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
										>
											{isCurrentMonthOpen ? "Zwiń" : "Rozwiń"}
											{isCurrentMonthOpen ? (
												<ChevronUp className="w-3.5 h-3.5" />
											) : (
												<ChevronDown className="w-3.5 h-3.5" />
											)}
										</button>
									</div>
								</div>

								{isCurrentMonthOpen && (
									<div className="animate-in fade-in slide-in-from-top-2 duration-300 space-y-5">
										{/* Category allocation bar */}
										{categoryBreakdown.length > 0 && (
											<div className="space-y-3 p-4 rounded-xl border border-t-border-subtle bg-black/[0.02] dark:bg-white/[0.02]">
												<div className="flex flex-wrap justify-between items-center gap-2">
													<span className="text-[9px] font-black uppercase tracking-widest text-t-text-secondary">
														Struktura kapitału
													</span>
													<span className="text-[9px] font-bold text-t-text-tertiary tabular-nums">
														100% = {formatCurrency(convertPLN(breakdownTotal))}{" "}
														{currencySymbol}
													</span>
												</div>

												<div className="h-3 w-full flex rounded-full overflow-hidden border border-t-border">
													{categoryBreakdown.map((item) => {
														const isDimmed =
															monthCategoryId !== "ALL" &&
															monthCategoryId !== item.category;
														return (
															<div
																key={item.category}
																style={{
																	width: `${item.percentage}%`,
																	backgroundColor:
																		COLORS[
																			item.category as keyof typeof COLORS
																		] || "#94a3b8",
																}}
																className={cn(
																	"h-full transition-all duration-500 ease-out",
																	isDimmed ? "opacity-25" : "hover:opacity-85",
																)}
																title={`${CATEGORY_LABELS[item.category as keyof typeof CATEGORY_LABELS] || item.category}: ${item.percentage.toFixed(1)}%`}
															/>
														);
													})}
												</div>

												<div className="flex flex-wrap gap-x-4 gap-y-2 pt-1">
													{categoryBreakdown.map((item) => {
														const isDimmed =
															monthCategoryId !== "ALL" &&
															monthCategoryId !== item.category;
														return (
															<div
																key={item.category}
																className={cn(
																	"flex items-center gap-1.5 transition-opacity",
																	isDimmed && "opacity-40",
																)}
															>
																<span
																	className="w-2 h-2 rounded-full shrink-0"
																	style={{
																		backgroundColor:
																			COLORS[
																				item.category as keyof typeof COLORS
																			] || "#94a3b8",
																	}}
																/>
																<span className="text-[10px] font-bold text-t-text-primary">
																	{CATEGORY_LABELS[
																		item.category as keyof typeof CATEGORY_LABELS
																	] || item.category}
																</span>
																<span className="text-[9px] font-mono tabular-nums text-t-text-tertiary">
																	({item.percentage.toFixed(1)}%)
																</span>
															</div>
														);
													})}
												</div>
											</div>
										)}

										{/* Transactions grid without orphan empty half */}
										<div
											className={cn(
												"grid gap-3",
												filteredMonthTransactions.length === 1
													? "grid-cols-1"
													: "grid-cols-1 lg:grid-cols-2",
											)}
										>
											{filteredMonthTransactions.map((tx) => (
												<label
													key={tx.id}
													className={cn(
														"flex items-center gap-3 px-3 py-2.5 rounded-xl border transition-all cursor-pointer select-none",
														selectedTxs.includes(tx.id)
															? "bg-theme-soft/50 border-theme-border shadow-sm"
															: "bg-black/5 dark:bg-white/5 border-t-border-subtle hover:bg-black/10 dark:hover:bg-white/10",
													)}
												>
													<input
														type="checkbox"
														checked={selectedTxs.includes(tx.id)}
														onChange={() => toggleTx(tx.id)}
														className="w-4 h-4 rounded border-t-border-subtle text-theme-primary accent-current focus:ring-0 cursor-pointer shrink-0"
													/>

													<div className="flex flex-col overflow-hidden flex-1 min-w-0">
														<span className="text-xs font-bold text-t-text-primary truncate pr-2">
															{tx.assetName}
														</span>
														<span className="text-[9px] font-mono text-t-text-tertiary flex items-center gap-1.5 mt-0.5 truncate">
															<span
																className="w-2 h-2 rounded-full shrink-0"
																style={{
																	backgroundColor:
																		COLORS[
																			tx.category as keyof typeof COLORS
																		] || "#94a3b8",
																}}
															/>
															{tx.ticker || "Brak tickera"} •{" "}
															{new Date(tx.executedAt).toLocaleDateString(
																"pl-PL",
															)}
														</span>
													</div>
													<div className="text-right flex flex-col shrink-0 tabular-nums">
														<span
															className={cn(
																"text-xs font-black",
																selectedTxs.includes(tx.id)
																	? "text-theme-primary"
																	: "text-emerald-600 dark:text-emerald-400",
															)}
														>
															+{formatCurrency(convertPLN(tx.executedValue))}{" "}
															{currencySymbol}
														</span>

														{tx.originalPrice !== null &&
															tx.originalPrice > 0 &&
															tx.originalCurrency &&
															tx.originalCurrency !== currency && (
																<span className="text-[9px] font-mono text-t-text-tertiary">
																	{tx.quantity.toFixed(4)} szt @{" "}
																	{tx.originalPrice.toFixed(2)}{" "}
																	{tx.originalCurrency}
																</span>
															)}
													</div>
												</label>
											))}
										</div>

										{selectedTxs.length > 0 && (
											<div className="flex justify-end animate-in fade-in slide-in-from-top-2 duration-300">
												<div className="flex items-center gap-3 bg-theme-soft border border-theme-border px-4 py-2.5 rounded-xl shadow-sm">
													<Calculator className="w-4 h-4 text-theme-primary shrink-0" />
													<span className="text-xs font-black uppercase tracking-widest text-theme-primary tabular-nums">
														Zaznaczone ({selectedTxs.length}):{" "}
														{formatCurrency(convertPLN(selectedSum))}{" "}
														{currencySymbol}
													</span>
													<button
														type="button"
														onClick={() => setSelectedTxs([])}
														aria-label="Wyczyść zaznaczenie"
														className="p-1 rounded-md text-theme-primary hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer"
													>
														<X className="w-3.5 h-3.5" />
													</button>
												</div>
											</div>
										)}
									</div>
								)}
							</div>
						)}

						{/* Next month preview accordion */}
						{filteredNextMonthPlans.length > 0 && (
							<div className="border-t border-t-border-subtle pt-5">
								<div className="flex flex-wrap items-center justify-between gap-2 mb-3">
									<h4 className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary flex items-center gap-2">
										<Clock className="w-4 h-4 text-amber-500 shrink-0" />
										Na celowniku: Przyszły miesiąc (
										{filteredNextMonthPlans.length})
									</h4>

									<div className="flex items-center gap-3 flex-wrap">
										<span className="text-[10px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-500 tabular-nums">
											Suma: {formatCurrency(convertPLN(nextMonthTotal))}{" "}
											{currencySymbol}
										</span>
										<button
											type="button"
											aria-expanded={isNextMonthOpen}
											onClick={() => setIsNextMonthOpen((prev) => !prev)}
											className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary hover:text-t-text-primary transition-colors flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
										>
											{isNextMonthOpen ? "Zwiń" : "Rozwiń"}
											{isNextMonthOpen ? (
												<ChevronUp className="w-3.5 h-3.5" />
											) : (
												<ChevronDown className="w-3.5 h-3.5" />
											)}
										</button>
									</div>
								</div>

								{isNextMonthOpen && (
									<div
										className={cn(
											"grid gap-3 opacity-90 animate-in fade-in slide-in-from-top-2 duration-300",
											filteredNextMonthPlans.length === 1
												? "grid-cols-1"
												: "grid-cols-1 lg:grid-cols-2",
										)}
									>
										{filteredNextMonthPlans.map((plan) => (
											<div
												key={plan.id}
												className="flex items-center gap-3 px-3 py-2.5 rounded-xl border border-dashed border-t-border bg-black/5 dark:bg-white/5"
											>
												<div
													className="w-1.5 self-stretch rounded-full shrink-0 opacity-70"
													style={{
														backgroundColor:
															COLORS[
																plan.targetCategory as keyof typeof COLORS
															] || "#94a3b8",
													}}
												/>
												<div className="flex flex-col overflow-hidden flex-1 min-w-0">
													<span className="text-xs font-bold text-t-text-secondary truncate pr-2">
														{plan.name ||
															CATEGORY_LABELS[
																plan.targetCategory as keyof typeof CATEGORY_LABELS
															] ||
															plan.targetCategory}
													</span>
													<span className="text-[9px] font-mono text-t-text-tertiary truncate">
														{plan.ticker || "Brak tickera"} • {plan.plannedDate}
													</span>
												</div>
												<div className="text-right shrink-0 tabular-nums">
													<span className="text-xs font-black text-t-text-secondary">
														{formatCurrency(
															convertPLN(Number(plan.value || 0)),
														)}{" "}
														{currencySymbol}
													</span>
												</div>
											</div>
										))}
									</div>
								)}
							</div>
						)}

						{/* Subtle feedback when category filter hides all rows */}
						{filteredMonthTransactions.length === 0 &&
							filteredNextMonthPlans.length === 0 &&
							monthCategoryId !== "ALL" && (
								<div className="border-t border-t-border-subtle pt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-t-text-tertiary">
									<span>
										Brak zaksięgowanych transakcji i planów na przyszły miesiąc
										w wybranej kategorii.
									</span>
									<button
										type="button"
										onClick={() => setMonthCategoryId("ALL")}
										className="text-[10px] font-bold uppercase tracking-widest text-theme-primary hover:underline cursor-pointer"
									>
										Pokaż wszystkie
									</button>
								</div>
							)}
					</div>
				</SectionLayout>
			</div>

			{/* SECTION 2: Pending Plans */}
			<div id="section-pending" data-theme={listTheme} className="scroll-mt-20">
				<SectionLayout
					title="Oczekujące Realizacje"
					titleIcon={PiggyBank}
					subtitle="Lista zaplanowanych zakupów"
					description="Na jej podstawie możesz monitorować nadchodzące inwestycje i zarządzać nimi w czasie."
					action={
						<div className="flex flex-col-reverse sm:flex-row sm:flex-wrap justify-end items-stretch sm:items-center gap-2 sm:gap-3 w-full sm:w-auto">
							<div className="flex items-center justify-center sm:justify-start gap-2 border border-theme-border bg-theme-soft/50 px-3 h-9 rounded-lg tabular-nums">
								<span className="text-[10px] font-black uppercase tracking-widest text-theme-primary">
									Zostało: {formatCurrency(convertPLN(listTotalValue))}{" "}
									{currencySymbol}
								</span>
							</div>
							{renderInlinePortfolioSelector(
								listPortfolioId,
								setListPortfolioId,
								"Zakres portfela dla oczekujących realizacji",
								listTheme,
							)}
						</div>
					}
				>
					<PlannerClientList
						plans={listPlans}
						cashPortfolioIds={cashPortfolioIds}
						allPortfoliosWithCash={portfolios}
						currentMonthTransactions={currentMonthTransactions}
					/>
				</SectionLayout>
			</div>

			{/* SECTION 3: Goal Projection */}
			<div
				id="section-projection"
				data-theme={projTheme}
				className="scroll-mt-20"
			>
				<SectionLayout
					title="Projekcja Celu"
					titleIcon={TrendingUp}
					subtitle="Symulacja osiągnięcia celu"
					description="Wizualizacja pokazuje, jak Twoje obecne oszczędności i plany mogą przyczynić się do osiągnięcia celu finansowego (domyślnie 7% rocznie, możesz zmienić stopę zwrotu w symulatorze)."
					action={renderInlinePortfolioSelector(
						projPortfolioId,
						setProjPortfolioId,
						"Zakres portfela dla projekcji celu",
						projTheme,
					)}
				>
					<div className="w-full bg-t-bg-panel border border-theme-border/70 rounded-2xl p-4 md:p-6 shadow-sm">
						<GoalProjectionChart portfolios={projPortfolios} />
					</div>
				</SectionLayout>
			</div>
		</>
	);
}
