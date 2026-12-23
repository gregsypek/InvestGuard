"use client";

import {
	BarChart2,
	Briefcase,
	ChartArea,
	ChevronLeft,
	Globe,
	PieChart,
	Plus,
	TrendingUp,
	WalletCards,
} from "lucide-react";
import {
	PortfolioSnapshotRecord,
	aggregatePortfolioSnapshots,
} from "@/lib/chart-helpers";
import { SectionNavTabs, SectionTab } from "../shared/SectionNavTabs";
import { useCallback, useMemo, useState } from "react";

import { AssetFilterPanel } from "../shared/AssetFilterPanel";
import { CATEGORY_LABELS } from "@/lib/constants";
import { CategoryTable } from "@/components/CategoryTable";
import GlobalAnalyticsCharts from "./GlobalAnalyticsCharts";
import { InteractiveChartSection } from "../InteractiveChartSection";
import Link from "next/link";
import PortfolioCard from "@/components/PortfolioCard";
import { PortfolioWithAssets } from "@/lib/types";
import { PortfoliosComparisonChart } from "../dashboard/PortfoliosComparisonChart";
import { PortfoliosHeader } from "@/components/PortfoliosHeader";
import { SafeActionButton } from "./SafeActionButton";
import { SectionLayout } from "../shared/SectionLayout";
import { SimulatedSnapshot } from "./useDashboardData";
import { cn } from "@/lib/utils";
import { useChartContext } from "../providers/ChartProvider";
import { usePortfoliosComparison } from "@/hooks/usePortfoliosComparison";

// Add fullSnapshots to Props interface:
interface Props {
	portfolios: PortfolioWithAssets[];
	isDemo?: boolean;
	portfolioId?: string;
	defaultPortfolioId?: string | null;
	categoryTotals: Record<string, number>;
	snapshots?: SimulatedSnapshot[];
	realSnapshots?: SimulatedSnapshot[];
	fullSnapshots?: PortfolioSnapshotRecord[];
	oldestRealSnapshotDate?: Date;
	globalStats?: {
		totalValue: number;
		portfoliosCount: number;
		assetsCount: number;
	};
	fromOverview?: boolean;
}

const PORTFOLIOS_SECTIONS: SectionTab[] = [
	{ id: "section-portfolios", label: "Portfele", icon: Briefcase },
	{ id: "section-race", label: "Wyścig", icon: WalletCards },
	{ id: "section-structure", label: "Struktura", icon: BarChart2 },
	{ id: "section-growth", label: "Wzrost", icon: ChartArea },
	{ id: "section-allocation", label: "Alokacja", icon: Globe },
];

// Helper placed outside the component to avoid recreating on every render
const isCashOnlyPortfolio = (portfolio: PortfolioWithAssets): boolean => {
	const hasNonCashAsset = portfolio.assets.some((a) => a.category !== "CASH");
	const hasNonCashTx = (portfolio.transactionHistories || []).some(
		(t) => t.category !== "CASH",
	);
	return !hasNonCashAsset && !hasNonCashTx;
};

