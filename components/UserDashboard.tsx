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
			{props.portfolios.length > 0 &&
				(() => {
					// Calculate consolidated wealth across ALL portfolios regardless of active header filter
					const allPortfoliosTotal = props.portfolios.reduce(
						(totalSum, p) =>
							totalSum +
							p.assets.reduce(
								(assetSum, a) => assetSum + Number(a.currentValue || 0),
								0,
							),
						0,
					);

					return (
						<SectionLayout
							title="Alokacja Strategii"
							titleIcon={Layers}
							subtitle="Podział kapitału między portfelami"
							description="Skonsolidowany przegląd wszystkich Twoich portfeli wraz z ich udziałem w całym majątku. Przejdź bezpośrednio do wybranej strategii lub dopisz nową pozycję."
							action={
								<SafeActionButton
									label="Zarządzaj portfelami"
									icon={Briefcase}
									variant="outline"
									href="/portfolios?from=overview"
									className="w-full sm:w-auto border-t-border bg-t-bg-base text-t-text-secondary hover:text-t-text-primary"
								/>
							}
						>
							<div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
								{props.portfolios.map((portfolio) => {
									const pCurrent = portfolio.assets.reduce(
										(sum, a) => sum + Number(a.currentValue || 0),
										0,
									);
									const pInvested = portfolio.assets.reduce(
										(sum, a) => sum + Number(a.investedCapital || 0),
										0,
									);
									const pPnL = pCurrent - pInvested;
									const pPnLPct = pInvested > 0 ? (pPnL / pInvested) * 100 : 0;
									const sharePct =
										allPortfoliosTotal > 0
											? (pCurrent / allPortfoliosTotal) * 100
											: 0;
									const activePositionsCount = portfolio.assets.filter(
										(a) => Number(a.quantity || 0) > 0,
									).length;
									const isHighlighted =
										!selectedIds.includes("ALL") &&
										selectedIds.includes(portfolio.id);

									return (
										<div
											key={portfolio.id}
											data-theme={portfolio.colorTheme || "blue"}
											className={cn(
												"group flex flex-col justify-between p-4 sm:p-5 rounded-2xl border bg-t-bg-panel hover:border-theme-border transition-all duration-300 shadow-sm gap-4",
												isHighlighted
													? "border-theme-border ring-1 ring-theme-primary/30"
													: "border-t-border",
											)}
										>
											<div className="space-y-3">
												{/* Top row: portfolio name, positions count & wealth share badge */}
												<div className="flex items-start justify-between gap-2">
													<div className="min-w-0">
														<div className="flex items-center gap-2">
															<span className="w-2.5 h-2.5 rounded-full bg-theme-primary shrink-0 shadow-[0_0_8px_var(--theme-primary)]" />
															<h4 className="font-bold text-sm sm:text-base text-t-text-primary truncate">
																{portfolio.name}
															</h4>
														</div>
														<p className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary mt-1 pl-4.5 num">
															{activePositionsCount}{" "}
															{activePositionsCount === 1
																? "pozycja"
																: activePositionsCount >= 2 &&
																	  activePositionsCount <= 4
																	? "pozycje"
																	: "pozycji"}
														</p>
													</div>

													<span className="px-2 py-0.5 rounded-md bg-theme-soft border border-theme-border text-theme-primary font-mono text-[10px] font-bold num shrink-0">
														{sharePct.toFixed(1)}%
													</span>
												</div>

												{/* Share of total consolidated wealth bar */}
												<div className="h-1.5 w-full rounded-full bg-t-border overflow-hidden">
													<div
														className="h-full  bg-gray-300 dark:bg-gray-500   rounded-full transition-all duration-500"
														style={{ width: `${Math.min(100, sharePct)}%` }}
													/>
												</div>

												{/* Current valuation, invested capital & PnL */}
												<div className="pt-1 space-y-1">
													<div className="flex items-baseline justify-between gap-2">
														<span className="font-mono num text-lg sm:text-xl font-black text-t-text-primary">
															{formatCurrency(convertPLN(pCurrent))}{" "}
															<span className="text-xs font-bold text-t-text-tertiary">
																{currencySymbol}
															</span>
														</span>
														<span
															className={cn(
																"font-mono num text-xs font-bold",
																pPnL > 0
																	? "text-gain"
																	: pPnL < 0
																		? "text-loss"
																		: "text-t-text-tertiary",
															)}
														>
															{pPnL > 0 ? "+" : ""}
															{pPnLPct.toFixed(2)}%
														</span>
													</div>

													<div className="flex items-center justify-between text-[11px] font-medium text-t-text-tertiary font-mono num">
														<span>
															Wkład: {formatCurrency(convertPLN(pInvested))}{" "}
															{currencySymbol}
														</span>
														<span
															className={cn(
																pPnL > 0
																	? "text-gain"
																	: pPnL < 0
																		? "text-loss"
																		: "text-t-text-tertiary",
															)}
														>
															{pPnL > 0 ? "+" : ""}
															{formatCurrency(convertPLN(pPnL))}{" "}
															{currencySymbol}
														</span>
													</div>
												</div>
											</div>

											{/* Quick navigation actions */}
											<div className="flex items-center gap-2 pt-3 border-t border-t-border-subtle">
												<Link
													href={`/dashboard/${portfolio.id}?from=overview`}
													className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl  hover:bg-theme-primary  hover:text-white border-t-border border hover:border-transparent text-[10px] font-bold uppercase tracking-widest  transition-all"
												>
													<span>Otwórz portfel</span>
												</Link>
												<Link
													href={`/dashboard/${portfolio.id}/add-asset?source=overview`}
													title="Dodaj aktywo do tego portfela"
													className="inline-flex items-center justify-center gap-1 h-9 px-3 rounded-xl border border-t-border bg-t-bg-base hover:bg-t-hover text-t-text-secondary hover:text-t-text-primary text-[10px] font-bold uppercase tracking-widest transition-all"
												>
													<Plus className="w-3.5 h-3.5" />
													<span>Dodaj</span>
												</Link>
											</div>
										</div>
									);
								})}
							</div>
						</SectionLayout>
					);
				})()}
			{/* =========================================
                 MARKET RADAR (MONOCHROME / INSTITUTIONAL)
            ========================================= */}
			<SectionLayout
				title="Radar Rynkowy"
				titleIcon={Activity}
				subtitle="Śledź kluczowe wskaźniki"
				description="Zestawienie indeksów i walorów z Twojego portfela. Kliknij w wybraną kartę, aby otworzyć szczegółowy wykres."
				action={
					<div className="flex flex-col sm:flex-row items-end sm:items-center gap-2 w-full sm:w-auto">
						{props.lastUpdated && (
							<span className="text-[9px] text-t-text-tertiary font-bold tracking-widest uppercase mb-1 sm:mb-0 mr-1">
								Stan z:{" "}
								{format(new Date(props.lastUpdated), "HH:mm, dd MMM", {
									locale: pl,
								})}
							</span>
						)}
						<div className="flex items-center gap-2 w-full sm:w-auto">
							<button
								onClick={handleGlobalRefresh}
								disabled={isRefreshing || isRateLimited}
								title={tooltipText}
								className={cn(
									"flex-1 sm:flex-none flex justify-center items-center gap-1.5 px-3 h-9 sm:h-10 rounded-xl bg-t-bg-base text-t-text-secondary border border-t-border hover:text-t-text-primary hover:bg-t-hover text-[10px] font-bold uppercase tracking-widest transition-colors w-full sm:w-auto shadow-xs",
									(isRefreshing || isRateLimited) &&
										"opacity-50 cursor-not-allowed",
								)}
							>
								<RefreshCw
									className={cn(
										"w-3.5 h-3.5 shrink-0",
										isRefreshing && "animate-spin",
									)}
								/>
								<span className="hidden sm:inline">Odśwież</span>
							</button>
							<SafeActionButton
								label="Konfiguruj"
								icon={Settings}
								variant="outline"
								className="flex-1 sm:flex-none w-full sm:w-auto border-t-border bg-t-bg-base text-t-text-secondary hover:text-t-text-primary"
								href="/settings?from=overview"
							/>
						</div>
					</div>
				}
			>
				<div className="flex flex-col gap-5 lg:gap-6">
					{/* ---------- DAILY SUMMARY BAR ---------- */}
					{radarTotal > 0 && (
						<div className="grid grid-cols-1 sm:grid-cols-3 sm:divide-x divide-y sm:divide-y-0 divide-t-border-subtle rounded-2xl border border-t-border bg-t-bg-panel overflow-hidden">
							<div className="p-3.5 sm:p-4 flex flex-col gap-2.5">
								<div className="flex items-baseline justify-between gap-2">
									<span className="text-xs font-semibold text-t-text-secondary">
										Nastroje w portfelu
									</span>
									<span className="text-[10px] font-mono text-t-text-tertiary num">
										{radarTotal} walorów
									</span>
								</div>
								<div className="flex h-1 w-full overflow-hidden rounded-full bg-t-border-subtle gap-px">
									{radarAdvancing > 0 && (
										<div
											className="h-full bg-gain/75 transition-all duration-700"
											style={{
												width: `${(radarAdvancing / radarTotal) * 100}%`,
											}}
										/>
									)}
									{radarDeclining > 0 && (
										<div
											className="h-full bg-loss/75 transition-all duration-700"
											style={{
												width: `${(radarDeclining / radarTotal) * 100}%`,
											}}
										/>
									)}
								</div>
								<div className="flex items-center gap-4 text-[11px] font-medium text-t-text-secondary num">
									<span className="flex items-center gap-1.5">
										<span className="w-1.5 h-1.5 rounded-full bg-gain/80" />
										{radarAdvancing} rośnie
									</span>
									<span className="flex items-center gap-1.5">
										<span className="w-1.5 h-1.5 rounded-full bg-loss/80" />
										{radarDeclining} spada
									</span>
								</div>
							</div>

							<div className="p-3.5 sm:p-4 flex flex-col justify-between gap-1">
								<span className="text-xs font-semibold text-t-text-tertiary">
									Najmocniejszy dziś
								</span>
								<div className="flex items-baseline justify-between gap-2 min-w-0">
									<span className="text-sm font-semibold text-t-text-primary truncate">
										{radarBest?.ticker ?? radarBest?.name}
									</span>
									<span className="font-mono num text-xs font-semibold text-gain shrink-0">
										{formatRadarChange(radarBest?.dailyChange ?? 0)}
									</span>
								</div>
							</div>

							<div className="p-3.5 sm:p-4 flex flex-col justify-between gap-1">
								<span className="text-xs font-semibold text-t-text-tertiary">
									Najsłabszy dziś
								</span>
								<div className="flex items-baseline justify-between gap-2 min-w-0">
									<span className="text-sm font-semibold text-t-text-primary truncate">
										{radarWorst?.ticker ?? radarWorst?.name}
									</span>
									<span
										className={cn(
											"font-mono num text-xs font-semibold shrink-0",
											(radarWorst?.dailyChange ?? 0) < 0
												? "text-loss"
												: "text-t-text-secondary",
										)}
									>
										{formatRadarChange(radarWorst?.dailyChange ?? 0)}
									</span>
								</div>
							</div>
						</div>
					)}

					{/* ---------- GLOBAL INDICES ---------- */}
					{props.userIndices && props.userIndices.length > 0 && (
						<div className="flex flex-col gap-2.5">
							<div className="flex items-center gap-2">
								<h4 className="text-xs font-bold text-t-text-secondary">
									Indeksy
								</h4>
								<span className="px-1.5 py-0.5 rounded-md bg-t-bg-sticky border border-t-border-subtle text-[9px] font-mono font-bold text-t-text-tertiary num">
									{props.userIndices.length}
								</span>
								<div className="h-px flex-1 bg-t-border-subtle" />
							</div>

							<div className="grid grid-cols-1 xs:grid-cols-2 xl:grid-cols-4 gap-3">
								{props.userIndices.map((indexId) => {
									const changeValue = props.indexQuotes?.[indexId] || 0;
									const historyObject =
										props.indexQuotesHistory?.[indexId] || {};
									const sortedDates = Object.keys(historyObject).sort();
									const historyArray = sortedDates.map(
										(dateKey) => historyObject[dateKey],
									);
									const latestDateStr =
										sortedDates.length > 0
											? sortedDates[sortedDates.length - 1]
											: undefined;
									const latestPrice =
										historyArray.length > 0
											? historyArray[historyArray.length - 1]
											: null;
									const isSelected = selectedMarketId === indexId;

									return (
										<button
											key={indexId}
											type="button"
											onClick={() =>
												setSelectedMarketId(isSelected ? null : indexId)
											}
											className={cn(
												"group block w-full text-left rounded-2xl cursor-pointer transition-all duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-t-text-tertiary",
												isSelected
													? "ring-1 ring-t-text-primary/40 bg-t-hover/40 shadow-sm"
													: "hover:opacity-95",
											)}
										>
											<PremiumMarketCard
												variant="index"
												name={GLOBAL_INDICES[indexId]?.name || indexId}
												change={changeValue}
												price={latestPrice}
												currency={GLOBAL_INDICES[indexId]?.currency || "USD"}
												sessionLabel={getSessionHorizonLabel(
													latestDateStr,
													indexId === "BTC",
												)}
												sparklineRangeLabel={getHistorySpanLabel(sortedDates)}
												historyData={historyArray}
												logo={getStockLogo(indexId)}
											/>
										</button>
									);
								})}
							</div>

							{/* Expanded chart for selected global index with unified slate line */}
							{selectedMarketId &&
								props.userIndices.includes(selectedMarketId) && (
									<MarketDetailChart
										key={selectedMarketId}
										name={
											GLOBAL_INDICES[selectedMarketId]?.name || selectedMarketId
										}
										ticker={selectedMarketId}
										color="#64748b"
										srcCurrency={
											GLOBAL_INDICES[selectedMarketId]?.currency || "USD"
										}
										data={Object.entries(
											props.indexQuotesHistory?.[selectedMarketId] || {},
										)
											.sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
											.map(([date, value]) => ({ date, value }))}
										onClose={() => setSelectedMarketId(null)}
									/>
								)}
						</div>
					)}

					{/* ---------- PORTFOLIO ASSETS ---------- */}
					<div className="flex flex-col gap-2.5">
						<div className="flex items-center gap-2">
							<h4 className="text-xs font-bold text-t-text-secondary">
								Twoje aktywa
							</h4>
							{radarTotal > 0 && (
								<span className="px-1.5 py-0.5 rounded-md bg-t-bg-sticky border border-t-border-subtle text-[9px] font-mono font-bold text-t-text-tertiary num">
									{radarTotal}
								</span>
							)}
							<div className="h-px flex-1 bg-t-border-subtle" />
						</div>

						<div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
							{observedAssets.length > 0 ? (
								<>
									{processedAssets.slice(0, visibleAssetsCount).map((asset) => {
										const isSelected = selectedMarketId === asset.id;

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
													? new Date(asset.updatedAt).toLocaleDateString(
															"sv-SE",
															{
																timeZone: "Europe/Warsaw",
															},
														)
													: undefined;
										const latestUnitPrice =
											slicedHistory.length > 0
												? slicedHistory[slicedHistory.length - 1]
												: null;

										return (
											<button
												key={asset.id}
												type="button"
												onClick={() =>
													setSelectedMarketId(isSelected ? null : asset.id)
												}
												className={cn(
													"group block w-full text-left rounded-xl cursor-pointer transition-all duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-t-text-tertiary",
													isSelected
														? "ring-1 ring-t-text-primary/40 bg-t-hover/40 shadow-sm"
														: "hover:opacity-95",
												)}
											>
												<PremiumMarketCard
													variant="asset"
													name={asset.name}
													ticker={asset.ticker}
													change={asset.dailyChange}
													price={latestUnitPrice}
													currency={inferCurrencyFromTicker(asset.ticker)}
													sessionLabel={getSessionHorizonLabel(
														latestDateStr,
														asset.ticker === "BTC",
													)}
													sparklineRangeLabel={getHistorySpanLabel(slicedDates)}
													logo={getStockLogo(asset.ticker ?? "")}
													historyData={slicedHistory}
												/>
											</button>
										);
									})}

									{/* Neutral monochrome add-asset card */}
									<Link
										href="/settings?from=overview"
										className="group flex flex-col items-center justify-center gap-2 w-full h-full min-h-[80px] rounded-xl border border-dashed border-t-border bg-t-bg-panel/60 hover:bg-t-bg-base hover:border-t-text-tertiary transition-all duration-200 cursor-pointer"
									>
										<div className="w-7 h-7 rounded-full bg-black/5 dark:bg-white/5 flex items-center justify-center group-hover:bg-black/10 dark:group-hover:bg-white/10 transition-colors">
											<Plus className="w-3.5 h-3.5 text-t-text-tertiary group-hover:text-t-text-primary transition-colors" />
										</div>
										<span className="text-[10px] font-bold text-t-text-tertiary group-hover:text-t-text-primary uppercase tracking-widest transition-colors">
											Dodaj walor
										</span>
									</Link>
								</>
							) : (
								<div className="col-span-full flex flex-col items-center justify-center py-10 px-4 text-center border border-dashed rounded-2xl border-t-border bg-t-bg-base/50">
									<div className="w-10 h-10 rounded-xl flex items-center justify-center mb-3 border border-t-border-subtle bg-black/5 dark:bg-white/5">
										<Activity className="w-4 h-4 text-t-text-tertiary" />
									</div>
									<p className="text-sm font-bold text-t-text-primary mb-1">
										Brak aktywów na radarze
									</p>
									<p className="text-xs text-t-text-secondary mb-4 max-w-xs">
										Wybierz walory, które chcesz na bieżąco śledzić.
									</p>
									<SafeActionButton
										label="Wybierz aktywa"
										icon={Settings}
										variant="outline"
										className="h-9 text-[10px] border-t-border bg-t-bg-base text-t-text-secondary hover:text-t-text-primary"
										href="/settings?from=overview"
									/>
								</div>
							)}
						</div>

						{/* Expanded chart for selected portfolio asset */}
						{selectedMarketId &&
							observedAssets.some((a) => a.id === selectedMarketId) &&
							(() => {
								const selectedAsset = observedAssets.find(
									(a) => a.id === selectedMarketId,
								);
								const assetTicker = selectedAsset?.ticker || "";
								const chartData = Object.entries(
									props.indexQuotesHistory?.[assetTicker] || {},
								)
									.sort(
										([dateA], [dateB]) =>
											new Date(dateA).getTime() - new Date(dateB).getTime(),
									)
									.map(([date, value]) => ({ date, value }));

								return (
									<MarketDetailChart
										key={selectedMarketId}
										name={selectedAsset?.name || ""}
										ticker={selectedAsset?.ticker || undefined}
										srcCurrency={inferCurrencyFromTicker(selectedAsset?.ticker)}
										color="#64748b"
										data={chartData}
										onClose={() => setSelectedMarketId(null)}
									/>
								);
							})()}

						{observedAssets.length > 6 && (
							<div className="flex justify-center pt-1">
								{visibleAssetsCount < observedAssets.length ? (
									<button
										onClick={() => setVisibleAssetsCount((prev) => prev + 6)}
										className="group flex items-center gap-2 px-4 h-9 rounded-xl bg-t-bg-panel border border-t-border text-t-text-secondary hover:text-t-text-primary text-[10px] font-bold uppercase tracking-widest transition-all shadow-xs"
									>
										Pokaż więcej ({observedAssets.length - visibleAssetsCount}{" "}
										kolejnych)
										<ChevronDown className="w-3.5 h-3.5 transition-transform group-hover:translate-y-0.5" />
									</button>
								) : (
									<button
										onClick={() => setVisibleAssetsCount(6)}
										className="group flex items-center gap-2 px-4 h-9 rounded-xl bg-t-bg-panel border border-t-border text-t-text-tertiary hover:text-t-text-primary text-[10px] font-bold uppercase tracking-widest transition-all shadow-xs"
									>
										Zwiń listę
										<ChevronDown className="w-3.5 h-3.5 rotate-180 transition-transform group-hover:-translate-y-0.5" />
									</button>
								)}
							</div>
						)}
					</div>
				</div>
			</SectionLayout>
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
