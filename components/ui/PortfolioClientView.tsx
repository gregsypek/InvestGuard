"use client";

import {
	Briefcase,
	ChevronLeft,
	LineChart,
	PieChart,
	Plus,
} from "lucide-react";
import {
	PortfolioSnapshotRecord,
	aggregatePortfolioSnapshots,
} from "@/lib/chart-helpers";
import { SectionNavTabs, SectionTab } from "../shared/SectionNavTabs";
import { useCallback, useMemo, useState } from "react";

import { CATEGORY_LABELS } from "@/lib/constants";
import { CategoryTable } from "../CategoryTable";
import Link from "next/link";
import PortfolioOrbitCarousel from "../PortfolioOrbitCarousel";
import { PortfolioWithAssets } from "@/lib/types";
import { PortfoliosAnalysisSection } from "../dashboard/PortfolioAnalysisSection";
// import { PortfoliosAnalysisSection } from "../dashboard/PortfoliosAnalysisSection";
import { PortfoliosHeader } from "@/components/PortfoliosHeader";
import { SafeActionButton } from "./SafeActionButton";
import { SectionLayout } from "../shared/SectionLayout";
import { SimulatedSnapshot } from "./useDashboardData";
import { cn } from "@/lib/utils";
import { useChartContext } from "../providers/ChartProvider";
import { usePortfoliosComparison } from "@/hooks/usePortfoliosComparison";

interface Props {
	portfolios: PortfolioWithAssets[];
	isDemo?: boolean;
	portfolioId?: string;
	defaultPortfolioId?: string | null;
	// Kept optional for backwards compatibility with callers like /demo
	categoryTotals?: Record<string, number>;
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
	{ id: "section-analysis", label: "Analiza", icon: LineChart },
	{ id: "section-allocation", label: "Alokacja", icon: PieChart },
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

	// Single global portfolio scope shared across hero stats and all analysis sections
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

	const isAllSelected = headerSelectedIds.includes("ALL");

	const selectedPortfolios = useMemo(() => {
		if (isAllSelected) return portfolios;
		const matches = portfolios.filter((p) => headerSelectedIds.includes(p.id));
		return matches.length > 0 ? matches : portfolios;
	}, [isAllSelected, headerSelectedIds, portfolios]);

	// Always compute total across all portfolios so share % on cards sums to 100%
	const allPortfoliosTotalValue = useMemo(
		() =>
			portfolios.reduce(
				(sum, p) =>
					sum + p.assets.reduce((s, a) => s + (a.currentValue || 0), 0),
				0,
			),
		[portfolios],
	);

	const headerDynamicStats = useMemo(() => {
		if (isAllSelected && globalStats) {
			return {
				totalValue: globalStats.totalValue || 0,
				portfoliosCount: globalStats.portfoliosCount || 0,
				assetsCount: globalStats.assetsCount || 0,
			};
		}

		let totalVal = 0;
		let assetsCnt = 0;

		selectedPortfolios.forEach((p) => {
			assetsCnt += p.assets.length;
			p.assets.forEach((a) => {
				totalVal += a.currentValue || 0;
			});
		});

		return {
			totalValue: totalVal,
			portfoliosCount: selectedPortfolios.length,
			assetsCount: assetsCnt,
		};
	}, [isAllSelected, globalStats, selectedPortfolios]);

	const { portfoliosComparisonData } = usePortfoliosComparison(
		portfolios,
		snapshots,
		realSnapshots,
	);

	const selectedAssets = useMemo(
		() => selectedPortfolios.flatMap((p) => p.assets),
		[selectedPortfolios],
	);

	const selectedTotalValue = useMemo(
		() => selectedAssets.reduce((sum, a) => sum + (a.currentValue || 0), 0),
		[selectedAssets],
	);

