"use client";

import {
	ArrowUpDown,
	BarChart2,
	BarChart3,
	ChartArea,
	LineChart,
	Loader2,
	PieChart,
	Plus,
	TrendingDown,
	TrendingUp,
	Trophy,
	Wallet,
} from "lucide-react";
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
import {
	CategorySortKey,
	CategoryStat,
	CategoryTable,
} from "@/components/CategoryTable";
import { ComponentProps, useMemo, useState } from "react";
import { DashboardAsset, PortfolioWithAssets, Transaction } from "@/lib/types";
import { KpiStrip, type KpiStripItem } from "@/components/shared/KpiStrip";

import AccordionInfo from "@/components/shared/AccordionInfo";
import { AlphaChart } from "@/components/alpha/AlphaChart";
import { AnimatedStat } from "@/components/shared/AnimatedStat";
import { Asset } from "@prisma/client";
import { AssetFilterPanel } from "@/components/shared/AssetFilterPanel";
import { CATEGORY_LABELS } from "@/lib/constants";
import { FilterBadge } from "@/components/shared/FilterBadge";
import GlobalAnalyticsCharts from "@/components/ui/GlobalAnalyticsCharts";
import { MonthlyDepositsChart } from "@/components/alpha/MonthlyDepositChart";
import { PortfoliosComparisonChart } from "@/components/dashboard/PortfoliosComparisonChart";
import { SafeActionButton } from "@/components/ui/SafeActionButton";
import { SectionLayout } from "@/components/shared/SectionLayout";
import { SectionTabs } from "@/components/shared/SectionTabs";
import { cn } from "@/lib/utils";
import { getCurrencySymbol } from "@/lib/utils/format-currency";
import { useChartContext } from "@/components/providers/ChartProvider";

export type PortfoliosAnalysisTab =
	| "RACE"
	| "GROWTH"
	| "CASHFLOWS"
	| "STRUCTURE";

export interface PortfolioChartGroup {
	id: string;
	transactions: Transaction[];
	assets: DashboardAsset[];
}

interface PortfoliosAnalysisSectionProps {
	portfolios: PortfolioWithAssets[];
	selectedPortfoliosCount: number;
	selectedAssets: Asset[];
	selectedTotalValue: number;
	allPortfoliosTotalValue: number;
	categoryStats: CategoryStat[];
	comparisonData: ComponentProps<typeof PortfoliosComparisonChart>["data"];
	activePortfolioIds: string[];
	growthTransactions: Transaction[];
	growthAssets: DashboardAsset[];
	growthSnapshots: SnapshotAnalyticsInput[];
	growthPortfolioGroups: PortfolioChartGroup[];
	scopeLabel: string;
	isDemo?: boolean;
	addAssetPortfolioId: string | null;
	isRangeDisabled?: (range: string) => boolean;
	className?: string;
}

const TABS = [
	{ id: "RACE", icon: Trophy, label: "Wyścig", shortLabel: "Wyścig" },
	{
		id: "GROWTH",
		icon: ChartArea,
		label: "Wzrost kapitału",
		shortLabel: "Wzrost",
	},
	{
		id: "CASHFLOWS",
		icon: ArrowUpDown,
		label: "Przepływy",
		shortLabel: "Wpłaty",
	},
	{
		id: "STRUCTURE",
		icon: BarChart2,
		label: "Struktura",
		shortLabel: "Struktura",
	},
] as const;

// Format integer currency values consistently with tight grouping and proper minus sign
function formatAmount(
	amountPLN: number,
	convertPLN: (value: number) => number,
	signed = false,
): string {
	const rounded = Math.round(convertPLN(amountPLN));
	if (rounded === 0) return "0";
	const grouped = new Intl.NumberFormat("pl-PL", {
		maximumFractionDigits: 0,
		useGrouping: "always",
	} as Intl.NumberFormatOptions).format(Math.abs(rounded));
	if (!signed) return rounded < 0 ? `\u2212${grouped}` : grouped;
	return `${rounded > 0 ? "+" : "\u2212"}${grouped}`;
}