export default function PortfoliosClientView({
	portfolios,
	portfolioId: initialPortfolioId,
	isDemo = false,
	defaultPortfolioId,
	snapshots,
	realSnapshots = [],
	fullSnapshots = [],
	oldestRealSnapshotDate,
	globalStats,
	fromOverview = false,
}: Props) {
	// 1. Zaciągamy z kontekstu tylko to, czego potrzebujemy na tej stronie
	const { chartMode, activeRange, handleRangeChange, setChartMode } =
		useChartContext();

	// Match UTC range-disable thresholds used in useDashboardData
	const isRangeDisabled = (range: string) => {
		if (!oldestRealSnapshotDate) return false;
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
	};
	// 🚀 ZMIANA: Zastępujemy router lokalnym stanem. Wybrany portfel w Headerze to teraz niezależny byt.
	const [headerSelectedIds, setHeaderSelectedIds] = useState<string[]>(["ALL"]);

	const handleToggleHeaderPortfolio = useCallback((id: string) => {
		setHeaderSelectedIds((prev) => {
			if (id === "ALL") return ["ALL"];
			const next = prev.filter((c) => c !== "ALL");
			if (next.includes(id)) {
				const filtered = next.filter((c) => c !== id);
				return filtered.length === 0 ? ["ALL"] : filtered;
			}
			return [...next, id];
		});
	}, []);

	// 🚀 NOWOŚĆ: Przeliczanie statystyk w locie na podstawie zaklikanych kafelków w Headerze
	const headerDynamicStats = useMemo(() => {
		// Jeśli zaznaczono "ALL", bierzemy wszystko co wyliczył szybki Serwer
		if (headerSelectedIds.includes("ALL")) {
			return {
				totalValue: globalStats?.totalValue || 0,
				portfoliosCount: globalStats?.portfoliosCount || 0,
				assetsCount: globalStats?.assetsCount || 0,
			};
		}

		// W przeciwnym razie - przeliczamy tylko te wybrane!
		const activePortfolios = portfolios.filter((p) =>
			headerSelectedIds.includes(p.id),
		);

		let totalVal = 0;
		let assetsCnt = 0;

		activePortfolios.forEach((p) => {
			assetsCnt += p.assets.length;
			p.assets.forEach((a) => {
				totalVal += a.currentValue || 0;
			});
		});

		return {
			totalValue: totalVal,
			portfoliosCount: activePortfolios.length,
			assetsCount: assetsCnt,
		};
	}, [headerSelectedIds, portfolios, globalStats]);
	// 3. Wyliczamy dane dla wykresu "Wyścig Portfeli"
	const { portfoliosComparisonData } = usePortfoliosComparison(
		portfolios,
		snapshots,
		realSnapshots,
	);

	// === BRAKUJĄCE STANY LOKALNE ===
	const [chartsPortfolioId, setChartsPortfolioId] = useState<string>("ALL");
	const [chartsHideClosed, setChartsHideClosed] = useState(true);
	const [chartsSortBy, setChartsSortBy] = useState("VALUE");
	const [chartsFilterCategory, setChartsFilterCategory] = useState("ALL");

	const [tablePortfolioId, setTablePortfolioId] = useState<string>("ALL");
	const [growthPortfolioId, setGrowthPortfolioId] = useState<string>("ALL");

	// === BRAKUJĄCA TABLICA OPCJI PORTFELI ===
	const portfolioOptions = useMemo(() => {
		return [
			{ id: "ALL", label: "Wszystkie portfele" },
			...portfolios.map((p) => ({ id: p.id, label: p.name })),
		];
	}, [portfolios]);

	// --- LOGIKA: STRUKTURA INWESTYCJI ---
	const chartsAssets = useMemo(() => {
		return chartsPortfolioId === "ALL"
			? portfolios.flatMap((p) => p.assets)
			: portfolios.find((p) => p.id === chartsPortfolioId)?.assets || [];
	}, [portfolios, chartsPortfolioId]);

	const chartsTotalValue = useMemo(
		() => chartsAssets.reduce((sum, a) => sum + (a.currentValue || 0), 0),
		[chartsAssets],
	);

	const chartsActiveCategories = useMemo(() => {
		const uniqueCats = Array.from(
			new Set(chartsAssets.map((a) => a.category).filter(Boolean)),
		) as string[];
		return uniqueCats.map((cat) => ({
			id: cat,
			label: CATEGORY_LABELS[cat as keyof typeof CATEGORY_LABELS] || cat,
		}));
	}, [chartsAssets]);

	// --- LOGIKA: TABELA ALOKACJI ---
	const tableAssets = useMemo(() => {
		return tablePortfolioId === "ALL"
			? portfolios.flatMap((p) => p.assets)
			: portfolios.find((p) => p.id === tablePortfolioId)?.assets || [];
	}, [portfolios, tablePortfolioId]);

	const tableTotalValue = useMemo(
		() => tableAssets.reduce((sum, a) => sum + (a.currentValue || 0), 0),
		[tableAssets],
	);

	// 🚀 ZMIANA: Zbieramy pełne dane dla kategorii (Wartość, Zysk PLN, Zysk %)
	const tableCategoryStats = useMemo(() => {
		const stats: Record<string, { value: number; invested: number }> = {};

		tableAssets.forEach((asset) => {
			if (asset.quantity > 0 || asset.category === "CASH") {
				const cat = asset.category || "UNKNOWN";
				if (!stats[cat]) stats[cat] = { value: 0, invested: 0 };

				stats[cat].value += asset.currentValue || 0;
				stats[cat].invested += asset.investedCapital || 0;
			}
		});

		// Przekształcamy to w tablicę gotową do sortowania i renderowania
		return Object.entries(stats).map(([category, data]) => {
			const profitPLN = data.value - data.invested;
			const profitPct =
				data.invested > 0 ? (profitPLN / data.invested) * 100 : 0;

			return {
				category,
				value: data.value,
				profitPLN,
				profitPct,
			};
		});
	}, [tableAssets]);

	// --- LOGIKA: ANALIZA WZROSTU ---
	const growthPortfolios = useMemo(() => {
		if (growthPortfolioId === "ALL") {
			// Exclude standalone cash-only portfolios from combined investment cash flows
			const investmentPortfolios = portfolios.filter(
				(p) => !isCashOnlyPortfolio(p),
			);
			return investmentPortfolios.length > 0
				? investmentPortfolios
				: portfolios;
		}
		return portfolios.filter((p) => p.id === growthPortfolioId);
	}, [portfolios, growthPortfolioId]);

	const growthAssets = useMemo(() => {
		return growthPortfolios.flatMap((p) => p.assets);
	}, [growthPortfolios]);

	const growthTransactions = useMemo(() => {
		return growthPortfolios.flatMap((p) => p.transactionHistories || []);
	}, [growthPortfolios]);

	const growthPortfolioGroups = useMemo(() => {
		return growthPortfolios.map((p) => ({
			id: p.id,
			transactions: p.transactionHistories || [],
			assets: p.assets.filter((a) => a.category !== "CASH"),
		}));
	}, [growthPortfolios]);

	const growthSnapshots = useMemo(() => {
		if (!Array.isArray(fullSnapshots) || fullSnapshots.length === 0) return [];
		if (growthPortfolioId === "ALL") {
			const activeIds = new Set(growthPortfolios.map((p) => p.id));
			const filteredSnaps = fullSnapshots.filter((s) =>
				activeIds.has(s.portfolioId),
			);
			return aggregatePortfolioSnapshots(filteredSnaps);
		}
		return fullSnapshots.filter((s) => s.portfolioId === growthPortfolioId);
	}, [fullSnapshots, growthPortfolioId, growthPortfolios]);
	// --- KOMPONENT POMOCNICZY: Minimalistyczny selektor do nagłówków sekcji ---
	const renderInlinePortfolioSelector = (
		value: string,
		onChange: (val: string) => void,
	) => (
		<div className="flex items-center gap-2 bg-black/5 dark:bg-white/5 border border-t-border-subtle rounded-lg px-2 py-1.5 focus-within:border-t-border transition-colors w-full sm:w-auto shrink-0">
			<span className="hidden sm:inline-block text-[10px] font-bold text-slate-500 uppercase tracking-widest shrink-0">
				Zakres:
			</span>
			<select
				value={value}
				onChange={(e) => onChange(e.target.value)}
				className="bg-transparent text-t-text-primary text-[10px] font-bold uppercase tracking-widest outline-none cursor-pointer truncate w-full"
			>
				{portfolioOptions.map((opt) => (
					<option key={opt.id} value={opt.id} className="bg-t-bg-panel">
						{opt.label}
					</option>
				))}
			</select>
		</div>
	);

	return (
		<>
			{/*  Header pokazuje wyłącznie przeliczone lokalnie statystyki */}
			<div className="mb-8 md:mb-10">
				<PortfoliosHeader
					title={isDemo ? "Portfele Demo" : "Moje Portfele"}
					// Zasilamy go dynamicznymi wartościami
					totalValue={headerDynamicStats.totalValue}
					portfoliosCount={headerDynamicStats.portfoliosCount}
					assetsCount={headerDynamicStats.assetsCount}
					portfolios={portfolios}
					selectedIds={headerSelectedIds}
					togglePortfolio={handleToggleHeaderPortfolio}
					customBreadcrumbs={
						<nav className="text-[10px] sm:text-xs md:text-sm text-slate-400 italic flex items-center gap-1.5 flex-wrap">
							{fromOverview && (
								<>
									<Link
										href="/"
										className="inline-flex items-center transition-opacity text-theme-primary hover:opacity-80 cursor-pointer font-medium mr-0.5"
									>
										<ChevronLeft className="h-4 w-4" />
										<span>Przegląd inwestycji</span>
									</Link>
									<span className="text-slate-500">/</span>
								</>
							)}
							<span>Twoje Portfele</span>
							<span className="text-slate-500">/</span>
							<span className="text-theme-primary font-medium lowercase italic">
								{headerSelectedIds.includes("ALL")
									? "Wszystkie"
									: headerSelectedIds.length === 1
										? portfolios.find((p) => p.id === headerSelectedIds[0])
												?.name
										: "Wybrane"}
							</span>
						</nav>
					}
				/>
			</div>
			<div className="flex flex-col">
				<SectionNavTabs sections={PORTFOLIOS_SECTIONS} />

				{/* SEKCJA 1: Twoje Portfele */}
				<div id="section-portfolios" className="scroll-mt-20">
					<SectionLayout
						title="Zarządzanie Portfelami"
						titleIcon={Briefcase}
						subtitle="Lista Portfeli"
						description="Przeglądaj, edytuj i dodawaj nowe portfele do swojego konta."
						action={
							<SafeActionButton
								label="Dodaj Nowy Portfel"
								icon={Plus}
								isDemo={isDemo}
								variant="outline"
								href="/portfolios/new"
								className="border-slate-800 bg-slate-800 dark:hover:text-slate-300 text-slate-300 dark:text-theme-primary hover:text-theme-primary"
							/>
						}
					>
						<div className="w-full min-w-0">
							<div
								className={cn(
									"flex overflow-x-auto pb-6 justify-start gap-4 snap-x snap-mandatory no-scrollbar -mx-4 px-4",
									"md:grid md:grid-cols-2 xl:grid-cols-3 md:overflow-visible md:snap-none md:mx-0 md:px-0 md:pb-0 md:gap-6",
								)}
							>
								{portfolios.map((p) => (
									<div
										key={p.id}
										className={cn(
											"min-w-[290px] sm:min-w-[320px] flex snap-start shrink-0",
											"md:min-w-0 md:w-full md:shrink",
										)}
									>
										<PortfolioCard
											portfolio={p}
											isDemo={isDemo}
											defaultPortfolioId={defaultPortfolioId}
										/>
									</div>
								))}
							</div>
						</div>
					</SectionLayout>
				</div>

				{/* SEKCJA 2: Wyścig Portfeli */}
				<div id="section-race" className="scroll-mt-20">
					<SectionLayout
						title="Wyścig Portfeli"
						titleIcon={WalletCards}
						subtitle="Porównanie Strategii"
						description="Zestawienie wyników poszczególnych portfeli. Przełączaj tryb kwotowy i procentowy (%) w prawym górnym rogu wykresu, a zakres czasu wybieraj poniżej."
					>
						<div className="mt-6 w-full h-[520px] sm:h-[600px]">
							<PortfoliosComparisonChart
								data={portfoliosComparisonData}
								portfolios={portfolios}
								activeIds={portfolios.map((p) => p.id)}
								chartMode={chartMode}
								setChartMode={setChartMode}
								dataMode="REAL"
								activeRange={activeRange}
								onRangeChange={handleRangeChange}
								isRangeDisabled={isRangeDisabled}
							/>
						</div>
					</SectionLayout>
				</div>

				{/* SEKCJA 3: Struktura Inwestycji */}
				<div id="section-structure" className="scroll-mt-20">
					<SectionLayout
						title="Struktura Inwestycji"
						titleIcon={BarChart2}
						subtitle="Analiza Wizualna"
						description="Przegląd alokacji i największych pozycji dla wybranego zakresu."
					>
						<AssetFilterPanel
							selectedPortfolioId={chartsPortfolioId}
							onPortfolioChange={setChartsPortfolioId}
							portfolioOptions={portfolioOptions}
							hideClosed={chartsHideClosed}
							onToggleHideClosed={() => setChartsHideClosed(!chartsHideClosed)}
							sortBy={chartsSortBy}
							onSortChange={setChartsSortBy}
							sortOptions={[
								{ id: "VALUE", label: "Wartość" },
								{ id: "PROFIT", label: "Zysk PLN" },
								{ id: "PROFIT_PCT", label: "Zysk %" },
							]}
							filterCategory={chartsFilterCategory}
							onCategoryChange={setChartsFilterCategory}
							availableCategories={chartsActiveCategories}
						/>

						<div className="mt-6">
							<GlobalAnalyticsCharts
								assets={chartsAssets}
								totalValue={chartsTotalValue}
								hideClosed={chartsHideClosed}
								sortBy={chartsSortBy}
								filterCategory={chartsFilterCategory}
							/>
						</div>
					</SectionLayout>
				</div>

				{/* SEKCJA 4: Analiza Wzrostu i Depozytów */}
				<div id="section-growth" className="scroll-mt-20">
					<SectionLayout
						title="Analiza Wzrostu i Depozytów"
						titleIcon={ChartArea}
						subtitle="Wydajność kapitału"
						description="Skumulowany wkład vs bieżąca wycena oraz historia wpłat."
						subtitleIcon={TrendingUp}
						action={renderInlinePortfolioSelector(
							growthPortfolioId,
							setGrowthPortfolioId,
						)}
					>
						<InteractiveChartSection
							transactions={growthTransactions}
							assets={growthAssets.filter((a) => a.category !== "CASH")}
							snapshots={growthSnapshots}
							portfolioGroups={growthPortfolioGroups}
						/>
					</SectionLayout>
				</div>

				{/* SEKCJA 5: Tabela Alokacji */}
				<div id="section-allocation" className="scroll-mt-20">
					<SectionLayout
						title="Tabela Alokacji"
						titleIcon={Globe}
						subtitle="Skład i Zdrowie Portfeli"
						description="Dokładne zestawienie procentowe i kwotowe wybranych aktywów."
						subtitleIcon={PieChart}
						action={
							<div className="flex flex-col-reverse sm:flex-row items-end sm:items-center gap-3">
								{renderInlinePortfolioSelector(
									tablePortfolioId,
									setTablePortfolioId,
								)}
								{initialPortfolioId && (
									<SafeActionButton
										label="Dodaj Aktywo"
										icon={Plus}
										isDemo={isDemo}
										variant="outline"
										href={`/dashboard/${initialPortfolioId}/add-asset`}
										className="border-slate-800 bg-slate-800 dark:hover:text-slate-300 text-slate-300 dark:text-theme-primary hover:text-theme-primary"
									/>
								)}
							</div>
						}
					>
						<CategoryTable
							data={tableCategoryStats}
							totalValue={tableTotalValue}
						/>
					</SectionLayout>
				</div>
			</div>
		</>
	);
}
