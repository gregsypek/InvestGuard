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
	CalendarRange,
	ChartArea,
	LineChart,
	Loader2,
	Scale,
	TrendingUp,
	WalletCards,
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

// Group integer digits consistently across all KPI tabs
function formatGroupedInteger(absValue: number): string {
	return new Intl.NumberFormat("pl-PL", {
		maximumFractionDigits: 0,
		useGrouping: "always",
	} as Intl.NumberFormatOptions).format(absValue);
}

function formatAmount(
	amountPLN: number,
	convertPLN: (value: number) => number,
): string {
	const rounded = Math.round(convertPLN(amountPLN));
	if (rounded === 0) return "0";
	const sign = rounded < 0 ? "\u2212" : "";
	return `${sign}${formatGroupedInteger(Math.abs(rounded))}`;
}

function formatSignedAmount(
	amountPLN: number,
	convertPLN: (value: number) => number,
): string {
	const rounded = Math.round(convertPLN(amountPLN));
	if (rounded === 0) return "0";
	const sign = rounded > 0 ? "+" : "\u2212";
	return `${sign}${formatGroupedInteger(Math.abs(rounded))}`;
}

function formatSignedPercent(value: number): string {
	const normalized = Math.abs(value) < 0.005 ? 0 : value;
	const sign = normalized > 0 ? "+" : normalized < 0 ? "\u2212" : "";
	return `${sign}${Math.abs(normalized).toFixed(2)}%`;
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

	const selectedKey = selectedCats.slice().sort().join("-") || "none";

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

	// Keep KPI strip synchronized with the active tab's dataset and horizon
	const kpiItems: KpiStripItem[] = useMemo(() => {
		if (activeTab === "GROWTH") {
			if (areaPoints.length === 0) {
				return [
					{
						key: "growth-value",
						label: isCashOnlyView ? "Saldo gotówki" : "Wycena rynkowa",
						icon: WalletCards,
						value: "—",
						caption: "Brak danych",
						tone: "muted",
					},
					{
						key: "growth-secondary",
						label: isCashOnlyView ? "Najwyższe saldo" : "Wkład netto",
						icon: Banknote,
						value: "—",
						caption: "Brak danych",
						tone: "muted",
					},
					{
						key: "growth-return",
						label: isCashOnlyView ? "Ostatni miesiąc" : "Wynik",
						icon: TrendingUp,
						value: "—",
						caption: "Brak danych",
						tone: "muted",
					},
					{
						key: "growth-horizon",
						label: "Historia",
						icon: CalendarRange,
						value: "—",
						caption: "Brak danych",
						tone: "muted",
					},
				];
			}

			const firstPoint = areaPoints[0];
			const lastPoint = areaPoints[areaPoints.length - 1];
			const rangeCaption =
				areaPoints.length > 1
					? `${firstPoint.name} – ${lastPoint.name}`
					: lastPoint.name;

			if (isCashOnlyView) {
				const maxBalancePoint = areaPoints.reduce(
					(max, p) => (p.wycena > max.wycena ? p : max),
					firstPoint,
				);
				const prevPoint =
					areaPoints.length >= 2 ? areaPoints[areaPoints.length - 2] : null;
				const lastDelta = prevPoint ? lastPoint.wycena - prevPoint.wycena : 0;

				return [
					{
						key: "cash-balance",
						label: "Saldo gotówki",
						icon: WalletCards,
						value: (
							<AnimatedStat
								animationKey={`cash-bal-${selectedKey}`}
								unitKey={currencySymbol}
								sensitive={true}
								maskText="••• •••"
							>
								{formatAmount(lastPoint.wycena, convertPLN)}
							</AnimatedStat>
						),
						unit: currencySymbol,
						caption: `Stan: ${lastPoint.name}`,
						tone: "neutral",
					},
					{
						key: "cash-peak",
						label: "Najwyższe saldo",
						icon: ArrowUpRight,
						value: (
							<AnimatedStat
								animationKey={`cash-peak-${selectedKey}`}
								unitKey={currencySymbol}
								sensitive={true}
								maskText="••• •••"
							>
								{formatAmount(maxBalancePoint.wycena, convertPLN)}
							</AnimatedStat>
						),
						unit: currencySymbol,
						caption: maxBalancePoint.name,
						tone: "neutral",
					},
					{
						key: "cash-delta",
						label: "Ostatni miesiąc",
						icon: TrendingUp,
						value: prevPoint ? (
							<AnimatedStat
								animationKey={`cash-delta-${selectedKey}`}
								unitKey={currencySymbol}
								sensitive={true}
								maskText="••• •••"
							>
								{formatSignedAmount(lastDelta, convertPLN)}
							</AnimatedStat>
						) : (
							"—"
						),
						unit: prevPoint ? currencySymbol : undefined,
						caption: prevPoint ? `Zmiana w ${lastPoint.name}` : "Min. 2 mies.",
						tone: !prevPoint
							? "muted"
							: lastDelta > 0
								? "positive"
								: lastDelta < 0
									? "negative"
									: "neutral",
					},
					{
						key: "cash-horizon",
						label: "Historia",
						icon: CalendarRange,
						value: `${areaPoints.length}`,
						unit: "mies.",
						caption: rangeCaption,
						tone: "neutral",
					},
				];
			}

			const profit = lastPoint.wycena - lastPoint.wkład;
			const returnLabel = isUsingSnapshotTwr ? "Stopa TWR" : "Szac. stopa";
			const normalizedReturn =
				Math.abs(lastPoint.stopaZwrotu) < 0.005 ? 0 : lastPoint.stopaZwrotu;

			return [
				{
					key: "growth-value",
					label: "Wycena rynkowa",
					icon: WalletCards,
					value: (
						<AnimatedStat
							animationKey={`growth-val-${selectedKey}`}
							unitKey={currencySymbol}
							sensitive={true}
							maskText="••• •••"
						>
							{formatAmount(lastPoint.wycena, convertPLN)}
						</AnimatedStat>
					),
					unit: currencySymbol,
					caption: `Stan: ${lastPoint.name}`,
					tone: "neutral",
				},
				{
					key: "growth-invested",
					label: "Wkład netto",
					icon: Banknote,
					value: (
						<AnimatedStat
							animationKey={`growth-inv-${selectedKey}`}
							unitKey={currencySymbol}
							sensitive={true}
							maskText="••• •••"
						>
							{formatAmount(lastPoint.wkład, convertPLN)}
						</AnimatedStat>
					),
					unit: currencySymbol,
					caption: "Wpłaty minus wypłaty",
					tone: "neutral",
				},
				{
					key: "growth-return",
					label: returnLabel,
					icon: TrendingUp,
					value: formatSignedPercent(normalizedReturn),
					caption: `Wynik: ${formatSignedAmount(profit, convertPLN)} ${currencySymbol}`,
					tone:
						normalizedReturn > 0
							? "positive"
							: normalizedReturn < 0
								? "negative"
								: "neutral",
				},
				{
					key: "growth-horizon",
					label: "Historia",
					icon: CalendarRange,
					value: `${areaPoints.length}`,
					unit: "mies.",
					caption: rangeCaption,
					tone: "neutral",
				},
			];
		}

		if (activeTab === "CASHFLOWS") {
			if (barPoints.length === 0) {
				return [
					{
						key: "cf-deposits",
						label: "Suma wpłat",
						icon: ArrowUpRight,
						value: "—",
						caption: "Brak danych",
						tone: "muted",
					},
					{
						key: "cf-withdrawals",
						label: "Suma wypłat",
						icon: ArrowDownRight,
						value: "—",
						caption: "Brak danych",
						tone: "muted",
					},
					{
						key: "cf-net",
						label: "Przepływ netto",
						icon: Scale,
						value: "—",
						caption: "Brak danych",
						tone: "muted",
					},
					{
						key: "cf-avg",
						label: "Średnia mies.",
						icon: Banknote,
						value: "—",
						caption: "Brak danych",
						tone: "muted",
					},
				];
			}

			const totalDeposits = barPoints.reduce((sum, p) => sum + p.deposits, 0);
			const totalWithdrawals = barPoints.reduce(
				(sum, p) => sum + p.withdrawals,
				0,
			);
			const netFlow = totalDeposits - totalWithdrawals;
			const useWithdrawalsForAvg = totalDeposits === 0 && totalWithdrawals > 0;
			const avgMonthly = useWithdrawalsForAvg
				? totalWithdrawals / barPoints.length
				: totalDeposits / barPoints.length;
			const peakPoint = barPoints.reduce(
				(max, p) =>
					useWithdrawalsForAvg
						? p.withdrawals > max.withdrawals
							? p
							: max
						: p.deposits > max.deposits
							? p
							: max,
				barPoints[0],
			);
			const peakValue = useWithdrawalsForAvg
				? peakPoint.withdrawals
				: peakPoint.deposits;

			return [
				{
					key: "cf-deposits",
					label: "Suma wpłat",
					icon: ArrowUpRight,
					value: (
						<AnimatedStat
							animationKey={`cf-dep-${selectedKey}`}
							unitKey={currencySymbol}
							sensitive={true}
							maskText="••• •••"
						>
							{totalDeposits > 0
								? `+${formatGroupedInteger(Math.round(convertPLN(totalDeposits)))}`
								: "0"}
						</AnimatedStat>
					),
					unit: currencySymbol,
					caption: "Wpłaty brutto w historii",
					tone: totalDeposits > 0 ? "positive" : "neutral",
				},
				{
					key: "cf-withdrawals",
					label: "Suma wypłat",
					icon: ArrowDownRight,
					value: (
						<AnimatedStat
							animationKey={`cf-wd-${selectedKey}`}
							unitKey={currencySymbol}
							sensitive={true}
							maskText="••• •••"
						>
							{totalWithdrawals > 0
								? `\u2212${formatGroupedInteger(Math.round(convertPLN(totalWithdrawals)))}`
								: "0"}
						</AnimatedStat>
					),
					unit: currencySymbol,
					caption: "Wypłaty brutto w historii",
					tone: totalWithdrawals > 0 ? "negative" : "neutral",
				},
				{
					key: "cf-net",
					label: "Przepływ netto",
					icon: Scale,
					value: (
						<AnimatedStat
							animationKey={`cf-net-${selectedKey}`}
							unitKey={currencySymbol}
							sensitive={true}
							maskText="••• •••"
						>
							{formatSignedAmount(netFlow, convertPLN)}
						</AnimatedStat>
					),
					unit: currencySymbol,
					caption: "Wpłaty minus wypłaty",
					tone: netFlow > 0 ? "positive" : netFlow < 0 ? "negative" : "neutral",
				},
				{
					key: "cf-avg",
					label: useWithdrawalsForAvg
						? "Śr. wypłata / mies."
						: "Śr. wpłata / mies.",
					icon: Banknote,
					value: (
						<AnimatedStat
							animationKey={`cf-avg-${selectedKey}`}
							unitKey={currencySymbol}
							sensitive={true}
							maskText="••• •••"
						>
							{formatAmount(avgMonthly, convertPLN)}
						</AnimatedStat>
					),
					unit: currencySymbol,
					caption:
						peakValue > 0 ? `Szczyt: ${peakPoint.month}` : "Brak transferów",
					tone: "neutral",
				},
			];
		}

		// Default: DAILY_PNL tab scoped to activeRange
		const normalizedTwr =
			Math.abs(periodStats.twrPct) < 0.005 ? 0 : periodStats.twrPct;

		return [
			{
				key: "twr",
				label: `Stopa TWR (${activeRange})`,
				icon: TrendingUp,
				value: periodStats.hasData ? formatSignedPercent(normalizedTwr) : "—",
				caption: "Zwrot ważony czasem",
				tone: !periodStats.hasData
					? "muted"
					: normalizedTwr > 0
						? "positive"
						: normalizedTwr < 0
							? "negative"
							: "neutral",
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
					: periodStats.totalPnL > 0
						? "positive"
						: periodStats.totalPnL < 0
							? "negative"
							: "neutral",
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
					: periodStats.bestDay.exactChangePLN > 0
						? "positive"
						: periodStats.bestDay.exactChangePLN < 0
							? "negative"
							: "neutral",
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
						{formatSignedAmount(
							periodStats.worstDay.exactChangePLN,
							convertPLN,
						)}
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
					: periodStats.worstDay.exactChangePLN > 0
						? "positive"
						: periodStats.worstDay.exactChangePLN < 0
							? "negative"
							: "neutral",
			},
		];
	}, [
		activeTab,
		activeRange,
		areaPoints,
		barPoints,
		periodStats,
		isCashOnlyView,
		isUsingSnapshotTwr,
		selectedKey,
		convertPLN,
		currencySymbol,
	]);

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

					{/* Compact KPI summary strip synchronized with active tab */}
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
										showSummaryBadge={false}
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
											showSummaryBadge={false}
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
										<MonthlyDepositsChart
											data={barPoints}
											showSummaryBadge={false}
										/>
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
