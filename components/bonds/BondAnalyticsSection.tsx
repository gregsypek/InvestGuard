"use client";

import {
	ArrowUpDown,
	Banknote,
	BarChart3,
	ChartArea,
	Filter,
	PieChart,
	TrendingDown,
	TrendingUp,
	Wallet,
} from "lucide-react";
import { DashboardAsset, Transaction } from "@/lib/types";
import { KpiStrip, type KpiStripItem } from "@/components/shared/KpiStrip";
import { format, startOfDay, startOfYear, subMonths } from "date-fns";
import { useMemo, useState } from "react";

import { AbsoluteDailyPnLChart } from "@/components/dashboard/AbsoluteDailyPnLChart";
import AccordionInfo from "@/components/shared/AccordionInfo";
import { AlphaChart } from "@/components/alpha/AlphaChart";
import { AnimatedStat } from "@/components/shared/AnimatedStat";
import { FilterBadge } from "@/components/shared/FilterBadge";
import { MonthlyDepositsChart } from "@/components/alpha/MonthlyDepositChart";
import { SectionLayout } from "@/components/shared/SectionLayout";
import { SectionTabs } from "@/components/shared/SectionTabs";
import { cn } from "@/lib/utils";
import { getCurrencySymbol } from "@/lib/utils/format-currency";
import { prepareChartAnalytics } from "@/lib/chart-helpers";
import { useChartContext } from "@/components/providers/ChartProvider";

export type BondAnalyticsTab = "PNL" | "GROWTH" | "CASHFLOWS";
type TimeRangeMode = "1M" | "3M" | "6M" | "YTD" | "MAX";

// Structurally compatible with ReplayedSnapshot without pulling server modules into client bundles
export interface BondDailyPoint {
	date: string; // YYYY-MM-DD
	totalValue: number;
	investedValue: number;
	externalCashFlow: number;
	dailyProfit: number;
	twrIndex: number;
}

type BondAsset = DashboardAsset & { quantity?: number };

interface BondAnalyticsSectionProps {
	seriesByFilter: Record<string, BondDailyPoint[]>;
	transactions: Transaction[];
	assets: BondAsset[];
	globalTotalValue: number;
	className?: string;
}

const BOND_TIME_RANGES: TimeRangeMode[] = ["1M", "3M", "6M", "YTD", "MAX"];

const TABS = [
	{
		id: "PNL",
		icon: Banknote,
		label: "Wynik dzienny",
		shortLabel: "Wynik",
	},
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
] as const;

const isActiveAsset = (asset: BondAsset) =>
	asset.quantity === undefined || asset.quantity > 0;

function getBondSeriesPrefix(item: {
	ticker?: string | null;
	name?: string | null;
	assetName?: string | null;
}): string {
	const rawPrefix = (item.ticker ?? "").split("_")[0].trim().toUpperCase();
	const alphaPrefix = rawPrefix.match(/^[A-Z]+/)?.[0];
	if (alphaPrefix && alphaPrefix !== "UNKNOWN") return alphaPrefix;

	const labelMatch = `${item.name ?? ""} ${item.assetName ?? ""}`
		.toUpperCase()
		.match(/\b(EDO|TOS|COI|ROS|ROD|DOR|ROR|OTS)(?=\d|\b)/)?.[1];
	return labelMatch || "INNE";
}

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

