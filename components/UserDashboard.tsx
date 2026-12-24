"use client";

import {
	Activity,
	Banknote,
	Briefcase,
	ChevronDown,
	Globe,
	Layers,
	LineChart,
	Loader2,
	Plus,
	RefreshCw,
	Settings,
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
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useEffect, useMemo, useState } from "react";

import { AbsoluteDailyPnLChart } from "./dashboard/AbsoluteDailyPnLChart";
import AccordionInfo from "./shared/AccordionInfo";
import { DashboardHelpAndPlans } from "./dashboard/DashboardHelpAndPlans";
import { GlobalDashboardHeader } from "./dashboard/GlobalDashboardHeader";
import Link from "next/link";
import { MarketDetailChart } from "./dashboard/MarketDetailChart";
// import { MarketDetailChart } from "./dashboard/MarketDetailChart";
import { PortfolioBenchmarkChart } from "./dashboard/PortfolioBenchmarkChart";
import { PortfolioChart } from "./dashboard/PortfolioChart";
import { PortfolioWithAssets } from "@/lib/types";
import { PortfoliosComparisonChart } from "./dashboard/PortfoliosComparisonChart";
import { PremiumMarketCard } from "./home/PremiumMarketCard";
import { SafeActionButton } from "./ui/SafeActionButton";
import { SectionLayout } from "./shared/SectionLayout";
import { StrategyAllocationSection } from "./dashboard/StrategyAllocationSection";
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
	const [visibleAssetsCount, setVisibleAssetsCount] = useState(6);
	const [selectedMarketId, setSelectedMarketId] = useState<string | null>(null);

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
	const formatRadarChange = (value: number) =>
		`${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;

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
			<div className="relative space-y-8">
				<SectionLayout
					title="Centrum Analizy"
					titleIcon={LineChart}
					subtitle="Szczegółowe dane o Twoich inwestycjach"
					description="Przełączaj się między modułami analitycznymi za pomocą poniższych ikon, aby zbadać różne aspekty swojego portfela."
				>
					{/* NAWIGACJA Z IKONAMI POŁĄCZONYMI LINIĄ */}
					<div className="relative w-full max-w-3xl mx-auto my-8 md:my-10 px-4 sm:px-12">
						<div className="absolute top-[24px] left-[10%] right-[10%] h-[2px] bg-t-border-subtle z-0" />
						<div className="relative z-10 flex justify-between items-start">
							{CHART_TABS.map((tab) => {
								const isActive = activeChartTab === tab.id;
								return (
									<button
										key={tab.id}
										onClick={() => setActiveChartTab(tab.id)}
										className="group flex flex-col items-center gap-3 w-1/4 outline-none"
									>
										<div
											className={cn(
												"w-12 h-12 rounded-full flex items-center justify-center border-2 transition-all duration-300",
												isActive
													? "bg-blue-500 border-blue-500 text-white shadow-[0_0_15px_rgba(59,130,246,0.4)]"
													: "bg-t-bg-panel border-t-border text-t-text-tertiary group-hover:border-blue-500/50 group-hover:text-blue-400",
											)}
										>
											<tab.icon className="w-5 h-5" />
										</div>
										<div className="flex flex-col items-center text-center">
											<span
												className={cn(
													"text-[11px] sm:text-xs font-bold transition-colors uppercase tracking-wider",
													isActive
														? "text-t-text-primary"
														: "text-t-text-tertiary group-hover:text-t-text-secondary",
												)}
											>
												{tab.label}
											</span>
										</div>
									</button>
								);
							})}
						</div>
					</div>

					{/* KONTENER NA AKTYWNY WYKRES */}
					<div className="mt-8 transition-all duration-300 animate-in fade-in zoom-in-95">
						{activeChartTab === "PORTFOLIO" && (
							<div className="flex flex-col gap-4 animate-in fade-in zoom-in-95 duration-300 w-full">
								<div className="relative h-[680px] w-full flex flex-col bg-t-bg-panel border border-t-border rounded-2xl md:p-4 shadow-sm gap-4">
									{/* Render loader as a sibling overlay anchored to the relative wrapper */}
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
								{/* 🚀 BANER INFORMACYJNY - PORTFOLIO */}
								{/* ROZWIJANY BANER INFORMACYJNY */}
								<AccordionInfo
									des={
										"Wykres prezentuje historyczną wartość kapitału dla wybranych	portfeli. <strong>W trybie wyceny (PLN/EUR/USD)</strong> widoczne są dwie główne linie: zsumowana, całkowita wartość aktywów (gruba,falista) oraz wkład własny (przerywana), a odstęp między nimi to wygenerowany wynik. Zdarzenia inwestycyjne (np. wpłaty i wypłaty) nanoszone są punktowo, by pomóc Ci powiązać nagłe skoki portfela z	Twoją faktyczną aktywnością na koncie."
									}
								/>
							</div>
						)}

						{activeChartTab === "DAILY_PNL" && (
							<div className="flex flex-col gap-4 animate-in fade-in zoom-in-95 duration-300 w-full">
								<div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
									<div className="bg-t-bg-panel border border-t-border rounded-xl p-3.5">
										<p className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
											Stopa TWR (Całość)
										</p>
										<p
											className={cn(
												"text-base font-black tabular-nums mt-1",
												performanceMetrics.twrTotal >= 0
													? "text-emerald-500"
													: "text-rose-500",
											)}
										>
											{performanceMetrics.twrTotal >= 0 ? "+" : ""}
											{performanceMetrics.twrTotal.toFixed(2)}%
										</p>
									</div>
									<div className="bg-t-bg-panel border border-t-border rounded-xl p-3.5">
										<p className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
											Stopa MWR (XIRR)
										</p>
										<p
											className={cn(
												"text-base font-black tabular-nums mt-1",
												(performanceMetrics.mwrXirr ?? 0) >= 0
													? "text-emerald-500"
													: "text-rose-500",
											)}
										>
											{performanceMetrics.mwrXirr !== null
												? `${performanceMetrics.mwrXirr >= 0 ? "+" : ""}${performanceMetrics.mwrXirr.toFixed(2)}%`
												: "—"}
										</p>
									</div>
									<div className="bg-t-bg-panel border border-t-border rounded-xl p-3.5">
										<p className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
											Ostatnie 30 dni
										</p>
										<p
											className={cn(
												"text-base font-black tabular-nums mt-1",
												(performanceMetrics.return30d ?? 0) >= 0
													? "text-emerald-500"
													: "text-rose-500",
											)}
										>
											{performanceMetrics.return30d !== null
												? `${performanceMetrics.return30d >= 0 ? "+" : ""}${performanceMetrics.return30d.toFixed(2)}%`
												: "—"}
										</p>
									</div>
									<div className="bg-t-bg-panel border border-t-border rounded-xl p-3.5">
										<p className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
											Ostatnie 12 miesięcy
										</p>
										<p
											className={cn(
												"text-base font-black tabular-nums mt-1",
												(performanceMetrics.return12m ?? 0) >= 0
													? "text-emerald-500"
													: "text-rose-500",
											)}
										>
											{performanceMetrics.return12m !== null
												? `${performanceMetrics.return12m >= 0 ? "+" : ""}${performanceMetrics.return12m.toFixed(2)}%`
												: "—"}
										</p>
									</div>
									<div className="bg-t-bg-panel border border-t-border rounded-xl p-3.5 col-span-2 sm:col-span-1">
										<p className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
											Śr. roczna (CAGR)
										</p>
										<p
											className={cn(
												"text-base font-black tabular-nums mt-1",
												(performanceMetrics.cagr ?? 0) >= 0
													? "text-emerald-500"
													: "text-rose-500",
											)}
										>
											{performanceMetrics.cagr !== null
												? `${performanceMetrics.cagr >= 0 ? "+" : ""}${performanceMetrics.cagr.toFixed(2)}%`
												: "—"}
										</p>
									</div>
								</div>
								<div className="relative h-[600px] w-full flex flex-col bg-t-bg-panel border border-t-border rounded-2xl md:p-4 shadow-sm gap-4">
									{/* Render loader as a sibling overlay anchored to the relative wrapper */}
									{chartLoader}
									<AbsoluteDailyPnLChart
										data={absoluteChartData}
										// portfolios={activeTestPortfolios} // FOR TEST ONLY
										portfolios={props.portfolios} //activeTestPortfolios (lub SEED_PORTFOLIOS)
										activeIds={selectedIds}
										onPortfolioToggle={togglePortfolio}
										activeRange={activeRange}
										onRangeChange={handleRangeChange}
										dataMode="REAL"
										isRangeDisabled={isRangeDisabled}
									/>
								</div>
								{/* 🚀 BANER INFORMACYJNY - DAILY PNL */}
								<AccordionInfo
									des={
										"Przedstawia on bezwzględną, codzienną zmianę wartości Twoich portfeli ujętą jako słupek wygenerowanego zysku (na	zielono) lub straty (na czerwono) dla konkretnego dnia na rynku. Linia kropek reprezentuje strumień wpłat (Net Cash	Flow) oddzielony od wyniku wygenerowanego bezpośrednio ze	wzrostów na giełdzie, abyś dokładnie widział, jak	wypracowany zysk ma się do kapitału, który zasila konto."
									}
								/>
							</div>
						)}
						{activeChartTab === "COMPARISON" && (
							<div className="flex flex-col gap-4 animate-in fade-in zoom-in-95 duration-300 w-full">
								<div className="relative h-[600px] w-full flex flex-col bg-t-bg-panel border border-t-border rounded-2xl md:p-4 shadow-sm gap-4">
									{/* Render loader as a sibling overlay anchored to the relative wrapper */}
									{chartLoader}
									<PortfoliosComparisonChart
										key={`compare-${chartMode}`}
										data={portfoliosComparisonData}
										portfolios={props.portfolios}
										activeIds={selectedIds}
										chartMode={chartMode}
										setChartMode={setChartMode}
										dataMode="REAL"
										activeRange={activeRange}
										onRangeChange={handleRangeChange}
										titleInside="Zbiorczy wykres portfeli"
										subtitleInside={chartSubtitle}
									/>
								</div>{" "}
								{/* 🚀 BANER INFORMACYJNY - COMPARISON */}
								<AccordionInfo
									des={
										"	To arena walki wszystkich Twoich strategii inwestycyjnych. Śledzi zachowanie każdego subportfela niezależnie na	jednej wspólnej osi, odcinając sumaryczną wartość inwestycji. Wykorzystaj ten tryb z przyciskiem procentowym(%), by łatwo sprawdzić i porównać stopy zwrotu każdego	koszyka i zobaczyć, która strategia aktualnie wygrywa z	pozostałymi w ujęciu procentowym."
									}
								/>
							</div>
						)}

						{activeChartTab === "BENCHMARK" && (
							<div className="flex flex-col gap-4 animate-in fade-in zoom-in-95 duration-300 w-full">
								<div className="relative h-[600px] w-full flex flex-col bg-t-bg-panel border border-t-border rounded-2xl md:p-4 shadow-sm gap-4">
									{/* Render loader as a sibling overlay anchored to the relative wrapper */}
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
										subtitleInside={chartSubtitle}
										sumPortfolioIds={effectiveBenchmarkSumIds}
										isCustomSum={benchmarkSumIds !== null}
										onSumPortfolioIdsChange={setBenchmarkSumIds}
									/>
								</div>
								{/* Info banner matching PME benchmark logic */}
								<AccordionInfo
									des={
										"Wykres porównuje wybraną sumę portfeli z wybranymi indeksami rynkowymi (np. S&P 500, Bitcoin). W trybie kwotowym (PLN) stosowana jest <strong>symulacja PME</strong>: indeksy startują z tej samej wyceny początkowej co Twój portfel, a każda kolejna wpłata i wypłata kupuje lub sprzedaje wirtualne jednostki indeksu po bieżącej cenie. W trybie <strong>%</strong> obie serie pokazują czystą stopę zwrotu w wybranym oknie czasowym, niezależną od wpłat. Możesz dowolnie zmieniać skład linii „Suma Portfeli” przyciskiem suwaków obok jej etykiety."
									}
								/>
							</div>
						)}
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