	// Category allocation stats excluding empty zero-balance rows (e.g. idle CASH = 0)
	const categoryStats = useMemo(() => {
		const stats: Record<string, { value: number; invested: number }> = {};

		selectedAssets.forEach((asset) => {
			const hasBalance =
				(asset.currentValue || 0) !== 0 || (asset.investedCapital || 0) !== 0;
			if ((asset.quantity > 0 || asset.category === "CASH") && hasBalance) {
				const cat = asset.category || "UNKNOWN";
				if (!stats[cat]) stats[cat] = { value: 0, invested: 0 };

				stats[cat].value += asset.currentValue || 0;
				stats[cat].invested += asset.investedCapital || 0;
			}
		});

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
	}, [selectedAssets]);

	// Exclude standalone cash-only portfolios when viewing ALL alongside investment portfolios
	const growthPortfolios = useMemo(() => {
		if (isAllSelected) {
			const investmentPortfolios = portfolios.filter(
				(p) => !isCashOnlyPortfolio(p),
			);
			return investmentPortfolios.length > 0
				? investmentPortfolios
				: portfolios;
		}
		return selectedPortfolios;
	}, [isAllSelected, portfolios, selectedPortfolios]);

	const growthAssets = useMemo(
		() => growthPortfolios.flatMap((p) => p.assets),
		[growthPortfolios],
	);

	const growthTransactions = useMemo(
		() => growthPortfolios.flatMap((p) => p.transactionHistories || []),
		[growthPortfolios],
	);

	const growthPortfolioGroups = useMemo(
		() =>
			growthPortfolios.map((p) => ({
				id: p.id,
				transactions: p.transactionHistories || [],
				assets: p.assets.filter((a) => a.category !== "CASH"),
			})),
		[growthPortfolios],
	);

	const growthSnapshots = useMemo(() => {
		if (!Array.isArray(fullSnapshots) || fullSnapshots.length === 0) return [];
		const activeIds = new Set(growthPortfolios.map((p) => p.id));
		const filteredSnaps = fullSnapshots.filter((s) =>
			activeIds.has(s.portfolioId),
		);
		return growthPortfolios.length === 1
			? filteredSnaps
			: aggregatePortfolioSnapshots(filteredSnaps);
	}, [fullSnapshots, growthPortfolios]);

	const scopeLabel = isAllSelected
		? "Wszystkie"
		: selectedPortfolios.length === 1
			? selectedPortfolios[0].name
			: `Wybrane (${selectedPortfolios.length})`;

	const addAssetPortfolioId =
		selectedPortfolios.length === 1
			? selectedPortfolios[0].id
			: (initialPortfolioId ?? defaultPortfolioId ?? portfolios[0]?.id ?? null);

	const portfolioGridCols =
		portfolios.length === 1
			? "md:grid-cols-1 md:max-w-xl"
			: portfolios.length === 2
				? "md:grid-cols-2"
				: "md:grid-cols-2 xl:grid-cols-3";

	const actionButtonClass =
		"border-t-border bg-t-bg-panel text-t-text-primary hover:text-theme-primary";

	const growthAssetsNonCash = useMemo(
		() => growthAssets.filter((a) => a.category !== "CASH"),
		[growthAssets],
	);

