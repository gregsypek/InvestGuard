"use client";

import {
	AbsoluteDailyPnLChart,
	AbsolutePnLDataPoint,
} from "@/components/dashboard/AbsoluteDailyPnLChart";
import {
	ArrowDownRight,
	ArrowUpDown,
	ArrowUpRight,
	Banknote,
	ChartArea,
	LineChart,
	Loader2,
	TrendingUp,
} from "lucide-react";
import { DashboardAsset, Transaction } from "@/lib/types";
import { KpiStrip, type KpiStripItem } from "../shared/KpiStrip";
import {
	SnapshotAnalyticsInput,
	prepareCashBalanceAnalytics,
	prepareChartAnalytics,
	prepareSnapshotAreaAnalytics,
} from "@/lib/chart-helpers";
import { format, parse } from "date-fns";
import { useMemo, useState } from "react";

import AccordionInfo from "@/components/shared/AccordionInfo";
import { AlphaChart } from "@/components/alpha/AlphaChart";
import { AnimatedStat } from "@/components/shared/AnimatedStat";
import { CATEGORY_LABELS } from "@/lib/constants";
import { FilterBadge } from "@/components/shared/FilterBadge";
import { MonthlyDepositsChart } from "@/components/alpha/MonthlyDepositChart";
import { SectionLayout } from "@/components/shared/SectionLayout";
import { SectionTabs } from "../shared/SectionTabs";
import { cn } from "@/lib/utils";
import { getCurrencySymbol } from "@/lib/utils/format-currency";
import { pl } from "date-fns/locale";
import { useChartContext } from "@/components/providers/ChartProvider";

type PerformanceTab = "DAILY_PNL" | "GROWTH" | "CASHFLOWS";

interface PortfolioPerformanceSectionProps {
	absoluteChartData: AbsolutePnLDataPoint[];
	transactions: Transaction[];
	assets: DashboardAsset[];
	snapshots?: SnapshotAnalyticsInput[];
	isRangeDisabled?: (range: string) => boolean;
	className?: string;
}

const TABS = [
	{
		id: "DAILY_PNL",
		icon: Banknote,
		label: "Wynik dzienny",
		shortLabel: "Dzienny",
	},
	{
		id: "GROWTH",
		icon: ChartArea,
		label: "Wzrost kapitału",
		shortLabel: "Wzrost",
	},
	{ id: "CASHFLOWS", icon: ArrowUpDown, label: "Przepływy" },
] as const;

function formatDayCaption(dateStr: string): string {
	const parsed = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
		? parse(dateStr, "yyyy-MM-dd", new Date())
		: new Date(dateStr);
	if (Number.isNaN(parsed.getTime())) return dateStr;
	return format(parsed, "d MMM yyyy", { locale: pl });
}

// Format signed integer currency values with consistent grouping and tight sign spacing
function formatSignedAmount(
	amountPLN: number,
	convertPLN: (value: number) => number,
): string {
	const rounded = Math.round(convertPLN(amountPLN));
	if (rounded === 0) return "0";
	const sign = rounded > 0 ? "+" : "\u2212";
	const grouped = new Intl.NumberFormat("pl-PL", {
		maximumFractionDigits: 0,
		useGrouping: "always",
	} as Intl.NumberFormatOptions).format(Math.abs(rounded));
	return `${sign}${grouped}`;
}