export function PortfoliosAnalysisSection({
	portfolios,
	selectedPortfoliosCount,
	selectedAssets,
	selectedTotalValue,
	allPortfoliosTotalValue,
	categoryStats,
	comparisonData,
	activePortfolioIds,
	growthTransactions,
	growthAssets,
	growthSnapshots,
	growthPortfolioGroups,
	scopeLabel,
	isDemo = false,
	addAssetPortfolioId,
	isRangeDisabled,
	className,
}: PortfoliosAnalysisSectionProps) {
	const {
		chartMode,
		setChartMode,
		activeRange,
		handleRangeChange,
		dataMode,
		isPending,
		currency,
		convertPLN,
	} = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const [activeTab, setActiveTab] = useState<PortfoliosAnalysisTab>("RACE");

	// Controls shared across GlobalAnalyticsCharts and CategoryTable inside the ALLOCATION tab
	const [chartsHideClosed, setChartsHideClosed] = useState(true);
	const [chartsSortBy, setChartsSortBy] = useState<CategorySortKey>("VALUE");
	const [chartsFilterCategory, setChartsFilterCategory] = useState("ALL");

	const activeCategories = useMemo(() => {
		const uniqueCats = Array.from(
			new Set(selectedAssets.map((a) => a.category).filter(Boolean)),
		) as string[];
		return uniqueCats.map((cat) => ({
			id: cat,
			label: CATEGORY_LABELS[cat as keyof typeof CATEGORY_LABELS] || cat,
		}));
	}, [selectedAssets]);

	const effectiveChartsFilterCategory =
		chartsFilterCategory === "ALL" ||
		activeCategories.some((c) => c.id === chartsFilterCategory)
			? chartsFilterCategory
			: "ALL";

	// Monthly growth & cashflow category filters (non-CASH categories)
	const availableGrowthCategories = useMemo(() => {
		return Array.from(
			new Set(
				growthAssets
					.map((a) => a.category)
					.filter((category) => Boolean(category) && category !== "CASH"),
			),
		);
	}, [growthAssets]);

	const hasCashTransactions = useMemo(
		() => growthTransactions.some((t) => t.category === "CASH"),
		[growthTransactions],
	);

	const isCashOnlyView =
		availableGrowthCategories.length === 0 && hasCashTransactions;

	// Use primitive key so live price refreshes do not reset user-selected category pills
	const growthCategoriesKey = useMemo(
		() => availableGrowthCategories.slice().sort().join("|"),
		[availableGrowthCategories],
	);
	const [selectedGrowthCats, setSelectedGrowthCats] = useState<string[]>(
		availableGrowthCategories,
	);
	const [prevGrowthCategoriesKey, setPrevGrowthCategoriesKey] =
		useState(growthCategoriesKey);

	if (growthCategoriesKey !== prevGrowthCategoriesKey) {
		setPrevGrowthCategoriesKey(growthCategoriesKey);
		setSelectedGrowthCats(availableGrowthCategories);
	}

	const allGrowthCatsSelected =
		availableGrowthCategories.length > 0 &&
		selectedGrowthCats.length === availableGrowthCategories.length;

	const toggleGrowthCategory = (category: string) => {
		setSelectedGrowthCats((prev) =>
			prev.includes(category)
				? prev.filter((c) => c !== category)
				: [...prev, category],
		);
	};

	// Isolate CASH buffers per portfolio when aggregating multi-portfolio growth & cashflow series
	const { areaPoints, barPoints, isUsingSnapshotTwr } = useMemo(() => {
		if (
			growthTransactions.length === 0 ||
			(!isCashOnlyView && selectedGrowthCats.length === 0)
		) {
			return { areaPoints: [], barPoints: [], isUsingSnapshotTwr: false };
		}

		const hasSnapshots =
			allGrowthCatsSelected && !isCashOnlyView && growthSnapshots.length > 0;
		const snapshotArea = hasSnapshots
			? prepareSnapshotAreaAnalytics(growthSnapshots)
			: [];

		if (growthPortfolioGroups.length > 1) {
			const areaGroups: AreaChartPoint[][] = [];
			const barGroups: BarChartPoint[][] = [];

			for (const group of growthPortfolioGroups) {
				const groupTx = isCashOnlyView
					? group.transactions.filter((t) => t.category === "CASH")
					: allGrowthCatsSelected
						? group.transactions.filter(
								(t) =>
									selectedGrowthCats.includes(t.category) ||
									t.category === "CASH",
							)
						: group.transactions.filter((t) =>
								selectedGrowthCats.includes(t.category),
							);

				if (groupTx.length === 0) continue;

				const groupAssets = group.assets.filter((a) =>
					selectedGrowthCats.includes(a.category),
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
				isUsingSnapshotTwr: snapshotArea.length > 0,
			};
		}

		const filteredTx = isCashOnlyView
			? growthTransactions.filter((t) => t.category === "CASH")
			: allGrowthCatsSelected
				? growthTransactions.filter(
						(t) =>
							selectedGrowthCats.includes(t.category) || t.category === "CASH",
					)
				: growthTransactions.filter((t) =>
						selectedGrowthCats.includes(t.category),
					);

		if (filteredTx.length === 0) {
			return { areaPoints: [], barPoints: [], isUsingSnapshotTwr: false };
		}

		const selectedGrowthAssets = growthAssets.filter((a) =>
			selectedGrowthCats.includes(a.category),
		);
		const totalInvested = selectedGrowthAssets.reduce(
			(sum, a) => sum + Number(a.investedCapital),
			0,
		);
		const totalValue = selectedGrowthAssets.reduce(
			(sum, a) => sum + Number(a.currentValue),
			0,
		);
		const currentRoiFactor = totalInvested > 0 ? totalValue / totalInvested : 1;
		const txAnalytics = prepareChartAnalytics(filteredTx, currentRoiFactor);

		return {
			areaPoints: isCashOnlyView
				? prepareCashBalanceAnalytics(txAnalytics.barPoints)
				: snapshotArea.length > 0
					? snapshotArea
					: txAnalytics.areaPoints,
			barPoints: txAnalytics.barPoints,
			isUsingSnapshotTwr: snapshotArea.length > 0,
		};
	}, [
		growthTransactions,
		growthAssets,
		growthPortfolioGroups,
		growthSnapshots,
		selectedGrowthCats,
		allGrowthCatsSelected,
		isCashOnlyView,
	]);

	// KPI strip summary scoped to currently selected portfolios (profit excludes idle CASH)
	const scopeMetrics = useMemo(() => {
		const nonCashAssets = selectedAssets.filter(
			(a) =>
				a.category !== "CASH" &&
				(a.quantity > 0 || (a.currentValue || 0) !== 0),
		);
		const invested = nonCashAssets.reduce(
			(sum, a) => sum + (a.investedCapital || 0),
			0,
		);
		const currentNonCash = nonCashAssets.reduce(
			(sum, a) => sum + (a.currentValue || 0),
			0,
		);
		const profitPLN = currentNonCash - invested;
		const profitPct = invested > 0 ? (profitPLN / invested) * 100 : null;
		const sharePct =
			allPortfoliosTotalValue > 0
				? (selectedTotalValue / allPortfoliosTotalValue) * 100
				: 0;

		return {
			hasInvestments: nonCashAssets.length > 0,
			invested,
			profitPLN,
			profitPct,
			sharePct,
		};
	}, [selectedAssets, selectedTotalValue, allPortfoliosTotalValue]);

	const kpiItems: KpiStripItem[] = [
		{
			key: "value",
			label: "Wartość zakresu",
			icon: Wallet,
			value: (
				<AnimatedStat
					animationKey={`scope-value-${scopeLabel}`}
					unitKey={currencySymbol}
					sensitive={true}
					maskText="••• •••"
				>
					{formatAmount(selectedTotalValue, convertPLN)}
				</AnimatedStat>
			),
			unit: currencySymbol,
			caption: `Zakres: ${scopeLabel}`,
			tone: "neutral",
		},
		{
			key: "invested",
			label: "Kapitał zainwestowany",
			icon: BarChart3,
			value: scopeMetrics.hasInvestments ? (
				<AnimatedStat
					animationKey={`scope-invested-${scopeLabel}`}
					unitKey={currencySymbol}
					sensitive={true}
					maskText="••• •••"
				>
					{formatAmount(scopeMetrics.invested, convertPLN)}
				</AnimatedStat>
			) : (
				"—"
			),
			unit: scopeMetrics.hasInvestments ? currencySymbol : undefined,
			caption: scopeMetrics.hasInvestments
				? "Bez wolnej gotówki"
				: "Brak pozycji rynkowych",
			tone: scopeMetrics.hasInvestments ? "neutral" : "muted",
		},
		{
			key: "profit",
			label: "Wynik niezrealizowany",
			icon:
				scopeMetrics.hasInvestments && scopeMetrics.profitPLN < 0
					? TrendingDown
					: TrendingUp,
			value: scopeMetrics.hasInvestments ? (
				<AnimatedStat
					animationKey={`scope-profit-${scopeLabel}`}
					unitKey={currencySymbol}
					sensitive={true}
					maskText="••• •••"
				>
					{formatAmount(scopeMetrics.profitPLN, convertPLN, true)}
				</AnimatedStat>
			) : (
				"—"
			),
			unit: scopeMetrics.hasInvestments ? currencySymbol : undefined,
			caption:
				scopeMetrics.profitPct !== null
					? `ROI: ${scopeMetrics.profitPct >= 0 ? "+" : "\u2212"}${Math.abs(scopeMetrics.profitPct).toFixed(2)}% (bez gotówki)`
					: "Brak bazy kosztowej",
			tone: !scopeMetrics.hasInvestments
				? "muted"
				: scopeMetrics.profitPLN >= 0
					? "positive"
					: "negative",
		},
		{
			key: "share",
			label: "Udział w całości",
			icon: PieChart,
			value: `${scopeMetrics.sharePct.toFixed(1)}%`,
			caption: `${selectedPortfoliosCount} / ${portfolios.length} portfeli`,
			tone: "neutral",
		},
	];

	const chartLoader = isPending ? (
		<div className="absolute inset-0 z-40 flex items-center justify-center rounded-2xl bg-t-bg-base/50 backdrop-blur-[2px] transition-opacity duration-200">
			<div className="flex flex-col items-center gap-2.5 rounded-2xl border border-t-border bg-t-bg-panel/95 px-5 py-4 shadow-xl">
				<Loader2 className="h-7 w-7 animate-spin text-theme-primary" />
				<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
					Przeliczanie...
				</span>
			</div>
		</div>
	) : null;

	const hasHistoryForGrowth = growthTransactions.some(
		(t) =>
			availableGrowthCategories.includes(t.category) || t.category === "CASH",
	);

	const contextCaption =
		activeTab === "RACE"
			? `Zakres czasu: ${activeRange}`
			: activeTab === "STRUCTURE"
				? `Stan bieżący · ${scopeLabel}`
				: "Cała historia miesięczna";

	return (
		<div className={cn("w-full", className)}>
			<SectionLayout
				title="Centrum Analizy"
				titleIcon={LineChart}
				subtitle={`Porównanie, wzrost i alokacja · Zakres: ${scopeLabel}`}
				description="Śledź wyścig portfeli, długoterminowy wzrost kapitału, historię przepływów oraz dokładną strukturę aktywów."
			>
				<div className="space-y-4">
					{/* Control bar: segmented tabs + quiet context label */}
					<div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
						<SectionTabs
							tabs={TABS}
							value={activeTab}
							onChange={setActiveTab}
							ariaLabel="Moduły analityczne portfeli"
							panelIdPrefix="portfolios-panel"
						/>
						<span className="hidden sm:inline-flex items-center text-[10px] font-bold uppercase tracking-wider text-t-text-tertiary">
							{contextCaption}
						</span>
					</div>

					{/* Compact KPI summary strip for active portfolio scope */}
					<KpiStrip items={kpiItems} columns={4} />

					{/* Category filters apply strictly to monthly GROWTH and CASHFLOWS tabs */}
					{(activeTab === "GROWTH" || activeTab === "CASHFLOWS") &&
						availableGrowthCategories.length > 0 && (
							<div className="flex flex-wrap items-center justify-end gap-2 py-0.5">
								{availableGrowthCategories.map((cat) => (
									<FilterBadge
										key={cat}
										id={cat}
										label={
											CATEGORY_LABELS[cat as keyof typeof CATEGORY_LABELS] ||
											cat
										}
										isSelected={selectedGrowthCats.includes(cat)}
										onToggle={toggleGrowthCategory}
									/>
								))}
							</div>
						)}

					{/* Active panel */}
					<div
						key={activeTab}
						id={`portfolios-panel-${activeTab}`}
						role="tabpanel"
						className="flex flex-col gap-4 animate-in fade-in duration-200 w-full"
					>
						{activeTab === "RACE" && (
							<>
								<div className="relative h-[520px] sm:h-[600px] w-full flex flex-col">
									{chartLoader}
									<PortfoliosComparisonChart
										data={comparisonData}
										portfolios={portfolios}
										activeIds={activePortfolioIds}
										chartMode={chartMode}
										setChartMode={setChartMode}
										dataMode={dataMode}
										activeRange={activeRange}
										onRangeChange={handleRangeChange}
										isRangeDisabled={isRangeDisabled}
									/>
								</div>
								<AccordionInfo>
									Porównuje zmianę wartości lub stopy zwrotu wszystkich
									wybranych portfeli w jednym horyzoncie. Kliknij nazwę portfela
									nad wykresem, aby chwilowo ukryć lub pokazać jego linię.
								</AccordionInfo>
							</>
						)}

						{activeTab === "GROWTH" && (
							<>
								{hasHistoryForGrowth && areaPoints.length > 0 ? (
									<div className="relative h-[500px] sm:h-[540px] w-full flex flex-col">
										{chartLoader}
										<AlphaChart
											data={areaPoints}
											isCashOnly={isCashOnlyView}
											isEstimatedReturn={!isCashOnlyView && !isUsingSnapshotTwr}
										/>
									</div>
								) : (
									<div className="w-full rounded-2xl border border-t-border bg-t-bg-panel p-12 flex flex-col items-center justify-center text-center space-y-2">
										<p className="text-sm font-semibold text-t-text-primary">
											Brak historii transakcji dla wybranych kategorii
										</p>
										<p className="text-xs text-t-text-tertiary max-w-md">
											Zaznacz przynajmniej jedną kategorię lub dodaj transakcje,
											aby wyświetlić krzywą wzrostu kapitału.
										</p>
									</div>
								)}
								<AccordionInfo>
									Pokazuje skumulowany wkład netto względem bieżącej wyceny lub
									stopy zwrotu. Dla wielu portfeli przepływy gotówkowe liczone
									są niezależnie w ramach każdego portfela, żeby bufor gotówki
									nie zaburzał sąsiednich strategii.
								</AccordionInfo>
							</>
						)}

						{activeTab === "CASHFLOWS" && (
							<>
								{hasHistoryForGrowth && barPoints.length > 0 ? (
									<div className="relative h-[500px] sm:h-[540px] w-full flex flex-col">
										{chartLoader}
										<MonthlyDepositsChart data={barPoints} />
									</div>
								) : (
									<div className="w-full rounded-2xl border border-t-border bg-t-bg-panel p-12 flex flex-col items-center justify-center text-center space-y-2">
										<p className="text-sm font-semibold text-t-text-primary">
											Brak przepływów dla wybranych kategorii
										</p>
										<p className="text-xs text-t-text-tertiary max-w-md">
											Zaznacz kategorie powyżej lub zarejestruj wpłaty/wypłaty w
											rejestrze transakcji.
										</p>
									</div>
								)}
								<AccordionInfo>
									Przedstawia łączne miesięczne wpłaty i wypłaty zewnętrzne
									wybranych portfeli z wyłączeniem wewnętrznych rotacji w ramach
									tego samego miesiąca.
								</AccordionInfo>
							</>
						)}

						{activeTab === "STRUCTURE" && (
							<div className="flex flex-col gap-5">
								<AssetFilterPanel
									hideClosed={chartsHideClosed}
									onToggleHideClosed={() =>
										setChartsHideClosed((prev) => !prev)
									}
									sortBy={chartsSortBy}
									onSortChange={(val) =>
										setChartsSortBy(val as CategorySortKey)
									}
									sortOptions={[
										{ id: "VALUE", label: "Wartość" },
										{ id: "PROFIT", label: `Zysk ${currencySymbol}` },
										{ id: "PROFIT_PCT", label: "Zysk %" },
									]}
									filterCategory={effectiveChartsFilterCategory}
									onCategoryChange={setChartsFilterCategory}
									availableCategories={activeCategories}
								/>

								<GlobalAnalyticsCharts
									assets={selectedAssets}
									totalValue={selectedTotalValue}
									hideClosed={chartsHideClosed}
									sortBy={chartsSortBy}
									filterCategory={effectiveChartsFilterCategory}
								/>

								{/* <div className="flex flex-col gap-3 pt-1">
									<div className="flex flex-wrap items-center justify-between gap-2">
										<div>
											<h3 className="text-sm font-bold tracking-tight text-t-text-primary">
												Szczegółowy skład kategorii
											</h3>
											<p className="text-xs text-t-text-tertiary">
												Posortowano według filtra wybranego powyżej (bez pustych
												sald zerowych).
											</p>
										</div>
										{addAssetPortfolioId && (
											<SafeActionButton
												label="Dodaj Aktywo"
												icon={Plus}
												isDemo={isDemo}
												variant="outline"
												href={`/dashboard/${addAssetPortfolioId}/add-asset`}
												className="border-t-border bg-t-bg-panel text-t-text-primary hover:text-theme-primary"
											/>
										)}
									</div>

									<CategoryTable
										data={categoryStats}
										totalValue={selectedTotalValue}
										sortBy={chartsSortBy}
										hideSortControl={true}
									/>
								</div> */}
							</div>
						)}
					</div>
				</div>
			</SectionLayout>
		</div>
	);
}
