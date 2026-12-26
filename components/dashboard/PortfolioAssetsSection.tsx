"use client";

import {
	Banknote,
	History,
	ListOrdered,
	Plus,
	TableProperties,
	TrendingUp,
	WalletCards,
} from "lucide-react";
import { PortfolioWithAssets, Transaction } from "@/lib/types";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useMemo, useState } from "react";

import AccordionInfo from "../shared/AccordionInfo";
import { AssetFilterPanel } from "../shared/AssetFilterPanel";
import AssetLedger from "../AssetLedgerTable";
import { CATEGORY_LABELS } from "@/lib/constants";
import RecentActivityCard from "../ui/assets/RecentActivityCard";
import { SafeActionButton } from "../ui/SafeActionButton";
import { SectionLayout } from "../shared/SectionLayout";
import { cn } from "@/lib/utils";
import { useChartContext } from "../providers/ChartProvider";
import { useSortedAssets } from "@/lib/hooks/useSortedAssets";

type AssetsTab = "CARDS" | "LEDGER";

interface PortfolioAssetsSectionProps {
	portfolio: PortfolioWithAssets;
	transactions: Transaction[];
	allPortfoliosWithCash: { id: string; name: string }[];
	highlightedId?: string | null;
	isDemo?: boolean;
	className?: string;
}

const TABS = [
	{ id: "CARDS", icon: History, label: "Karty Aktywów" },
	{ id: "LEDGER", icon: TableProperties, label: "Rejestr (Tabela)" },
] as const;

const INITIAL_VISIBLE_CARDS = 6;

// Responsive hairline dividers for 2-column mobile and 4-column desktop KPI strip
function getMetricBorderClasses(index: number): string {
	switch (index) {
		case 0:
			return "border-r border-b border-t-border-subtle lg:border-b-0";
		case 1:
			return "border-b border-t-border-subtle lg:border-b-0 lg:border-r";
		case 2:
			return "border-r border-t-border-subtle";
		default:
			return "";
	}
}

