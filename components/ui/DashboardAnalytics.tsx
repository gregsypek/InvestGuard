"use client";

import {
	Banknote,
	Calculator,
	ChartArea,
	History,
	ListOrdered,
	Loader2,
	Pencil,
	PieChart,
	Plus,
	TableProperties,
	TrendingUp,
} from "lucide-react";
import { CategoryStatus, PortfolioWithAssets, Transaction } from "@/lib/types";
import { SectionNavTabs, SectionTab } from "../shared/SectionNavTabs";
import { useCallback, useMemo, useState } from "react";

import { AbsoluteDailyPnLChart } from "../dashboard/AbsoluteDailyPnLChart";
import { AssetFilterPanel } from "../shared/AssetFilterPanel";
import AssetLedger from "../AssetLedgerTable";
import { CATEGORY_LABELS } from "@/lib/constants";
import { InteractiveChartSection } from "../InteractiveChartSection";
import PortfolioCharts from "../PortfolioPieCharts";
import { PortfolioPerformanceSection } from "../dashboard/PortfolioPerformanceSection";
import { PortfolioStrategySection } from "../dashboard/PortfolioStrategySection";
import RecentActivityCard from "./assets/RecentActivityCard";
import { SafeActionButton } from "./SafeActionButton";
import { SectionLayout } from "../shared/SectionLayout";
import { SimulatedSnapshot } from "./useDashboardData";
import { SnapshotAnalyticsInput } from "@/lib/chart-helpers";
import StrategyHealthTable from "@/app/portfel/components/StrategyHealthTable";
import { useAbsoluteDailyPnL } from "@/hooks/useAbsoluteDailyPnL";
import { useChartContext } from "../providers/ChartProvider";
import { useSearchParams } from "next/navigation";
import { useSortedAssets } from "@/lib/hooks/useSortedAssets";

interface Props {
	portfolio: PortfolioWithAssets;
	portfolioStatus: CategoryStatus[];
	transactions: Transaction[];
	allPortfoliosWithCash: { id: string; name: string }[];
	isDemo?: boolean;
	snapshots?: SimulatedSnapshot[];
	realSnapshots?: SimulatedSnapshot[];
	fullSnapshots?: SnapshotAnalyticsInput[];
	oldestRealSnapshotDate?: Date;
}

// const DASHBOARD_SECTIONS: SectionTab[] = [
// 	{ id: "section-rebalance", label: "Rebalans", icon: Calculator },
// 	{ id: "section-daily-pnl", label: "Wynik", icon: Banknote },
// 	{ id: "section-cards", label: "Aktywa", icon: History },
// 	{ id: "section-allocation", label: "Alokacja", icon: PieChart },
// 	{ id: "section-growth", label: "Wzrost", icon: ChartArea },
// 	{ id: "section-ledger", label: "Rejestr", icon: ListOrdered },
// ];