export function BondAnalyticsSection({
	seriesByFilter,
	transactions,
	assets,
	globalTotalValue,
	className,
}: BondAnalyticsSectionProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const [activeTab, setActiveTab] = useState<BondAnalyticsTab>("PNL");
	const [filterMode, setFilterMode] = useState<string>("ALL");
	const [timeRange, setTimeRange] = useState<TimeRangeMode>("1M");

	const activeAssets = useMemo(() => assets.filter(isActiveAsset), [assets]);

	const availableFilterKeys = useMemo(() => {
		const keys = new Set<string>();
		for (const asset of activeAssets) {
			const prefix = getBondSeriesPrefix(asset);
			if (seriesByFilter[prefix]?.length) keys.add(prefix);
		}
		for (const tx of transactions) {
			const prefix = getBondSeriesPrefix(tx);
			if (seriesByFilter[prefix]?.length) keys.add(prefix);
		}
		return Array.from(keys).sort();
	}, [activeAssets, transactions, seriesByFilter]);

	const showPills = availableFilterKeys.length > 1;
	const effectiveFilterMode =
		showPills &&
		(filterMode === "ALL" || availableFilterKeys.includes(filterMode))
			? filterMode
			: "ALL";

	const filteredAssets = useMemo(
		() =>
			effectiveFilterMode === "ALL"
				? activeAssets
				: activeAssets.filter(
						(a) => getBondSeriesPrefix(a) === effectiveFilterMode,
					),
		[activeAssets, effectiveFilterMode],
	);

	const filteredTransactions = useMemo(
		() =>
			effectiveFilterMode === "ALL"
				? transactions
				: transactions.filter(
						(t) => getBondSeriesPrefix(t) === effectiveFilterMode,
					),
		[transactions, effectiveFilterMode],
	);

	const activeSeries = useMemo(
		() => seriesByFilter[effectiveFilterMode] ?? seriesByFilter.ALL ?? [],
		[seriesByFilter, effectiveFilterMode],
	);

	const availableRanges = useMemo<Record<TimeRangeMode, boolean>>(() => {
		const oldestDateStr = activeSeries[0]?.date ?? null;
		const today = startOfDay(new Date());
		const str1M = format(subMonths(today, 1), "yyyy-MM-dd");
		const str3M = format(subMonths(today, 3), "yyyy-MM-dd");
		const oldestYear = oldestDateStr
			? Number(oldestDateStr.slice(0, 4))
			: today.getFullYear();

		return {
			"1M": true,
			"3M": Boolean(oldestDateStr && oldestDateStr < str1M),
			"6M": Boolean(oldestDateStr && oldestDateStr < str3M),
			YTD: Boolean(
				oldestDateStr &&
				(oldestYear < today.getFullYear() || oldestDateStr < str1M),
			),
			MAX: true,
		};
	}, [activeSeries]);

	const safeTimeRange: TimeRangeMode = availableRanges[timeRange]
		? timeRange
		: "MAX";

	const handleTimeRangeChange = (range: string) => {
		const typedRange = range as TimeRangeMode;
		if (safeTimeRange === typedRange || !availableRanges[typedRange]) return;
		setTimeRange(typedRange);
	};

	const handleFilterModeChange = (mode: string) => {
		if (filterMode === mode) return;
		setFilterMode(mode);
	};

	// Filter daily bond series using YYYY-MM-DD strings to prevent local/UTC boundary shifts
	const pnlChartData = useMemo(() => {
		if (activeSeries.length === 0) return [];

		const today = startOfDay(new Date());
		let cutoffStr = "0000-01-01";
		if (safeTimeRange === "1M") {
			cutoffStr = format(subMonths(today, 1), "yyyy-MM-dd");
		} else if (safeTimeRange === "3M") {
			cutoffStr = format(subMonths(today, 3), "yyyy-MM-dd");
		} else if (safeTimeRange === "6M") {
			cutoffStr = format(subMonths(today, 6), "yyyy-MM-dd");
		} else if (safeTimeRange === "YTD") {
			cutoffStr = format(startOfYear(today), "yyyy-MM-dd");
		}

		return activeSeries
			.filter((point) => point.date >= cutoffStr)
			.map((point) => ({
				date: point.date,
				totalPortfolioValue: point.totalValue,
				netCashFlow: point.externalCashFlow,
				exactChangePLN: point.dailyProfit,
			}));
	}, [activeSeries, safeTimeRange]);

	// Keep monthly growth and cashflows aligned with existing AlphaChart & MonthlyDepositsChart contracts
	const { areaPoints, barPoints } = useMemo(() => {
		if (filteredTransactions.length === 0) {
			return { areaPoints: [], barPoints: [] };
		}

		const totalInvested = filteredAssets.reduce(
			(sum, a) => sum + Number(a.investedCapital),
			0,
		);
		const totalValue = filteredAssets.reduce(
			(sum, a) => sum + Number(a.currentValue),
			0,
		);
		const currentRoiFactor = totalInvested > 0 ? totalValue / totalInvested : 1;

		return prepareChartAnalytics(filteredTransactions, currentRoiFactor);
	}, [filteredTransactions, filteredAssets]);

	const scopeMetrics = useMemo(() => {
		const currentValue = filteredAssets.reduce(
			(sum, a) => sum + Number(a.currentValue),
			0,
		);
		const invested = filteredAssets.reduce(
			(sum, a) => sum + Number(a.investedCapital),
			0,
		);
		const rawUnrealized = currentValue - invested;
		const unrealizedProfitPLN =
			Math.abs(rawUnrealized) < 0.5 ? 0 : rawUnrealized;

		// Summing dailyProfit across the replayed series equals exact realized + unrealized profit
		const rawLifetimeProfit = activeSeries.reduce(
			(sum, p) => sum + p.dailyProfit,
			0,
		);
		const lifetimeProfitPLN =
			Math.abs(rawLifetimeProfit) < 0.5 ? 0 : rawLifetimeProfit;

		const hasAssets = filteredAssets.length > 0;
		const displayProfitPLN = hasAssets
			? unrealizedProfitPLN
			: lifetimeProfitPLN;
		const profitPct =
			hasAssets && invested > 0 ? (unrealizedProfitPLN / invested) * 100 : null;
		const hasSeparateRealized =
			hasAssets && Math.abs(lifetimeProfitPLN - unrealizedProfitPLN) >= 1;
		const sharePct =
			globalTotalValue > 0 ? (currentValue / globalTotalValue) * 100 : 0;

		return {
			hasAssets,
			hasHistory: activeSeries.length > 0,
			currentValue,
			invested,
			displayProfitPLN,
			lifetimeProfitPLN,
			hasSeparateRealized,
			profitPct,
			sharePct,
		};
	}, [filteredAssets, activeSeries, globalTotalValue]);

	const scopeLabel =
		effectiveFilterMode === "ALL" ? "Całość" : effectiveFilterMode;

	const profitCaption = !scopeMetrics.hasHistory
		? "Brak historii obligacji"
		: !scopeMetrics.hasAssets
			? "Po wykupie wszystkich transz"
			: scopeMetrics.hasSeparateRealized
				? `Łącznie z wykupami: ${formatAmount(scopeMetrics.lifetimeProfitPLN, convertPLN, true)} ${currencySymbol}`
				: scopeMetrics.profitPct !== null
					? `ROI: ${scopeMetrics.profitPct >= 0 ? "+" : "\u2212"}${Math.abs(scopeMetrics.profitPct).toFixed(2).replace(".", ",")}%`
					: "Brak bazy kosztowej";

	const kpiItems: KpiStripItem[] = [
		{
			key: "value",
			label: "Wartość obligacji",
			icon: Wallet,
			value: (
				<AnimatedStat
					animationKey={`bonds-value-${effectiveFilterMode}`}
					unitKey={currencySymbol}
					sensitive={true}
					maskText="••• •••"
				>
					{formatAmount(scopeMetrics.currentValue, convertPLN)}
				</AnimatedStat>
			),
			unit: currencySymbol,
			caption: `Zakres: ${scopeLabel}`,
			tone: "neutral",
		},
		{
			key: "invested",
			label: "Kapitał pracujący",
			icon: BarChart3,
			value: scopeMetrics.hasAssets ? (
				<AnimatedStat
					animationKey={`bonds-invested-${effectiveFilterMode}`}
					unitKey={currencySymbol}
					sensitive={true}
					maskText="••• •••"
				>
					{formatAmount(scopeMetrics.invested, convertPLN)}
				</AnimatedStat>
			) : (
				"—"
			),
			unit: scopeMetrics.hasAssets ? currencySymbol : undefined,
			caption: scopeMetrics.hasAssets
				? "Aktywne transze obligacji"
				: "Brak aktywnych transz",
			tone: scopeMetrics.hasAssets ? "neutral" : "muted",
		},
		{
			key: "profit",
			label: scopeMetrics.hasAssets
				? "Wynik niezrealizowany"
				: "Wynik zrealizowany",
			icon:
				scopeMetrics.hasHistory && scopeMetrics.displayProfitPLN < 0
					? TrendingDown
					: TrendingUp,
			value: scopeMetrics.hasHistory ? (
				<AnimatedStat
					animationKey={`bonds-profit-${effectiveFilterMode}`}
					unitKey={currencySymbol}
					sensitive={true}
					maskText="••• •••"
				>
					{formatAmount(scopeMetrics.displayProfitPLN, convertPLN, true)}
				</AnimatedStat>
			) : (
				"—"
			),
			unit: scopeMetrics.hasHistory ? currencySymbol : undefined,
			caption: profitCaption,
			tone: !scopeMetrics.hasHistory
				? "muted"
				: scopeMetrics.displayProfitPLN >= 0
					? "positive"
					: "negative",
		},
		{
			key: "share",
			label: "Udział w całości",
			icon: PieChart,
			value: `${scopeMetrics.sharePct.toFixed(1).replace(".", ",")}%`,
			caption: `${filteredAssets.length} / ${activeAssets.length} transz`,
			tone: "neutral",
		},
	];

	const kpiStrip = <KpiStrip items={kpiItems} columns={4} />;

	const contextCaption =
		activeTab === "PNL"
			? `Zakres czasu: ${safeTimeRange}`
			: "Cała historia miesięczna";

	return (
		<div className={cn("w-full", className)}>
			<SectionLayout
				title="Analityka Obligacji"
				titleIcon={ChartArea}
				subtitle={`Wynik dzienny, wzrost i przepływy · Zakres: ${scopeLabel}`}
				description="Śledź dzienne naliczanie odsetek, skutki przedterminowych wykupów, trend wartości oraz historię zakupów i wykupów obligacji."
			>
				<div className="space-y-4">
					<div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
						<SectionTabs
							tabs={TABS}
							value={activeTab}
							onChange={setActiveTab}
							ariaLabel="Moduły analityczne Obligacji"
							panelIdPrefix="bonds-panel"
						/>
						<span className="hidden sm:inline-flex items-center text-[10px] font-bold uppercase tracking-wider text-t-text-tertiary">
							{contextCaption}
						</span>
					</div>

					{kpiStrip}

					{showPills && (
						<div className="flex flex-wrap items-center justify-end gap-2 py-0.5">
							<span className="hidden sm:flex text-[10px] font-bold text-t-text-tertiary uppercase tracking-wider mr-1 items-center gap-1.5">
								<Filter className="w-3.5 h-3.5" /> Serie:
							</span>
							<FilterBadge
								id="ALL"
								label="Całość"
								isSelected={effectiveFilterMode === "ALL"}
								onToggle={handleFilterModeChange}
							/>
							{availableFilterKeys.map((seriesPrefix) => (
								<FilterBadge
									key={seriesPrefix}
									id={seriesPrefix}
									label={seriesPrefix}
									isSelected={effectiveFilterMode === seriesPrefix}
									onToggle={handleFilterModeChange}
								/>
							))}
						</div>
					)}

					<div
						key={activeTab}
						id={`bonds-panel-${activeTab}`}
						role="tabpanel"
						className="flex flex-col gap-4 animate-in fade-in duration-200 w-full"
					>
						{activeTab === "PNL" && (
							<>
								{pnlChartData.length > 0 ? (
									<div className="relative h-[460px] sm:h-[520px] w-full flex flex-col">
										<AbsoluteDailyPnLChart
											data={pnlChartData}
											activeRange={safeTimeRange}
											onRangeChange={handleTimeRangeChange}
											timeRanges={BOND_TIME_RANGES}
											isRangeDisabled={(range) =>
												!availableRanges[range as TimeRangeMode]
											}
											expandedHeaderExtra={kpiStrip}
										/>
									</div>
								) : (
									<div className="w-full rounded-2xl border border-t-border bg-t-bg-panel p-12 flex flex-col items-center justify-center text-center space-y-2">
										<p className="text-sm font-semibold text-t-text-primary">
											Brak danych do wyliczenia dziennego wyniku
										</p>
										<p className="text-xs text-t-text-tertiary max-w-md">
											Dodaj transzę obligacji lub zaimportuj historię zakupów,
											aby zobaczyć dzienne naliczanie odsetek.
										</p>
									</div>
								)}
								<AccordionInfo title="Jak obliczany jest wynik dzienny obligacji?">
									<div className="space-y-1.5">
										<p>
											Wykres odtwarza historię każdej transzy dzień po dniu na
											podstawie oprocentowania, indeksacji inflacyjnej i dat
											transakcji — bez sztucznego uśredniania zysku na wszystkie
											dni.
										</p>
										<p>
											W dniu wykupu lub sprzedaży uwzględniana jest różnica
											między wypłaconą kwotą a bieżącą wyceną transzy (np.
											opłata za przedterminowy wykup), dzięki czemu wcześniej
											naliczone odsetki nie znikają z historii wyniku.
										</p>
									</div>
								</AccordionInfo>
							</>
						)}

						{activeTab === "GROWTH" && (
							<>
								{areaPoints.length > 0 ? (
									<div className="relative h-[460px] sm:h-[520px] w-full flex flex-col">
										<AlphaChart
											data={areaPoints}
											isEstimatedReturn={true}
											expandedHeaderExtra={kpiStrip}
										/>
									</div>
								) : (
									<div className="w-full rounded-2xl border border-t-border bg-t-bg-panel p-12 flex flex-col items-center justify-center text-center space-y-2">
										<p className="text-sm font-semibold text-t-text-primary">
											Brak historii transakcji dla wybranego filtra
										</p>
										<p className="text-xs text-t-text-tertiary max-w-md">
											Zmień filtr serii lub dodaj transakcje, aby wyświetlić
											krzywą wzrostu kapitału.
										</p>
									</div>
								)}
								<AccordionInfo title="Jak czytać wykres wzrostu obligacji?">
									<p>
										Zestawia szacowaną trajektorię wartości z łącznym wkładem w
										ujęciu miesięcznym dla wybranego zakresu serii obligacji.
									</p>
								</AccordionInfo>
							</>
						)}

						{activeTab === "CASHFLOWS" && (
							<>
								{barPoints.length > 0 ? (
									<div className="relative h-[460px] sm:h-[520px] w-full flex flex-col">
										<MonthlyDepositsChart
											data={barPoints}
											expandedHeaderExtra={kpiStrip}
										/>
									</div>
								) : (
									<div className="w-full rounded-2xl border border-t-border bg-t-bg-panel p-12 flex flex-col items-center justify-center text-center space-y-2">
										<p className="text-sm font-semibold text-t-text-primary">
											Brak przepływów dla wybranego filtra
										</p>
										<p className="text-xs text-t-text-tertiary max-w-md">
											Zmień filtr serii lub zarejestruj zakup / wykup obligacji.
										</p>
									</div>
								)}
								<AccordionInfo title="Jak czytać wykres przepływów obligacji?">
									<p>
										Pokazuje miesięczne zakupy i wykupy obligacji z bazy
										transakcji dla wybranego filtra serii.
									</p>
								</AccordionInfo>
							</>
						)}
					</div>
				</div>
			</SectionLayout>
		</div>
	);
}