	return (
		<>
			<div className="mb-8 md:mb-10">
				<PortfoliosHeader
					title={isDemo ? "Portfele Demo" : "Twoje Portfele"}
					totalValue={headerDynamicStats.totalValue}
					portfoliosCount={headerDynamicStats.portfoliosCount}
					assetsCount={headerDynamicStats.assetsCount}
					portfolios={portfolios}
					selectedIds={headerSelectedIds}
					togglePortfolio={handleToggleHeaderPortfolio}
					customBreadcrumbs={
						<nav className="text-[10px] sm:text-xs md:text-sm text-t-text-tertiary flex items-center gap-1.5 flex-wrap">
							{fromOverview && (
								<>
									<Link
										href="/"
										className="inline-flex items-center transition-opacity text-theme-primary hover:opacity-80 cursor-pointer font-medium mr-0.5"
									>
										<ChevronLeft className="h-4 w-4" />
										<span>Przegląd inwestycji</span>
									</Link>
									<span aria-hidden="true">/</span>
								</>
							)}
							<span>Twoje Portfele</span>
							<span aria-hidden="true">/</span>
							<span className="text-theme-primary font-semibold">
								{scopeLabel}
							</span>
						</nav>
					}
				/>
			</div>

			<div className="flex flex-col">
				<SectionNavTabs sections={PORTFOLIOS_SECTIONS} />

				{/* SEKCJA 1: Zarządzanie Portfelami */}
				<div id="section-portfolios" className="scroll-mt-20">
					<SectionLayout
						title="Zarządzanie Portfelami"
						titleIcon={Briefcase}
						subtitle="Lista Portfeli"
						description="Przeglądaj, edytuj i dodawaj portfele. Użyj przełączników w nagłówku powyżej, aby przefiltrować wszystkie sekcje analityczne naraz."
						action={
							<SafeActionButton
								label="Dodaj Nowy Portfel"
								icon={Plus}
								isDemo={isDemo}
								variant="outline"
								href="/portfolios/new"
								className={actionButtonClass}
							/>
						}
					>
						<div className="w-full min-w-0">
							<div
								className={cn(
									"flex overflow-x-auto pb-4 justify-start gap-4 snap-x snap-mandatory no-scrollbar -mx-4 px-4",
									"md:grid md:overflow-visible md:snap-none md:mx-0 md:px-0 md:pb-0 md:gap-5",
									portfolioGridCols,
								)}
							>
								<PortfolioOrbitCarousel
									portfolios={portfolios}
									isDemo={isDemo}
									defaultPortfolioId={defaultPortfolioId}
									totalAllPortfoliosValue={allPortfoliosTotalValue}
									// dimmedIds={
									// 	isAllSelected
									// 		? []
									// 		: portfolios
									// 				.filter((p) => !headerSelectedIds.includes(p.id))
									// 				.map((p) => p.id)
									// }
								/>
							</div>
						</div>
					</SectionLayout>
				</div>

				{/* SECTION 2: Unified Analysis Hub (4 tabs) */}
				<div id="section-analysis" className="scroll-mt-20">
					<PortfoliosAnalysisSection
						portfolios={portfolios}
						selectedPortfoliosCount={selectedPortfolios.length}
						selectedAssets={selectedAssets}
						selectedTotalValue={selectedTotalValue}
						allPortfoliosTotalValue={allPortfoliosTotalValue}
						categoryStats={categoryStats}
						comparisonData={portfoliosComparisonData}
						activePortfolioIds={headerSelectedIds}
						growthTransactions={growthTransactions}
						growthAssets={growthAssetsNonCash}
						growthSnapshots={growthSnapshots}
						growthPortfolioGroups={growthPortfolioGroups}
						scopeLabel={scopeLabel}
						isDemo={isDemo}
						addAssetPortfolioId={addAssetPortfolioId}
						isRangeDisabled={isRangeDisabled}
					/>
				</div>
				{/* SECTION 3: Category Allocation Table */}
				<div id="section-allocation" className="scroll-mt-20">
					<SectionLayout
						title="Tabela Alokacji"
						titleIcon={PieChart}
						subtitle={`Skład i wynik kategorii · Zakres: ${scopeLabel}`}
						description="Dokładne zestawienie procentowe i kwotowe aktywnych kategorii w wybranym zakresie."
						action={
							addAssetPortfolioId && (
								<SafeActionButton
									label="Dodaj Aktywo"
									icon={Plus}
									isDemo={isDemo}
									variant="outline"
									href={`/dashboard/${addAssetPortfolioId}/add-asset`}
									className={actionButtonClass}
								/>
							)
						}
					>
						<CategoryTable
							data={categoryStats}
							totalValue={selectedTotalValue}
						/>
					</SectionLayout>
				</div>
			</div>
		</>
	);
}