const DashboardAnalytics = ({
	portfolio,
	portfolioStatus,
	transactions,
	allPortfoliosWithCash,
	isDemo,
	snapshots = [],
	realSnapshots = [],
	fullSnapshots = [],
	oldestRealSnapshotDate,
}: Props) => {
	const { assets } = portfolio;
	const searchParams = useSearchParams();
	const highlightedId = searchParams.get("newAssetId");

	const { activeRange, handleRangeChange, dataMode, isPending } =
		useChartContext();

	const [hideClosed, setHideClosed] = useState(true);
	const [sortBy, setSortBy] = useState("ACTIVITY");
	const [visibleCount, setVisibleCount] = useState(6);
	const [filterCategory, setFilterCategory] = useState("ALL");

	// Match UTC range-disable thresholds used across dashboard charts
	const isRangeDisabled = useCallback(
		(range: string) => {
			if (dataMode === "SIMULATED" || !oldestRealSnapshotDate) return false;
			const oldestMs = new Date(oldestRealSnapshotDate).getTime();
			if (!Number.isFinite(oldestMs)) return false;

			const now = new Date();
			const daysAvailable = Math.floor((now.getTime() - oldestMs) / 86_400_000);

			switch (range) {
				case "3M":
					return daysAvailable < 30;
				case "YTD": {
					const utcYearStart = Date.UTC(now.getUTCFullYear(), 0, 1);
					const daysSinceYearStart = Math.floor(
						(now.getTime() - utcYearStart) / 86_400_000,
					);
					return daysAvailable < Math.min(30, daysSinceYearStart);
				}
				case "1Y":
					return daysAvailable < 90;
				case "3Y":
					return daysAvailable < 365;
				case "5Y":
					return daysAvailable < 1095;
				default:
					return false;
			}
		},
		[dataMode, oldestRealSnapshotDate],
	);

	const liveTotalValue = useMemo(
		() => assets.reduce((sum, a) => sum + (a.currentValue || 0), 0),
		[assets],
	);

	const liveInvestedValue = useMemo(
		() => assets.reduce((sum, a) => sum + (a.investedCapital || 0), 0),
		[assets],
	);

	// Append live intraday point to real snapshots
	const addLiveSnapshot = useCallback(
		(arr: SimulatedSnapshot[]) => {
			const liveSnapshot: SimulatedSnapshot = {
				id: "LIVE",
				portfolioId: portfolio.id,
				date: new Date(),
				totalValue: liveTotalValue,
				investedValue: liveInvestedValue,
				dailyChange: 0,
				isPositive: true,
			};

			if (!arr || arr.length === 0) return [liveSnapshot];
			return [...arr, liveSnapshot];
		},
		[portfolio.id, liveTotalValue, liveInvestedValue],
	);

	const combinedSnapshots = snapshots;

	const combinedRealSnapshots = useMemo(
		() => addLiveSnapshot(realSnapshots),
		[realSnapshots, addLiveSnapshot],
	);

	const { absoluteChartData } = useAbsoluteDailyPnL(
		combinedSnapshots,
		combinedRealSnapshots,
	);

	const filteredAndSortedAssets = useSortedAssets(
		assets,
		transactions,
		hideClosed,
		sortBy,
		filterCategory,
	);

	const visibleAssets = filteredAndSortedAssets.slice(0, visibleCount);
	const hasMore = visibleCount < filteredAndSortedAssets.length;
	const canCollapse = visibleCount > 6;

	const activeCategories = useMemo(() => {
		const uniqueCats = Array.from(
			new Set(assets.map((a) => a.category).filter(Boolean)),
		) as string[];

		return uniqueCats.map((cat) => ({
			id: cat,
			label: CATEGORY_LABELS[cat as keyof typeof CATEGORY_LABELS] || cat,
		}));
	}, [assets]);

	if (!portfolio || !portfolio.assets) {
		return (
			<div className="flex flex-col items-center justify-center p-20 border border-white/5 rounded-2xl bg-slate-900/20">
				<div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mb-4" />
				<p className="text-slate-400 font-medium tracking-wide text-sm">
					Wczytywanie danych portfela...
				</p>
			</div>
		);
	}

	return (
		<div className="flex flex-col">
			{/* <SectionNavTabs sections={DASHBOARD_SECTIONS} /> */}

			{/* 1. REBALANCING SECTION */}
			{/* <div id="section-rebalance" className="scroll-mt-20">
				<SectionLayout
					title="Przewodnik rebalansowania"
					titleIcon={Calculator}
					subtitle="Zarządzanie strukturą i wagami"
					description="Eksperymentuj z wagami i planuj przyszłe operacje. Wpisz planowaną kwotę wpłaty (lub wypłaty ze znakiem minus), a system obliczy ile kapitału należy przelać na poszczególne kategorie, aby utrzymać idealny balans. Nowy układ możesz natychmiast zapisać jako stały cel portfela."
					action={
						<SafeActionButton
							label="Edytuj Cele"
							icon={Pencil}
							variant="outline"
							isDemo={isDemo}
							className="border-slate-800 bg-slate-800 dark:hover:text-slate-300 text-slate-300 dark:text-theme-primary hover:text-theme-primary"
							href={`/portfolios/edit/${portfolio.id}`}
						/>
					}
				>
					<StrategyHealthTable
						data={portfolioStatus}
						portfolioId={portfolio.id}
					/>
				</SectionLayout>
			</div> */}
			<PortfolioStrategySection
				portfolioId={portfolio.id}
				data={portfolioStatus}
				isDemo={isDemo}
			/>
			{/* 2. NOMINAL DAILY P&L SECTION */}
			{/* <div id="section-daily-pnl" className="scroll-mt-20">
				<SectionLayout
					title="Nominalny Wynik Dzienny"
					titleIcon={Banknote}
					subtitle="Faktyczna kwota wypracowana na rynku"
					description="Wykres przedstawia dokładną kwotę w PLN, o jaką zmieniła się wartość Twoich aktywów danego dnia. Obliczenia ignorują wpłaty i wypłaty z tego dnia."
				>
					<div className="mt-6 relative w-full h-[520px] sm:h-[600px]">
						{isPending && (
							<div className="absolute inset-0 z-40 bg-slate-950/40 backdrop-blur-[2px] rounded-2xl transition-all duration-300 flex items-center justify-center">
								<div className="flex flex-col items-center gap-3 bg-slate-900/90 border border-slate-700/50 p-4 rounded-2xl shadow-2xl">
									<Loader2 className="w-8 h-8 text-blue-500 animate-spin" />
									<span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
										Przeliczanie...
									</span>
								</div>
							</div>
						)}

						<AbsoluteDailyPnLChart
							data={absoluteChartData}
							tabLayout={false}
							activeRange={activeRange}
							onRangeChange={handleRangeChange}
							dataMode={dataMode}
							isRangeDisabled={isRangeDisabled}
						/>
					</div>
				</SectionLayout>
			</div> */}

			<div id="section-analysis" className="scroll-mt-20">
				<PortfolioPerformanceSection
					absoluteChartData={absoluteChartData}
					transactions={transactions}
					assets={portfolio.assets.filter((a) => a.category !== "CASH")}
					snapshots={
						fullSnapshots && fullSnapshots.length > 0
							? fullSnapshots
							: realSnapshots
					}
					isRangeDisabled={isRangeDisabled}
				/>
			</div>

			{/* 3. ASSET CARDS SECTION */}
			<div id="section-cards" className="scroll-mt-20">
				<SectionLayout
					title="Karty Aktywów"
					titleIcon={History}
					subtitle="Twoje pozycje"
					description="Błyskawiczny podgląd na aktualny stan posiadania, posortowany według ostatniej aktywności na rynku."
					subtitleIcon={ListOrdered}
					action={
						<SafeActionButton
							label="Dodaj Aktywo"
							icon={Plus}
							isDemo={isDemo}
							variant="outline"
							className="border-slate-800 bg-slate-800 dark:hover:text-slate-300 text-slate-300 dark:text-theme-primary hover:text-theme-primary"
							href={`/dashboard/${portfolio.id}/add-asset`}
						/>
					}
				>
					<div className="flex flex-col gap-4 md:gap-8">
						<AssetFilterPanel
							hideClosed={hideClosed}
							onToggleHideClosed={() => setHideClosed(!hideClosed)}
							sortBy={sortBy}
							onSortChange={setSortBy}
							sortOptions={[
								{ id: "ACTIVITY", label: "Ostatnia aktywność" },
								{ id: "PROFIT", label: "Zysk PLN" },
								{ id: "PROFIT_PCT", label: "Zysk %" },
								{ id: "CATEGORY", label: "Kategoria" },
								{ id: "ALPHA", label: "A-Z" },
								{ id: "VALUE", label: "Wartość" },
							]}
							filterCategory={filterCategory}
							onCategoryChange={setFilterCategory}
							availableCategories={activeCategories}
						/>

						<div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
							{filteredAndSortedAssets.length === 0 ? (
								<div className="col-span-full flex flex-col items-center justify-center p-8 border border-white/5 rounded-xl bg-slate-900/30 text-center w-full">
									<p className="text-sm font-medium text-slate-300">
										Brak wyników
									</p>
									<p className="text-xs text-slate-500 mt-2">
										Nie znaleziono aktywów spełniających te filtry.
									</p>
								</div>
							) : (
								visibleAssets.map((asset) => (
									<RecentActivityCard
										asset={asset}
										isHighlighted={asset.id === highlightedId}
										key={asset.id}
										isDemo={isDemo}
										activityDate={asset.lastActivityDate}
									/>
								))
							)}
						</div>

						{(hasMore || canCollapse) && (
							<div className="flex gap-2 w-full mt-2">
								{hasMore && (
									<button
										onClick={() => setVisibleCount((prev) => prev + 6)}
										className="flex-1 h-12 rounded-xl bg-theme-soft border border-blue-500/20 hover:bg-blue-500/20 text-[10px] font-bold uppercase tracking-widest text-theme-primary transition-all flex items-center justify-center"
									>
										Pokaż więcej (
										{filteredAndSortedAssets.length - visibleCount})
									</button>
								)}
								{canCollapse && (
									<button
										onClick={() => setVisibleCount(6)}
										className="px-6 h-12 rounded-xl bg-black/5 dark:bg-white/5 border border-t-border-subtle hover:border-t-border hover:bg-t-hover text-[10px] font-bold uppercase tracking-widest text-t-text-secondary transition-all flex items-center justify-center"
									>
										Zwiń widok
									</button>
								)}
							</div>
						)}
					</div>
				</SectionLayout>
			</div>

			{/* 4. ALLOCATION CHARTS SECTION */}
			{/* <div id="section-allocation" className="scroll-mt-20">
				<SectionLayout
					title="Strategia Alokacji"
					titleIcon={PieChart}
					subtitle="Wizualizacja portfela"
					description="Modelowa alokacja w zestawieniu z rzeczywistym stanem posiadania."
					subtitleIcon={ChartArea}
					action={
						<SafeActionButton
							label="Edytuj Cele"
							icon={Pencil}
							variant="outline"
							isDemo={isDemo}
							className="border-slate-800 bg-slate-800 text-slate-300 hover:text-theme-primary"
							href={`/portfolios/edit/${portfolio.id}`}
						/>
					}
				>
					<PortfolioCharts data={portfolioStatus} />
				</SectionLayout>
			</div> */}

			{/* 5. GROWTH & DEPOSITS CHART SECTION */}
			{/* <div id="section-growth" className="scroll-mt-20">
				<SectionLayout
					title="Analiza Wzrostu i Depozytów"
					titleIcon={ChartArea}
					subtitle="Wydajność kapitału"
					description="Skumulowany wkład vs bieżąca wycena oraz historia wpłat."
					subtitleIcon={TrendingUp}
				>
					<InteractiveChartSection
						transactions={transactions}
						assets={portfolio.assets.filter((a) => a.category !== "CASH")}
						snapshots={
							fullSnapshots && fullSnapshots.length > 0
								? fullSnapshots
								: realSnapshots
						}
					/>
				</SectionLayout>
			</div> */}

			{/* 6. ASSET LEDGER TABLE SECTION */}
			<div id="section-ledger" className="scroll-mt-20">
				<SectionLayout
					title="Szczegółowy Rejestr Aktywów"
					titleIcon={ListOrdered}
					subtitle="Lista pozycji z portfela"
					description="Zestawienie średniej ceny zakupu, liczby jednostek i wyniku P&L."
					subtitleIcon={TableProperties}
					action={
						<SafeActionButton
							label="Nowe Aktywo"
							icon={Plus}
							isDemo={isDemo}
							variant="outline"
							className="border-slate-800 bg-slate-800 text-slate-300 hover:text-theme-primary"
							href={`/dashboard/${portfolio.id}/add-asset`}
						/>
					}
				>
					<AssetLedger
						portfolio={portfolio}
						allPortfoliosWithCash={allPortfoliosWithCash}
						isDemo={isDemo}
					/>
				</SectionLayout>
			</div>
		</div>
	);
};

export default DashboardAnalytics;
