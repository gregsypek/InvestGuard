"use client";

import {
	Activity,
	Banknote,
	CalendarDays,
	CalendarRange,
	Gauge,
	Globe,
	LineChart,
	Loader2,
	TrendingUp,
	WalletCards,
} from "lucide-react";
import { GLOBAL_INDICES, inferCurrencyFromTicker } from "@/lib/market-symbols";
import {
	MarketRadarItem,
	MarketRadarSection,
} from "./dashboard/MarketRadarSection";
import { SimulatedSnapshot, useDashboardData } from "./ui/useDashboardData";
import { cn, getStockLogo } from "@/lib/utils";
import { differenceInMinutes, format } from "date-fns";
import { useEffect, useMemo, useState } from "react";

import { AbsoluteDailyPnLChart } from "./dashboard/AbsoluteDailyPnLChart";
import AccordionInfo from "./shared/AccordionInfo";
import { DashboardHelpAndPlans } from "./dashboard/DashboardHelpAndPlans";
import { GlobalDashboardHeader } from "./dashboard/GlobalDashboardHeader";
import { PortfolioBenchmarkChart } from "./dashboard/PortfolioBenchmarkChart";
import { PortfolioChart } from "./dashboard/PortfolioChart";
import { PortfolioWithAssets } from "@/lib/types";
import { PortfoliosComparisonChart } from "./dashboard/PortfoliosComparisonChart";
import { SectionLayout } from "./shared/SectionLayout";
import { StrategyAllocationSection } from "./dashboard/StrategyAllocationSection";
import { getCurrencySymbol } from "@/lib/utils/format-currency";
import { pl } from "date-fns/locale";
import { refreshAllUserPortfolios } from "@/lib/actions/refresh-prices";
import { toast } from "sonner";
import { useChartContext } from "./providers/ChartProvider";

const MS_PER_DAY = 86_400_000;

function parseIsoDayUtcMs(dateStr: string): number {
	const trimmed = dateStr.trim();
	if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
		return Date.parse(`${trimmed}T00:00:00.000Z`);
	}
	return Date.parse(trimmed);
}

// Derive a human-readable Polish span label from sorted YYYY-MM-DD date keys
function getHistorySpanLabel(sortedDates: string[]): string | undefined {
	if (sortedDates.length < 2) return undefined;
	const firstMs = parseIsoDayUtcMs(sortedDates[0]);
	const lastMs = parseIsoDayUtcMs(sortedDates[sortedDates.length - 1]);
	if (!Number.isFinite(firstMs) || !Number.isFinite(lastMs)) return undefined;

	const days = Math.max(0, Math.round((lastMs - firstMs) / MS_PER_DAY));
	if (days >= 1750) return "5L";
	if (days >= 1400) return "4L";
	if (days >= 1050) return "3L";
	if (days >= 690) return "2L";
	if (days >= 330) return "1R";
	if (days >= 165) return "6M";
	if (days >= 80) return "3M";
	if (days >= 25) return "1M";
	if (days >= 5) return "1T";
	return `${Math.max(1, days)}D`;
}

interface UserDashboardProps {
	portfolios: PortfolioWithAssets[];
	snapshots: SimulatedSnapshot[];
	realSnapshots?: SimulatedSnapshot[];
	userIndices?: string[];
	indexQuotes?: Record<string, number>;
	lastUpdated?: string | null;
	currentRange?: string;
	indexQuotesHistory?: Record<string, Record<string, number>>;
	// PLN-converted index history reserved strictly for the Benchmark tab
	indexQuotesHistoryPln?: Record<string, Record<string, number>>;
	role?: string;
}

