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
import { startOfDay, startOfYear, subMonths } from "date-fns";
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

export type AlphaAnalyticsTab = "PNL" | "GROWTH" | "CASHFLOWS";
type TimeRangeMode = "1M" | "3M" | "6M" | "YTD" | "MAX";
type FilterMode = "ALL" | "STOCKS" | "CRYPTO";

interface MinimalSnapshot {
	date: string;
	globalTotalValue: number;
	globalChangePLN: number;
}

// Extend DashboardAsset with optional quantity for active-position filtering
type AlphaAsset = DashboardAsset & { quantity?: number };

interface AlphaAnalyticsSectionProps {
	snapshotsData: MinimalSnapshot[];
	transactions: Transaction[];
	assets: AlphaAsset[];
	globalTotalValue: number;
	className?: string;
}

const ALPHA_TIME_RANGES: TimeRangeMode[] = ["1M", "3M", "6M", "YTD", "MAX"];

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

const FILTER_LABELS: Record<FilterMode, string> = {
	ALL: "Całość",
	STOCKS: "Akcje",
	CRYPTO: "Krypto",
};

const isCrypto = (item: { category?: string }) => item.category === "CRYPTO";
const isBooster = (item: { category?: string }) => item.category === "BOOSTER";
const isActiveAsset = (asset: AlphaAsset) =>
	asset.quantity === undefined || asset.quantity > 0;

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