export function PortfolioAssetsSection({
	portfolio,
	transactions,
	allPortfoliosWithCash,
	highlightedId,
	isDemo,
	className,
}: PortfolioAssetsSectionProps) {
	const { assets } = portfolio;
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const [activeTab, setActiveTab] = useState<AssetsTab>("CARDS");
	const [hideClosed, setHideClosed] = useState(true);
	const [sortBy, setSortBy] = useState("ACTIVITY");
	const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_CARDS);
	const [filterCategory, setFilterCategory] = useState("ALL");

	const filteredAndSortedAssets = useSortedAssets(
		assets,
		transactions,
		hideClosed,
		sortBy,
		filterCategory,
	);

	const visibleAssets = filteredAndSortedAssets.slice(0, visibleCount);
	const hasMore = visibleCount < filteredAndSortedAssets.length;
	const canCollapse = visibleCount > INITIAL_VISIBLE_CARDS;

	const activeCategories = useMemo(() => {
		const uniqueCats = Array.from(
			new Set(assets.map((a) => a.category).filter(Boolean)),
		) as string[];

		return uniqueCats.map((cat) => ({
			id: cat,
			label: CATEGORY_LABELS[cat as keyof typeof CATEGORY_LABELS] || cat,
		}));
	}, [assets]);

	const summary = useMemo(() => {
		const totalValue = assets.reduce(
			(sum, a) => sum + (a.currentValue || 0),
			0,
		);
		const totalInvested = assets.reduce(
			(sum, a) => sum + (a.investedCapital || 0),
			0,
		);
		const totalPnL = totalValue - totalInvested;
		const roiPct = totalInvested > 0 ? (totalPnL / totalInvested) * 100 : null;

		return {
			totalValue,
			totalInvested,
			totalPnL,
			roiPct,
			positionsCount: assets.length,
			categoriesCount: activeCategories.length,
		};
	}, [assets, activeCategories.length]);

	const kpiItems = [
		{
			key: "value",
			label: "Wartość portfela",
			icon: WalletCards,
			value: `${formatCurrency(convertPLN(summary.totalValue), 0)} ${currencySymbol}`,
			caption: `Bieżąca wycena w ${currencySymbol}`,
			tone: "neutral" as const,
		},
		{
			key: "invested",
			label: "Zainwestowany kapitał",
			icon: Banknote,
			value: `${formatCurrency(convertPLN(summary.totalInvested), 0)} ${currencySymbol}`,
			caption: "Suma wkładu w pozycje",
			tone: "neutral" as const,
		},
		{
			key: "pnl",
			label: "Wynik P&L",
			icon: TrendingUp,
			value: `${summary.totalPnL >= 0 ? "+" : ""}${formatCurrency(convertPLN(summary.totalPnL), 0)} ${currencySymbol}`,
			caption:
				summary.roiPct !== null
					? `ROI: ${summary.roiPct >= 0 ? "+" : ""}${summary.roiPct.toFixed(2)}%`
					: "Brak bazy wkładu",
			tone:
				summary.totalPnL >= 0 ? ("positive" as const) : ("negative" as const),
		},
		{
			key: "positions",
			label: "Pozycje w portfelu",
			icon: ListOrdered,
			value: `${summary.positionsCount}`,
			caption:
				activeTab === "CARDS"
					? `Widocznych: ${filteredAndSortedAssets.length} · Kat.: ${summary.categoriesCount}`
					: `Aktywne kategorie: ${summary.categoriesCount}`,
			tone: "neutral" as const,
		},
	];

	return (
		<div id="section-assets" className={cn("scroll-mt-20", className)}>
			<SectionLayout
				title="Pozycje i Rejestr Aktywów"
				titleIcon={ListOrdered}
				subtitle="Karty oraz tabela P&L"
				description="Przełączaj między szybkim podglądem kart według ostatniej aktywności a pełnym rejestrem średniej ceny zakupu, liczby jednostek i wyniku P&L."
				subtitleIcon={TableProperties}
				action={
					<SafeActionButton
						label="Nowe Aktywo"
						icon={Plus}
						isDemo={isDemo}
						variant="outline"
						className="border-t-border bg-t-bg-panel text-t-text-primary hover:text-theme-primary"
						href={`/dashboard/${portfolio.id}/add-asset`}
					/>
				}
			>
				<div className="space-y-4">
					{/* View switcher tabs matching UserDashboard and PortfolioPerformanceSection */}
					<div
						role="tablist"
						aria-label="Widoki pozycji portfela"
						className="grid grid-cols-2 gap-1.5 p-1.5 rounded-2xl bg-t-bg-panel border border-t-border"
					>
						{TABS.map((tab) => {
							const isActive = activeTab === tab.id;
							return (
								<button
									key={tab.id}
									type="button"
									role="tab"
									aria-selected={isActive}
									aria-controls={`assets-panel-${tab.id}`}
									onClick={() => setActiveTab(tab.id)}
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

					{/* Compact KPI strip below tablist */}
					<div className="rounded-xl">
						<dl className="grid grid-cols-2 lg:grid-cols-4">
							{kpiItems.map((metric, index) => {
								const Icon = metric.icon;
								return (
									<div
										key={metric.key}
										title={metric.caption}
										className={cn(
											"flex items-center gap-2.5 px-3 py-2 sm:px-3.5 sm:py-2.5 min-w-0 select-text",
											getMetricBorderClasses(index),
										)}
									>
										<span
											aria-hidden="true"
											className="w-6 h-6 rounded-full border flex items-center justify-center shrink-0 bg-theme-soft border-theme-border text-theme-primary"
										>
											<Icon className="w-3 h-3" />
										</span>

										<div className="flex flex-col min-w-0 gap-0.5">
											<dt className="text-[9px] font-semibold uppercase tracking-wider text-t-text-tertiary leading-none truncate">
												{metric.label}
											</dt>
											<dd
												className={cn(
													"text-sm sm:text-[15px] font-black tracking-tight tabular-nums leading-tight truncate",
													metric.tone === "positive"
														? "text-emerald-600 dark:text-emerald-400"
														: metric.tone === "negative"
															? "text-rose-600 dark:text-rose-400"
															: "text-t-text-primary",
												)}
											>
												{metric.value}
											</dd>
											<span className="text-[10px] text-t-text-tertiary truncate">
												{metric.caption}
											</span>
										</div>
									</div>
								);
							})}
						</dl>
					</div>

					{/* Active tab panel */}
					<div
						key={activeTab}
						id={`assets-panel-${activeTab}`}
						role="tabpanel"
						className="flex flex-col gap-3 animate-in fade-in duration-200 w-full"
					>
						{activeTab === "CARDS" && (
							<>
								<div className="flex flex-col gap-4 md:gap-6">
									<AssetFilterPanel
										hideClosed={hideClosed}
										onToggleHideClosed={() => setHideClosed((prev) => !prev)}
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
											<div className="col-span-full flex flex-col items-center justify-center p-8 border border-t-border-subtle rounded-xl bg-t-bg-panel/40 text-center w-full">
												<p className="text-sm font-medium text-t-text-primary">
													Brak wyników
												</p>
												<p className="text-xs text-t-text-tertiary mt-2">
													Nie znaleziono aktywów spełniających wybrane filtry.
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
										<div className="flex gap-2 w-full mt-1">
											{hasMore && (
												<button
													type="button"
													onClick={() =>
														setVisibleCount(
															(prev) => prev + INITIAL_VISIBLE_CARDS,
														)
													}
													className="flex-1 h-12 rounded-xl bg-theme-soft border border-theme-border hover:opacity-90 text-[10px] font-bold uppercase tracking-widest text-theme-primary transition-all flex items-center justify-center cursor-pointer"
												>
													Pokaż więcej (
													{filteredAndSortedAssets.length - visibleCount})
												</button>
											)}
											{canCollapse && (
												<button
													type="button"
													onClick={() => setVisibleCount(INITIAL_VISIBLE_CARDS)}
													className="px-6 h-12 rounded-xl bg-t-bg-panel border border-t-border-subtle hover:border-t-border hover:bg-t-hover text-[10px] font-bold uppercase tracking-widest text-t-text-secondary transition-all flex items-center justify-center cursor-pointer"
												>
													Zwiń widok
												</button>
											)}
										</div>
									)}
								</div>

								<AccordionInfo>
									Widok kart przyspiesza ocenę ostatnich ruchów i wyników
									poszczególnych pozycji. Gdy potrzebujesz porównać średnią cenę
									zakupu i dokładną liczbę jednostek w jednym rzędzie, przełącz
									na zakładkę <strong>Rejestr (Tabela)</strong>.
								</AccordionInfo>
							</>
						)}

						{activeTab === "LEDGER" && (
							<>
								<AssetLedger
									portfolio={portfolio}
									allPortfoliosWithCash={allPortfoliosWithCash}
									isDemo={isDemo}
								/>
								<AccordionInfo>
									Pełne zestawienie wszystkich pozycji z portfela wraz ze
									średnią ceną zakupu, liczbą jednostek i wynikiem P&amp;L. Aby
									filtrować pozycje po kategorii lub ukryć zamknięte, możesz
									użyć filtrów w tabeli albo przełączyć się na widok{" "}
									<strong>Karty Aktywów</strong>.
								</AccordionInfo>
							</>
						)}
					</div>
				</div>
			</SectionLayout>
		</div>
	);
}