export function UserDashboard(props: UserDashboardProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const {
		chartMode,
		setChartMode,
		selectedIds,
		activeRange,
		togglePortfolio,
		handleRangeChange,
		isRangeDisabled,
		filteredTransactions,
		totalInvested,
		totalCurrent,
		totalPnL,
		totalPnLPct,
		observedAssets,
		portfolioChartData,
		absoluteChartData,
		benchmarkChartData,
		portfoliosComparisonData,
		performanceMetrics,
		isPending,
		benchmarkSumIds,
		setBenchmarkSumIds,
		effectiveBenchmarkSumIds,
	} = useDashboardData(props);

	const [itemsPerPage, setItemsPerPage] = useState(3);
	const [isRefreshing, setIsRefreshing] = useState(false);
	const isPremium = props.role === "ADMIN" || props.role === "SUBSCRIBER";

	// Taby analityczne
	const [activeChartTab, setActiveChartTab] = useState<
		"PORTFOLIO" | "DAILY_PNL" | "COMPARISON" | "BENCHMARK"
	>("DAILY_PNL");

	const CHART_TABS = [
		{ id: "DAILY_PNL", icon: Banknote, label: "Wynik Dzienny" },
		{ id: "PORTFOLIO", icon: LineChart, label: "Wartość Kapitału" },
		{ id: "COMPARISON", icon: WalletCards, label: "Strategie" },
		{ id: "BENCHMARK", icon: Globe, label: "Rynek" },
	] as const;

	// Reusable loading overlay matching the DashboardAnalytics pattern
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

	// 🚀 Sprawdzamy, czy giełda w USA (NYSE/NASDAQ) otworzyła się dzisiaj (start: 15:30 CET / 14:30 UTC)
	const isUSMarketOpenToday = useMemo(() => {
		const now = new Date();
		const utcHours = now.getUTCHours();
		const utcMinutes = now.getUTCMinutes();
		// 14:30 UTC = 15:30 CET
		return utcHours > 14 || (utcHours === 14 && utcMinutes >= 30);
	}, []);

	// 🚀 Przetwarzamy aktywa: jeśli giełda USA jeszcze nie ruszyła, dzisiejsza zmiana = 0%
	const processedAssets = useMemo(() => {
		return observedAssets.map((asset) => {
			const ticker = (asset.ticker || "").toUpperCase();
			const isUS =
				ticker.endsWith(".US") ||
				(!ticker.includes(".") &&
					!ticker.startsWith("^") &&
					!["BTC", "GOLD", "WIG20", "DAX"].includes(ticker));

			const dailyChange =
				isUS && !isUSMarketOpenToday ? 0 : asset.dailyChange || 0;

			return {
				...asset,
				dailyChange,
				isPendingSession: isUS && !isUSMarketOpenToday,
			};
		});
	}, [observedAssets, isUSMarketOpenToday]);

	const radarTotal = processedAssets.length;
	const radarAdvancing = processedAssets.filter(
		(a) => a.dailyChange > 0,
	).length;
	const radarDeclining = processedAssets.filter(
		(a) => a.dailyChange < 0,
	).length;
	const radarSorted = [...processedAssets].sort(
		(a, b) => b.dailyChange - a.dailyChange,
	);
	const radarBest = radarSorted[0];
	const radarWorst = radarSorted[radarSorted.length - 1];

	const handleGlobalRefresh = async () => {
		setIsRefreshing(true);
		try {
			const result = await refreshAllUserPortfolios();
			if (result.success) {
				toast.success(result.success);
				if (!isPremium) {
					toast.info(
						"Pamiętaj: Aktualizacja na koncie darmowym działa raz na 6h.",
					);
				}
				if (result.skippedPortfolios && result.skippedPortfolios > 0) {
					toast.info(
						`Pominięto portfele z aktywnym limitem 6h: ${result.skippedPortfolios}.`,
					);
				}
				if (result.failedSymbols && result.failedSymbols.length > 0) {
					toast.warning(
						`Nie udało się odświeżyć: ${result.failedSymbols.join(", ")}.`,
					);
				}
			} else {
				toast.error(result.error || "Wykorzystano limit lub wystąpił błąd.");
			}
		} catch {
			toast.error("Wystąpił problem z połączeniem.");
		} finally {
			setIsRefreshing(false);
		}
	};

	useEffect(() => {
		const handleResize = () =>
			setItemsPerPage(window.innerWidth >= 1028 ? 6 : 3);
		handleResize();
		window.addEventListener("resize", handleResize);
		return () => window.removeEventListener("resize", handleResize);
	}, []);

	const isRateLimited =
		!isPremium && props.lastUpdated
			? differenceInMinutes(new Date(), new Date(props.lastUpdated)) < 6 * 60
			: false;

	const selectedPortfolioNames = useMemo(() => {
		if (selectedIds.includes("ALL") || selectedIds.length === 0)
			return "Wszystkie portfele";
		return props.portfolios
			.filter((p) => selectedIds.includes(p.id))
			.map((p) => p.name)
			.join(", ");
	}, [selectedIds, props.portfolios]);

	const chartSubtitle = `Zakres: ${activeRange} • ${selectedPortfolioNames} • Oś Y przedstawia wynik w ${currencySymbol}`;

	let tooltipText = "Odśwież wyceny";
	if (isPremium) tooltipText += " (Brak limitu)";
	else if (isRateLimited) tooltipText += " (Dostępne za kilka godzin)";
	else tooltipText += " (Limit: 1x na 6h)";

	// Determine whether the latest quote is from today's session or an earlier trading day (e.g., Friday)
	const todayWarsaw = new Date().toLocaleDateString("sv-SE", {
		timeZone: "Europe/Warsaw",
	});

	const getSessionHorizonLabel = (
		latestDateStr?: string,
		isCrypto247?: boolean,
	) => {
		if (isCrypto247) return "24h";
		if (!latestDateStr) return null;
		if (latestDateStr >= todayWarsaw) return "Dziś";

		const parsed = new Date(`${latestDateStr}T12:00:00`);
		if (isNaN(parsed.getTime())) return latestDateStr;
		return format(parsed, "EEEEEE, d MMM", { locale: pl });
	};

	// Derive hero sparkline values from the same series feeding PortfolioChart
	const sparklineData = useMemo(() => {
		return (
			(portfolioChartData ?? [])
				// Replace `point.value` with the actual value field shown by TS autocomplete
				// (avoid a normalized percentage field if you want the raw capital curve)
				.map((point) => Number(point.value))
				.filter((v) => Number.isFinite(v))
		);
	}, [portfolioChartData]);

	// Normalize global indices for MarketRadarSection
	const radarIndices: MarketRadarItem[] = (props.userIndices ?? []).map(
		(indexId) => {
			const historyObject = props.indexQuotesHistory?.[indexId] || {};
			const sortedDates = Object.keys(historyObject).sort();
			const historyArray = sortedDates.map((dateKey) => historyObject[dateKey]);
			const latestDateStr =
				sortedDates.length > 0
					? sortedDates[sortedDates.length - 1]
					: undefined;
			const latestPrice =
				historyArray.length > 0 ? historyArray[historyArray.length - 1] : null;

			return {
				id: indexId,
				name: GLOBAL_INDICES[indexId]?.name || indexId,
				ticker: indexId,
				change: props.indexQuotes?.[indexId] || 0,
				price: latestPrice,
				currency: GLOBAL_INDICES[indexId]?.currency || "USD",
				sessionLabel: getSessionHorizonLabel(latestDateStr, indexId === "BTC"),
				sparklineRangeLabel: getHistorySpanLabel(sortedDates),
				historyData: historyArray,
				chartData: sortedDates.map((date) => ({
					date,
					value: historyObject[date],
				})),
				logo: getStockLogo(indexId),
			};
		},
	);

	// Normalize observed portfolio assets for MarketRadarSection
	const radarAssets: MarketRadarItem[] =
		observedAssets.length > 0
			? processedAssets.map((asset) => {
					const historyObject =
						props.indexQuotesHistory?.[asset.ticker || ""] || {};
					const sortedDates = Object.keys(historyObject).sort();
					const slicedDates = sortedDates.slice(-30);
					const slicedHistory = slicedDates.map(
						(dateKey) => historyObject[dateKey],
					);
					const latestDateStr =
						sortedDates.length > 0
							? sortedDates[sortedDates.length - 1]
							: asset.updatedAt
								? new Date(asset.updatedAt).toLocaleDateString("sv-SE", {
										timeZone: "Europe/Warsaw",
									})
								: undefined;
					const latestUnitPrice =
						slicedHistory.length > 0
							? slicedHistory[slicedHistory.length - 1]
							: null;

					return {
						id: asset.id,
						name: asset.name,
						ticker: asset.ticker,
						change: asset.dailyChange,
						price: latestUnitPrice,
						currency: inferCurrencyFromTicker(asset.ticker),
						sessionLabel: getSessionHorizonLabel(
							latestDateStr,
							asset.ticker === "BTC",
						),
						sparklineRangeLabel: getHistorySpanLabel(slicedDates),
						historyData: slicedHistory,
						chartData: sortedDates
							.sort((a, b) => new Date(a).getTime() - new Date(b).getTime())
							.map((date) => ({
								date,
								value: historyObject[date],
							})),
						logo: getStockLogo(asset.ticker ?? ""),
					};
				})
			: [];

	// Static metric configuration with circular icon motif and contextual captions
	const kpiMetrics = [
		{
			label: "Stopa TWR (Całość)",
			value: performanceMetrics.twrTotal,
			icon: TrendingUp,
			caption: "Od początku portfela",
			emptyCaption: "Brak danych",
		},
		{
			label: "Stopa MWR (XIRR)",
			value: performanceMetrics.mwrXirr,
			icon: Gauge,
			caption: "Ważona kapitałem",
			emptyCaption: "Wymaga przepływów",
		},
		{
			label: "Ostatnie 30 dni",
			value: performanceMetrics.return30d,
			icon: CalendarDays,
			caption: "Zmiana krótkoterminowa",
			emptyCaption: "Min. 30 dni historii",
		},
		{
			label: "Ostatnie 12 miesięcy",
			value: performanceMetrics.return12m,
			icon: CalendarRange,
			caption: "Zwrot roczny",
			emptyCaption: "Min. 12 mies. historii",
		},
		{
			label: "Śr. roczna (CAGR)",
			value: performanceMetrics.cagr,
			icon: Activity,
			caption: "Tempo roczne",
			emptyCaption: "Min. 12 mies. historii",
		},
	];
	// Responsive hairline dividers for 2-column mobile layout and 5-column desktop strip
	const getMetricBorderClasses = (index: number) => {
		switch (index) {
			case 0:
			case 2:
				return "border-r border-b border-t-border-subtle lg:border-b-0";
			case 1:
			case 3:
				return "border-b border-t-border-subtle lg:border-b-0 lg:border-r";
			default:
				return "col-span-2 lg:col-span-1 border-t-border-subtle";
		}
	};

	return (
		<div className="space-y-8 pb-12">
			<GlobalDashboardHeader
				portfolios={props.portfolios}
				selectedIds={selectedIds}
				togglePortfolio={togglePortfolio}
				totalCurrent={totalCurrent}
				totalInvested={totalInvested}
				totalPnL={totalPnL}
				totalPnLPct={totalPnLPct}
				sparklineData={sparklineData}
			/>

			{/* =========================================
				CONSOLIDATED PORTFOLIO BREAKDOWN & QUICK JUMP
			========================================= */}
			<StrategyAllocationSection
				portfolios={props.portfolios}
				selectedIds={selectedIds}
			/>
			{/* =========================================
          MARKET RADAR (MONOCHROME / INSTITUTIONAL)
      ========================================= */}

			<MarketRadarSection
				indices={radarIndices}
				assets={radarAssets}
				summary={{
					total: radarTotal,
					advancing: radarAdvancing,
					declining: radarDeclining,
					best: radarBest,
					worst: radarWorst,
				}}
				lastUpdated={props.lastUpdated}
				isRefreshing={isRefreshing}
				isRateLimited={isRateLimited}
				refreshTooltip={tooltipText}
				onRefresh={handleGlobalRefresh}
			/>
			{/* =========================================
				CENTRUM ANALIZY (TAB VIEW)
			========================================= */}

			<div className="relative space-y-6">
				<SectionLayout
					title="Centrum Analizy"
					titleIcon={LineChart}
					subtitle="Szczegółowe dane o Twoich inwestycjach"
					description="Przełączaj się między modułami analitycznymi, aby zbadać wartość kapitału, dzienny wynik, porównanie strategii i benchmark."
				>
					<div className="space-y-4">
						{/* Analytical tabs */}
						<div
							role="tablist"
							aria-label="Moduły analityczne portfela"
							className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1.5 rounded-2xl bg-t-bg-panel border border-t-border"
						>
							{CHART_TABS.map((tab) => {
								const isActive = activeChartTab === tab.id;

								return (
									<button
										key={tab.id}
										type="button"
										role="tab"
										aria-selected={isActive}
										aria-controls={`panel-${tab.id}`}
										onClick={() => setActiveChartTab(tab.id)}
										className={cn(
											"group flex items-center justify-center sm:justify-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition-all duration-200 outline-none cursor-pointer border",
											isActive
												? "bg-theme-soft border-theme-border text-theme-primary shadow-xs"
												: "border-transparent text-t-text-tertiary hover:text-t-text-primary bg-t-hover",
										)}
									>
										<span
											className={cn(
												"w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border transition-colors",
												isActive
													? "bg-t-bg-panel/80 border-theme-border text-theme-primary"
													: "bg-t-bg-panel/50 border-t-border-subtle text-t-text-tertiary group-hover:text-t-text-primary",
											)}
										>
											<tab.icon className="w-4 h-4" />
										</span>

										<span
											className={cn(
												"text-[11px] sm:text-xs font-bold uppercase tracking-wider truncate transition-colors",
												isActive
													? "text-theme-primary"
													: "text-t-text-secondary group-hover:text-t-text-primary",
											)}
										>
											{tab.label}
										</span>
									</button>
								);
							})}
						</div>
						{/* Compact unified read-only KPI strip directly below the tablist */}
						<div className="rounded-xl ">
							<dl className="grid grid-cols-2 lg:grid-cols-5">
								{kpiMetrics.map((metric, index) => {
									const hasValue =
										metric.value !== null &&
										metric.value !== undefined &&
										Number.isFinite(metric.value);
									const isPositive = (metric.value ?? 0) >= 0;
									const Icon = metric.icon;

									return (
										<div
											key={metric.label}
											title={hasValue ? metric.caption : metric.emptyCaption}
											className={cn(
												"flex items-center gap-2.5 px-3 py-2 sm:px-3.5 sm:py-2.5 min-w-0 select-text",
												getMetricBorderClasses(index),
											)}
										>
											{/* Compact circular icon badge matching the app pill motif */}
											<span
												aria-hidden="true"
												className={cn(
													"w-6 h-6 rounded-full border flex items-center justify-center shrink-0",
													hasValue
														? "bg-theme-soft border-theme-border text-theme-primary"
														: "bg-t-bg-base/70 border-t-border-subtle text-t-text-tertiary/60",
												)}
											>
												<Icon className="w-3 h-3" />
											</span>

											<div className="flex flex-col min-w-0 gap-0.5">
												<dt className="text-[9px] font-semibold uppercase tracking-wider text-t-text-tertiary leading-none truncate">
													{metric.label}
												</dt>
												<dd
													className={cn(
														"text-sm sm:text-[15px] font-black tracking-tight tabular-nums leading-tight",
														!hasValue
															? "text-t-text-tertiary/70 font-bold"
															: isPositive
																? "text-emerald-600 dark:text-emerald-400"
																: "text-rose-600 dark:text-rose-400",
													)}
												>
													{hasValue
														? `${isPositive ? "+" : ""}${metric.value!.toFixed(2)}%`
														: "—"}
												</dd>
											</div>
										</div>
									);
								})}
							</dl>
						</div>{" "}
						{/* Active chart panel (unchanged) */}
						<div
							key={activeChartTab}
							id={`panel-${activeChartTab}`}
							role="tabpanel"
							className="flex flex-col gap-3 animate-in fade-in duration-200 w-full"
						>
							{activeChartTab === "PORTFOLIO" && (
								<>
									<div className="relative h-[640px] sm:h-[660px] w-full flex flex-col">
										{chartLoader}
										<PortfolioChart
											data={portfolioChartData}
											transactions={filteredTransactions}
											mode={chartMode}
											setMode={setChartMode}
											dataMode="REAL"
											activeRange={activeRange}
											onRangeChange={handleRangeChange}
											showBrush={true}
											titleInside="Analiza Wartości Kapitału"
											subtitleInside={chartSubtitle}
											portfolios={props.portfolios}
											onPortfolioToggle={togglePortfolio}
											activeIds={selectedIds}
											isRangeDisabled={isRangeDisabled}
										/>
									</div>
									<AccordionInfo>
										Wykres prezentuje historyczną wartość kapitału dla wybranych
										portfeli. <strong>W trybie wyceny (PLN/EUR/USD)</strong>{" "}
										widoczne są dwie główne linie: całkowita wartość aktywów
										(ciągła) oraz wkład własny (przerywana), a odstęp między
										nimi to wygenerowany wynik. Zdarzenia inwestycyjne
										(kupno/wpłaty i sprzedaż/wypłaty) nanoszone są punktowo, by
										powiązać skoki portfela z Twoją aktywnością na koncie.
									</AccordionInfo>
								</>
							)}

							{activeChartTab === "DAILY_PNL" && (
								<>
									<div className="relative h-[560px] sm:h-[600px] w-full flex flex-col">
										{chartLoader}
										<AbsoluteDailyPnLChart
											data={absoluteChartData}
											portfolios={props.portfolios}
											activeIds={selectedIds}
											onPortfolioToggle={togglePortfolio}
											activeRange={activeRange}
											onRangeChange={handleRangeChange}
											dataMode="REAL"
											isRangeDisabled={isRangeDisabled}
										/>
									</div>
									<AccordionInfo>
										Przedstawia bezwzględną, codzienną zmianę wartości portfeli
										jako słupek wygenerowanego zysku (na zielono) lub straty (na
										czerwono) dla konkretnego dnia. Linia z kropkami to strumień
										wpłat i wypłat (<strong>Net Cash Flow</strong>), oddzielony
										od wyniku wygenerowanego przez rynek.
									</AccordionInfo>
								</>
							)}

							{activeChartTab === "COMPARISON" && (
								<>
									<div className="relative h-[560px] sm:h-[600px] w-full flex flex-col">
										{chartLoader}
										<PortfoliosComparisonChart
											data={portfoliosComparisonData}
											portfolios={props.portfolios}
											activeIds={selectedIds}
											chartMode={chartMode}
											setChartMode={setChartMode}
											dataMode="REAL"
											activeRange={activeRange}
											onRangeChange={handleRangeChange}
											isRangeDisabled={isRangeDisabled}
											titleInside="Zbiorczy wykres portfeli"
											subtitleInside={chartSubtitle}
										/>
									</div>
									<AccordionInfo>
										Śledzi zachowanie każdego subportfela niezależnie na jednej
										wspólnej osi. Przełącz na tryb <strong>%</strong>, aby
										porównać stopy zwrotu poszczególnych koszyków niezależnie od
										ich wielkości.
									</AccordionInfo>
								</>
							)}

							{activeChartTab === "BENCHMARK" && (
								<>
									<div className="relative h-[560px] sm:h-[600px] w-full flex flex-col">
										{chartLoader}
										<PortfolioBenchmarkChart
											data={benchmarkChartData}
											portfolios={props.portfolios}
											activeIds={selectedIds}
											chartMode={chartMode}
											setChartMode={setChartMode}
											userIndices={props.userIndices || []}
											activeRange={activeRange}
											onRangeChange={handleRangeChange}
											isRangeDisabled={isRangeDisabled}
											subtitleInside={chartSubtitle}
											sumPortfolioIds={effectiveBenchmarkSumIds}
											isCustomSum={benchmarkSumIds !== null}
											onSumPortfolioIdsChange={setBenchmarkSumIds}
										/>
									</div>
									<AccordionInfo>
										Wykres porównuje wybraną sumę portfeli z wybranymi indeksami
										rynkowymi (np. S&amp;P 500, Bitcoin). W trybie kwotowym
										stosowana jest <strong>symulacja PME</strong>: indeksy
										startują z tej samej wyceny początkowej co portfel, a każda
										wpłata i wypłata kupuje lub sprzedaje wirtualne jednostki
										indeksu. W trybie <strong>%</strong> obie serie pokazują
										czystą stopę zwrotu w wybranym oknie czasowym. Skład linii
										„Suma Portfeli” zmienisz przyciskiem suwaków obok jej
										etykiety.
									</AccordionInfo>
								</>
							)}
						</div>
					</div>
				</SectionLayout>
			</div>

			<DashboardHelpAndPlans
				userRole={props.role}
				portfoliosCount={props.portfolios.length}
				assetsCount={props.portfolios.reduce(
					(sum, p) => sum + p.assets.length,
					0,
				)}
				hasGoalConfigured={props.portfolios.some(
					(p) => Number(p.goal || 0) > 0,
				)}
				hasRadarConfigured={
					(props.userIndices?.length || 0) > 0 || observedAssets.length > 0
				}
				primaryPortfolioId={props.portfolios[0]?.id}
			/>
		</div>
	);
}