export function AlphaAnalyticsSection({
	snapshotsData,
	transactions,
	assets,
	globalTotalValue,
	className,
}: AlphaAnalyticsSectionProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const [activeTab, setActiveTab] = useState<AlphaAnalyticsTab>("PNL");
	const [filterMode, setFilterMode] = useState<FilterMode>("ALL");
	const [timeRange, setTimeRange] = useState<TimeRangeMode>("1M");

	const activeAssets = useMemo(() => assets.filter(isActiveAsset), [assets]);

	const hasCrypto = activeAssets.some(isCrypto);
	const hasStocks = activeAssets.some(isBooster);
	const showPills = hasCrypto && hasStocks;
	const effectiveFilterMode: FilterMode = showPills ? filterMode : "ALL";

	const filteredAssets = useMemo(
		() =>
			activeAssets.filter((a) =>
				effectiveFilterMode === "ALL"
					? true
					: effectiveFilterMode === "CRYPTO"
						? isCrypto(a)
						: isBooster(a),
			),
		[activeAssets, effectiveFilterMode],
	);

	const filteredTransactions = useMemo(
		() =>
			transactions.filter((t) =>
				effectiveFilterMode === "ALL"
					? true
					: effectiveFilterMode === "CRYPTO"
						? isCrypto(t)
						: isBooster(t),
			),
		[transactions, effectiveFilterMode],
	);

	const oldestSnapshotDate = useMemo(() => {
		if (!snapshotsData || snapshotsData.length === 0) return new Date();
		return new Date(snapshotsData[0].date);
	}, [snapshotsData]);

	const availableRanges = useMemo<Record<TimeRangeMode, boolean>>(() => {
		const today = startOfDay(new Date());
		const date1M = subMonths(today, 1);
		const date3M = subMonths(today, 3);

		return {
			"1M": true,
			"3M": oldestSnapshotDate < date1M,
			"6M": oldestSnapshotDate < date3M,
			YTD:
				oldestSnapshotDate.getFullYear() < today.getFullYear() ||
				oldestSnapshotDate < date1M,
			MAX: true,
		};
	}, [oldestSnapshotDate]);

	const handleTimeRangeChange = (range: string) => {
		const typedRange = range as TimeRangeMode;
		if (timeRange === typedRange || !availableRanges[typedRange]) return;
		setTimeRange(typedRange);
	};

	const handleFilterModeChange = (mode: string) => {
		const typedMode = mode as FilterMode;
		if (filterMode === typedMode) return;
		setFilterMode(typedMode);
	};

	// Build hybrid daily PnL timeline scaled to the active Alpha segment
	const pnlChartData = useMemo(() => {
		if (filteredAssets.length === 0 || snapshotsData.length === 0) return [];

		const currentLiveValue = filteredAssets.reduce(
			(sum, a) => sum + Number(a.currentValue),
			0,
		);
		const totalInvested = filteredAssets.reduce(
			(sum, a) => sum + Number(a.investedCapital),
			0,
		);
		const targetTotalPnL = currentLiveValue - totalInvested;

		const cashFlowsByDate: Record<string, number> = {};
		filteredTransactions.forEach((tx) => {
			const dateStr = new Date(tx.executedAt).toISOString().split("T")[0];
			if (!cashFlowsByDate[dateStr]) cashFlowsByDate[dateStr] = 0;
			if (tx.type === "BUY" || tx.type === "DEPOSIT") {
				cashFlowsByDate[dateStr] += Math.abs(tx.executedValue);
			}
			if (tx.type === "SELL") {
				cashFlowsByDate[dateStr] -= Math.abs(tx.executedValue);
			}
		});

		const firstSnapDateStr = snapshotsData[0].date.split("T")[0];
		let initialCapitalBeforeSnapshots = 0;
		Object.keys(cashFlowsByDate).forEach((dateStr) => {
			if (dateStr < firstSnapDateStr) {
				initialCapitalBeforeSnapshots += cashFlowsByDate[dateStr];
			}
		});

		let sumEstimatedPnL = 0;
		let runningInvestedForEstimation = initialCapitalBeforeSnapshots;
		let activeDaysCount = 0;

		const lastGlobalTotal =
			snapshotsData[snapshotsData.length - 1]?.globalTotalValue || 0;
		const alphaRatio =
			lastGlobalTotal > 0 ? currentLiveValue / lastGlobalTotal : 0;

		const preliminaryTimeline = snapshotsData.map((snap) => {
			const dateStr = snap.date.split("T")[0];
			const cf = cashFlowsByDate[dateStr] || 0;
			runningInvestedForEstimation += cf;

			const isTransactionDay = Math.abs(cf) > 10;
			const estimatedPnL =
				runningInvestedForEstimation > 0 && !isTransactionDay
					? snap.globalChangePLN * alphaRatio
					: 0;

			if (runningInvestedForEstimation > 0) {
				sumEstimatedPnL += estimatedPnL;
				activeDaysCount++;
			}

			return {
				date: dateStr,
				cf,
				estimatedPnL,
				isActive: runningInvestedForEstimation > 0,
			};
		});

		const pnlDifference = targetTotalPnL - sumEstimatedPnL;
		const dailyCorrection =
			activeDaysCount > 0 ? pnlDifference / activeDaysCount : 0;

		const timeline: Array<{
			date: string;
			totalPortfolioValue: number;
			netCashFlow: number;
			exactChangePLN: number;
		}> = [];
		let runningValue = initialCapitalBeforeSnapshots;

		preliminaryTimeline.forEach((day) => {
			const finalDailyPnL = day.isActive
				? day.estimatedPnL + dailyCorrection
				: 0;
			runningValue += day.cf + finalDailyPnL;

			timeline.push({
				date: day.date,
				totalPortfolioValue: runningValue,
				netCashFlow: day.cf,
				exactChangePLN: finalDailyPnL,
			});
		});

		if (timeline.length > 0) {
			timeline[timeline.length - 1].totalPortfolioValue = currentLiveValue;
		}

		const today = startOfDay(new Date());
		let cutoff = new Date(0);
		if (timeRange === "1M") cutoff = subMonths(today, 1);
		else if (timeRange === "3M") cutoff = subMonths(today, 3);
		else if (timeRange === "6M") cutoff = subMonths(today, 6);
		else if (timeRange === "YTD") cutoff = startOfYear(today);

		return timeline.filter((t) => new Date(t.date) >= cutoff);
	}, [filteredAssets, filteredTransactions, snapshotsData, timeRange]);

	// Build monthly growth and cashflow analytics for the shared Alpha filter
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
		const rawProfit = currentValue - invested;
		const profitPLN = Math.abs(rawProfit) < 0.5 ? 0 : rawProfit;
		const profitPct = invested > 0 ? (profitPLN / invested) * 100 : null;
		const sharePct =
			globalTotalValue > 0 ? (currentValue / globalTotalValue) * 100 : 0;

		return {
			hasAssets: filteredAssets.length > 0,
			currentValue,
			invested,
			profitPLN,
			profitPct,
			sharePct,
		};
	}, [filteredAssets, globalTotalValue]);

	const scopeLabel = FILTER_LABELS[effectiveFilterMode];

	const kpiItems: KpiStripItem[] = [
		{
			key: "value",
			label: "Wartość zakresu",
			icon: Wallet,
			value: (
				<AnimatedStat
					animationKey={`alpha-value-${effectiveFilterMode}`}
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
			label: "Kapitał zainwestowany",
			icon: BarChart3,
			value: scopeMetrics.hasAssets ? (
				<AnimatedStat
					animationKey={`alpha-invested-${effectiveFilterMode}`}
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
				? "Aktywne pozycje Alpha"
				: "Brak aktywnych pozycji",
			tone: scopeMetrics.hasAssets ? "neutral" : "muted",
		},
		{
			key: "profit",
			label: "Wynik niezrealizowany",
			icon:
				scopeMetrics.hasAssets && scopeMetrics.profitPLN < 0
					? TrendingDown
					: TrendingUp,
			value: scopeMetrics.hasAssets ? (
				<AnimatedStat
					animationKey={`alpha-profit-${effectiveFilterMode}`}
					unitKey={currencySymbol}
					sensitive={true}
					maskText="••• •••"
				>
					{formatAmount(scopeMetrics.profitPLN, convertPLN, true)}
				</AnimatedStat>
			) : (
				"—"
			),
			unit: scopeMetrics.hasAssets ? currencySymbol : undefined,
			caption:
				scopeMetrics.profitPct !== null
					? `ROI: ${scopeMetrics.profitPct >= 0 ? "+" : "\u2212"}${Math.abs(scopeMetrics.profitPct).toFixed(2).replace(".", ",")}%`
					: "Brak bazy kosztowej",
			tone: !scopeMetrics.hasAssets
				? "muted"
				: scopeMetrics.profitPLN >= 0
					? "positive"
					: "negative",
		},
		{
			key: "share",
			label: "Udział w całości",
			icon: PieChart,
			value: `${scopeMetrics.sharePct.toFixed(1).replace(".", ",")}%`,
			caption: `${filteredAssets.length} / ${activeAssets.length} pozycji`,
			tone: "neutral",
		},
	];

	const kpiStrip = <KpiStrip items={kpiItems} columns={4} />;

	const contextCaption =
		activeTab === "PNL"
			? `Zakres czasu: ${timeRange}`
			: "Cała historia miesięczna";

	return (
		<div className={cn("w-full", className)}>
			<SectionLayout
				title="Analityka Wyników Alpha"
				titleIcon={ChartArea}
				subtitle={`Wynik dzienny, wzrost i przepływy · Zakres: ${scopeLabel}`}
				description="Śledź dzienny wynik rynkowy, trend wzrostu kapitału oraz historię wpłat dla kapitału podwyższonego ryzyka (Booster i Krypto)."
			>
				<div className="space-y-4">
					{/* Control bar: segmented tabs + quiet context label */}
					<div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
						<SectionTabs
							tabs={TABS}
							value={activeTab}
							onChange={setActiveTab}
							ariaLabel="Moduły analityczne Alpha"
							panelIdPrefix="alpha-panel"
						/>
						<span className="hidden sm:inline-flex items-center text-[10px] font-bold uppercase tracking-wider text-t-text-tertiary">
							{contextCaption}
						</span>
					</div>

					{/* Normal-view KPI strip (also passed into ChartCardLayout for fullscreen & PNG) */}
					{kpiStrip}

					{/* Shared class filter pills across all 3 tabs */}
					{showPills && (
						<div className="flex flex-wrap items-center justify-end gap-2 py-0.5">
							<span className="hidden sm:flex text-[10px] font-bold text-t-text-tertiary uppercase tracking-wider mr-1 items-center gap-1.5">
								<Filter className="w-3.5 h-3.5" /> Aktywa:
							</span>
							<FilterBadge
								id="ALL"
								label="Całość"
								isSelected={effectiveFilterMode === "ALL"}
								onToggle={handleFilterModeChange}
							/>
							<FilterBadge
								id="STOCKS"
								label="Akcje"
								isSelected={effectiveFilterMode === "STOCKS"}
								onToggle={handleFilterModeChange}
							/>
							<FilterBadge
								id="CRYPTO"
								label="Krypto"
								isSelected={effectiveFilterMode === "CRYPTO"}
								onToggle={handleFilterModeChange}
							/>
						</div>
					)}

					{/* Active panel */}
					<div
						key={activeTab}
						id={`alpha-panel-${activeTab}`}
						role="tabpanel"
						className="flex flex-col gap-4 animate-in fade-in duration-200 w-full"
					>
						{activeTab === "PNL" && (
							<>
								{pnlChartData.length > 0 ? (
									<div className="relative h-[460px] sm:h-[520px] w-full flex flex-col">
										<AbsoluteDailyPnLChart
											data={pnlChartData}
											activeRange={timeRange}
											onRangeChange={handleTimeRangeChange}
											timeRanges={ALPHA_TIME_RANGES}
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
											Dodaj aktywa lub poczekaj na kolejne dzienne zrzuty
											portfela, aby zobaczyć wykres nominalnego wyniku.
										</p>
									</div>
								)}
								<AccordionInfo title="Jak obliczany jest wynik dzienny Alpha?">
									<div className="space-y-1.5">
										<p>
											Wartość wyliczana jest hybrydowo na podstawie dziennych
											zrzutów całego portfela przeskalowanych o udział segmentu
											Alpha.
										</p>
										<p>
											Dni z przepływem gotówki przekraczającym{" "}
											<strong>10 PLN</strong> są neutralizowane (wynik 0), aby
											wpłaty i wypłaty nie generowały sztucznych skoków, a
											różnica względem bieżącego wyniku jest rozkładana
											równomiernie na aktywne dni.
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
											Zmień filtr klas aktywów lub dodaj transakcje, aby
											wyświetlić krzywą wzrostu kapitału.
										</p>
									</div>
								)}
								<AccordionInfo title="Jak czytać wykres wzrostu Alpha?">
									<p>
										Wykres zestawia szacowany wzrost kapitału z łączną kwotą
										wpłat dla wybranych klas Alpha (<strong>Booster</strong> i{" "}
										<strong>Krypto</strong>). Przy krótkiej historii transakcji
										linia trendu zacznie się budować po kolejnych miesiącach
										notowań.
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
											Zmień filtr klas aktywów lub zarejestruj transakcje kupna
											i sprzedaży dla segmentu Alpha.
										</p>
									</div>
								)}
								<AccordionInfo title="Jak czytać wykres przepływów Alpha?">
									<p>
										Pokazuje miesięczne wpłaty i wypłaty zewnętrzne dla
										wybranych klas Alpha z pominięciem wewnętrznych rotacji w
										ramach tego samego miesiąca.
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