export function PortfolioPerformanceSection({
	absoluteChartData,
	transactions = [],
	assets = [],
	snapshots = [],
	isRangeDisabled,
	className,
}: PortfolioPerformanceSectionProps) {
	const {
		activeRange,
		handleRangeChange,
		dataMode,
		isPending,
		currency,
		convertPLN,
	} = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);
	const [activeTab, setActiveTab] = useState<PerformanceTab>("DAILY_PNL");

	const availableCategories = useMemo(() => {
		return Array.from(
			new Set(
				assets
					.map((a) => a.category)
					.filter((category) => Boolean(category) && category !== "CASH"),
			),
		);
	}, [assets]);

	const hasCashTransactions = useMemo(
		() => transactions.some((t) => t.category === "CASH"),
		[transactions],
	);

	const isCashOnlyView =
		availableCategories.length === 0 && hasCashTransactions;

	// Use primitive key so live price refreshes do not reset user-selected category pills
	const categoriesKey = useMemo(
		() => availableCategories.slice().sort().join("|"),
		[availableCategories],
	);
	const [selectedCats, setSelectedCats] =
		useState<string[]>(availableCategories);
	const [prevCategoriesKey, setPrevCategoriesKey] = useState(categoriesKey);

	if (categoriesKey !== prevCategoriesKey) {
		setPrevCategoriesKey(categoriesKey);
		setSelectedCats(availableCategories);
	}

	const allCategoriesSelected =
		availableCategories.length > 0 &&
		selectedCats.length === availableCategories.length;

	const toggleCategory = (category: string) => {
		setSelectedCats((prev) =>
			prev.includes(category)
				? prev.filter((c) => c !== category)
				: [...prev, category],
		);
	};

	const { areaPoints, barPoints, isUsingSnapshotTwr } = useMemo(() => {
		if (
			transactions.length === 0 ||
			(!isCashOnlyView && selectedCats.length === 0)
		) {
			return { areaPoints: [], barPoints: [], isUsingSnapshotTwr: false };
		}

		const hasSnapshots =
			allCategoriesSelected && !isCashOnlyView && snapshots.length > 0;
		const snapshotArea = hasSnapshots
			? prepareSnapshotAreaAnalytics(snapshots)
			: [];

		const filteredTx = isCashOnlyView
			? transactions.filter((t) => t.category === "CASH")
			: allCategoriesSelected
				? transactions.filter(
						(t) => selectedCats.includes(t.category) || t.category === "CASH",
					)
				: transactions.filter((t) => selectedCats.includes(t.category));

		if (filteredTx.length === 0) {
			return { areaPoints: [], barPoints: [], isUsingSnapshotTwr: false };
		}

		const selectedAssets = assets.filter((a) =>
			selectedCats.includes(a.category),
		);
		const totalInvested = selectedAssets.reduce(
			(sum, a) => sum + Number(a.investedCapital),
			0,
		);
		const totalValue = selectedAssets.reduce(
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
		transactions,
		assets,
		selectedCats,
		allCategoriesSelected,
		isCashOnlyView,
		snapshots,
	]);

	// KPI strip metrics derived with the exact same TWR formula as AbsoluteDailyPnLChart
	const periodStats = useMemo(() => {
		if (!absoluteChartData || absoluteChartData.length === 0) {
			return {
				hasData: false,
				twrPct: 0,
				totalPnL: 0,
				bestDay: null as AbsolutePnLDataPoint | null,
				worstDay: null as AbsolutePnLDataPoint | null,
			};
		}

		let twrMultiplier = 1;
		let totalPnL = 0;
		let bestDay = absoluteChartData[0];
		let worstDay = absoluteChartData[0];

		for (const d of absoluteChartData) {
			totalPnL += d.exactChangePLN;
			const startingCapital =
				d.totalPortfolioValue - d.exactChangePLN - d.netCashFlow;
			if (startingCapital > 0) {
				twrMultiplier *= 1 + d.exactChangePLN / startingCapital;
			}
			if (d.exactChangePLN > bestDay.exactChangePLN) bestDay = d;
			if (d.exactChangePLN < worstDay.exactChangePLN) worstDay = d;
		}

		return {
			hasData: true,
			twrPct: (twrMultiplier - 1) * 100,
			totalPnL,
			bestDay,
			worstDay,
		};
	}, [absoluteChartData]);

	const kpiItems: KpiStripItem[] = [
		{
			key: "twr",
			label: `Stopa TWR (${activeRange})`,
			icon: TrendingUp,
			value: periodStats.hasData
				? `${periodStats.twrPct >= 0 ? "+" : "\u2212"}${Math.abs(periodStats.twrPct).toFixed(2)}%`
				: "—",
			caption: "Zwrot ważony czasem",
			tone: !periodStats.hasData
				? "muted"
				: periodStats.twrPct >= 0
					? "positive"
					: "negative",
		},
		{
			key: "pnl",
			label: `Wynik (${activeRange})`,
			icon: Banknote,
			value: periodStats.hasData ? (
				<AnimatedStat
					animationKey={`perf-pnl-${activeRange}`}
					unitKey={currencySymbol}
					sensitive={true}
					maskText="••• •••"
				>
					{formatSignedAmount(periodStats.totalPnL, convertPLN)}
				</AnimatedStat>
			) : (
				"—"
			),
			unit: periodStats.hasData ? currencySymbol : undefined,
			caption: "Zmiana rynkowa bez wpłat",
			tone: !periodStats.hasData
				? "muted"
				: periodStats.totalPnL >= 0
					? "positive"
					: "negative",
		},
		{
			key: "best",
			label: "Najlepszy dzień",
			icon: ArrowUpRight,
			value: periodStats.bestDay ? (
				<AnimatedStat
					animationKey={`perf-best-${activeRange}`}
					unitKey={currencySymbol}
					sensitive={true}
					maskText="••• •••"
				>
					{formatSignedAmount(periodStats.bestDay.exactChangePLN, convertPLN)}
				</AnimatedStat>
			) : (
				"—"
			),
			unit: periodStats.bestDay ? currencySymbol : undefined,
			caption: periodStats.bestDay
				? formatDayCaption(periodStats.bestDay.date)
				: "Brak danych",
			tone: !periodStats.bestDay
				? "muted"
				: periodStats.bestDay.exactChangePLN >= 0
					? "positive"
					: "negative",
		},
		{
			key: "worst",
			label: "Najgorszy dzień",
			icon: ArrowDownRight,
			value: periodStats.worstDay ? (
				<AnimatedStat
					animationKey={`perf-worst-${activeRange}`}
					unitKey={currencySymbol}
					sensitive={true}
					maskText="••• •••"
				>
					{formatSignedAmount(periodStats.worstDay.exactChangePLN, convertPLN)}
				</AnimatedStat>
			) : (
				"—"
			),
			unit: periodStats.worstDay ? currencySymbol : undefined,
			caption: periodStats.worstDay
				? formatDayCaption(periodStats.worstDay.date)
				: "Brak danych",
			tone: !periodStats.worstDay
				? "muted"
				: periodStats.worstDay.exactChangePLN >= 0
					? "positive"
					: "negative",
		},
	];

	const chartLoader = isPending ? (
		<div className="absolute inset-0 z-40 flex items-center justify-center rounded-2xl bg-t-bg-base/50 backdrop-blur-[2px] transition-opacity duration-200">
			<div className="flex flex-col items-center gap-2.5 rounded-2xl border border-t-border bg-t-bg-panel/95 px-5 py-4 shadow-xl">
				<Loader2 className="h-7 w-7 animate-spin text-blue-500" />
				<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
					Przeliczanie...
				</span>
			</div>
		</div>
	) : null;

	const hasHistoryForGrowth = transactions.some(
		(t) => availableCategories.includes(t.category) || t.category === "CASH",
	);

	return (
		<div className={cn("w-full", className)}>
			<SectionLayout
				title="Centrum Analizy"
				titleIcon={LineChart}
				subtitle="Wyniki, wzrost i przepływy"
				description="Analizuj dzienny wynik rynkowy, długoterminowy wzrost kapitału oraz historię wpłat i wypłat w jednym miejscu."
			>
				<div className="space-y-4">
					{/* Control bar: recessed segmented tabs + quiet context label */}
					<div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
						<SectionTabs
							tabs={TABS}
							value={activeTab}
							onChange={setActiveTab}
							ariaLabel="Moduły analityczne portfela"
							panelIdPrefix="portfolio-panel"
						/>
						<span className="hidden sm:inline-flex items-center text-[10px] font-bold uppercase tracking-wider text-t-text-tertiary">
							{activeTab === "DAILY_PNL"
								? `Zakres: ${activeRange}`
								: "Cała historia miesięczna"}
						</span>
					</div>

					{/* Compact KPI summary strip */}
					<KpiStrip items={kpiItems} columns={4} />

					{/* Category filters apply strictly to monthly tabs */}
					{activeTab !== "DAILY_PNL" && availableCategories.length > 0 && (
						<div className="flex flex-wrap items-center justify-end gap-2 py-0.5">
							{availableCategories.map((cat) => (
								<FilterBadge
									key={cat}
									id={cat}
									label={
										CATEGORY_LABELS[cat as keyof typeof CATEGORY_LABELS] || cat
									}
									isSelected={selectedCats.includes(cat)}
									onToggle={toggleCategory}
								/>
							))}
						</div>
					)}

					{/* Active chart panel */}
					<div
						key={activeTab}
						id={`portfolio-panel-${activeTab}`}
						role="tabpanel"
						className="flex flex-col gap-3 animate-in fade-in duration-200 w-full"
					>
						{activeTab === "DAILY_PNL" && (
							<>
								<div className="relative h-[540px] sm:h-[600px] w-full flex flex-col">
									{chartLoader}
									<AbsoluteDailyPnLChart
										data={absoluteChartData}
										activeRange={activeRange}
										onRangeChange={handleRangeChange}
										dataMode={dataMode}
										isRangeDisabled={isRangeDisabled}
									/>
								</div>
								<AccordionInfo>
									Przedstawia dzienną zmianę wartości portfela bez wpływu wpłat
									i wypłat. Przełącznik zakresu (np. 1M, 3M, YTD, MAX)
									aktualizuje jednocześnie pasek wskaźników nad wykresem.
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
									<div className="w-full bg-t-bg-panel border border-t-border p-12 rounded-2xl flex flex-col items-center justify-center text-center space-y-2">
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
									Porównuje skumulowany wkład netto z bieżącą wyceną lub stopą
									zwrotu dla całej historii miesięcznej portfela. Przełącznik{" "}
									<strong>Oś: Pełna / Przycięta</strong> pozwala zobaczyć realną
									skalę od zera albo powiększyć wahania między minimum a
									maksimum.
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
									<div className="w-full bg-t-bg-panel border border-t-border p-12 rounded-2xl flex flex-col items-center justify-center text-center space-y-2">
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
									Pokazuje miesięczne wpłaty i wypłaty zewnętrzne z wyłączeniem
									wewnętrznych rotacji w ramach tego samego miesiąca (np. zakup
									ze sprzedaży innego waloru).
								</AccordionInfo>
							</>
						)}
					</div>
				</div>
			</SectionLayout>
		</div>
	);
}
