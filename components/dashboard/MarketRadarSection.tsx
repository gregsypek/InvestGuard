"use client";

import {
	Activity,
	ArrowUpRight,
	ChevronDown,
	LayoutGrid,
	LayoutList,
	Plus,
	RefreshCw,
	Settings,
} from "lucide-react";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { useId, useMemo, useState } from "react";

import Image from "next/image";
import Link from "next/link";
import { MarketDetailChart } from "./MarketDetailChart";
import { PremiumMarketCard } from "../home/PremiumMarketCard";
// import { PremiumMarketCard } from "./PremiumMarketCard";
import { SafeActionButton } from "../ui/SafeActionButton";
import { SectionLayout } from "../shared/SectionLayout";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { pl } from "date-fns/locale";

export interface MarketRadarChartPoint {
	date: string;
	value: number;
}

export interface MarketRadarItem {
	id: string;
	name: string;
	ticker?: string | null;
	change: number;
	price?: number | null;
	currency?: string | null;
	sessionLabel?: string | null;
	sparklineRangeLabel?: string | null;
	historyData: number[];
	chartData: MarketRadarChartPoint[];
	logo?: string | null;
}

export interface MarketRadarSummary {
	total: number;
	advancing: number;
	declining: number;
	best?: {
		name: string;
		ticker?: string | null;
		dailyChange?: number;
	} | null;
	worst?: {
		name: string;
		ticker?: string | null;
		dailyChange?: number;
	} | null;
}

interface MarketRadarSectionProps {
	indices: MarketRadarItem[];
	assets: MarketRadarItem[];
	summary: MarketRadarSummary;
	lastUpdated?: Date | string | null;
	isRefreshing: boolean;
	isRateLimited: boolean;
	refreshTooltip?: string;
	onRefresh: () => void;
}

type ViewMode = "table" | "cards";

const INITIAL_VISIBLE_ASSETS = 6;

function formatPercentChange(value: number): string {
	return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function formatMarketPrice(price: number, currency?: string | null): string {
	const formatted = new Intl.NumberFormat("pl-PL", {
		minimumFractionDigits: 2,
		maximumFractionDigits: price < 10 ? 4 : 2,
	}).format(price);

	return currency ? `${formatted} ${currency}` : formatted;
}

function formatAssetName(rawName: string, isIndex: boolean) {
	const baseName = String(rawName || "").trim();
	if (isIndex) {
		return { cleanName: baseName, isETF: false };
	}

	let cleanName = baseName;
	const isETF =
		cleanName.includes("ETF") ||
		cleanName.includes("UCITS") ||
		/\bportfelowy\s+(?:fundusz\s+inwestycyjny\s+zamkni[eę]ty|fiz)\b/i.test(
			cleanName,
		);
	const providers = [
		"iShares",
		"Vanguard",
		"Amundi",
		"Xtrackers",
		"Invesco",
		"Lyxor",
	];

	for (const provider of providers) {
		if (cleanName.startsWith(provider)) {
			cleanName = cleanName.replace(provider, "").trim();
			break;
		}
	}

	cleanName = cleanName
		.replace(/\bPortfelowy\s+Fundusz\s+Inwestycyjny\s+Zamkni[eę]ty\b/gi, "")
		.replace(/\bPortfelowy\s+FIZ\b/gi, "")
		.replace(/\bFundusz\s+Inwestycyjny\s+(?:Zamkni[eę]ty|Otwarty)\b/gi, "")
		.replace(/UCITS/g, "")
		.replace(/ETF/g, "")
		.replace(/USD/g, "")
		.replace(/EUR/g, "")
		.replace(/GBP/g, "")
		.replace(/\(Acc\)/gi, "")
		.replace(/\(Dist\)/gi, "")
		.replace(/\(PLN Hedged\)/gi, "")
		.replace(/\s+/g, " ")
		.replace(/[\s,–-]+$/g, "")
		.trim();

	return { cleanName: cleanName || baseName, isETF };
}

/* =========================================
   COMPACT TABLE SPARKLINE (HeaderTexture dot)
   ========================================= */
function TableSparkline({
	data,
	isSelected,
}: {
	data: number[];
	isSelected: boolean;
}) {
	const gradientId = `radar-tbl-spark-${useId().replace(/:/g, "")}`;

	if (data.length < 2) {
		return (
			<span className="text-[10px] font-mono text-t-text-tertiary">—</span>
		);
	}

	const W = 80;
	const H = 24;
	const PAD = 3;

	const min = Math.min(...data);
	const max = Math.max(...data);
	const range = max - min || 1;

	const coords = data.map((val, i) => {
		const x = (i / (data.length - 1)) * W;
		const y = H - PAD - ((val - min) / range) * (H - PAD * 2);
		return [x, y] as const;
	});

	const line = coords
		.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`)
		.join(" ");
	const area = `${line} L${W},${H} L0,${H} Z`;
	const last = coords[coords.length - 1];

	return (
		<svg
			viewBox={`0 0 ${W} ${H}`}
			preserveAspectRatio="none"
			className={cn(
				"w-20 h-6 overflow-visible transition-colors duration-200",
				isSelected
					? "text-theme-primary"
					: "text-t-text-tertiary group-hover:text-theme-primary",
			)}
			aria-hidden="true"
		>
			<defs>
				<linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
					<stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
					<stop offset="100%" stopColor="currentColor" stopOpacity="0" />
				</linearGradient>
			</defs>
			<path d={area} fill={`url(#${gradientId})`} />
			<path
				d={line}
				fill="none"
				stroke="currentColor"
				strokeWidth="1.4"
				strokeLinecap="round"
				strokeLinejoin="round"
				vectorEffect="non-scaling-stroke"
			/>
			<circle cx={last[0]} cy={last[1]} r="2" fill="currentColor" />
		</svg>
	);
}

/* =========================================
   SHARED MARKET TABLE (AssetLedger style)
   ========================================= */
function MarketRadarTable({
	items,
	variant,
	selectedId,
	onSelect,
}: {
	items: MarketRadarItem[];
	variant: "index" | "asset";
	selectedId: string | null;
	onSelect: (id: string) => void;
}) {
	return (
		<div className="w-full overflow-x-auto no-scrollbar rounded-2xl border border-t-border bg-t-bg-panel animate-in fade-in duration-300">
			<Table className="w-full sm:min-w-[600px]">
				<TableHeader>
					<TableRow className="border-b border-t-border-subtle hover:bg-transparent">
						<TableHead className="sticky left-0 z-20 rounded-tl-2xl bg-t-bg-sticky px-2.5 sm:px-4 sm:min-w-[220px] text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary py-3.5 shadow-[4px_0_12px_-4px_rgba(0,0,0,0.1)] dark:shadow-[4px_0_12px_-4px_rgba(0,0,0,0.5)] border-none">
							{variant === "index" ? "Indeks" : "Walor"}
						</TableHead>
						<TableHead className="hidden sm:table-cell w-28 text-center text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-none">
							Trend
						</TableHead>
						<TableHead className="px-2 sm:px-4 text-right text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-none whitespace-nowrap">
							Kurs
						</TableHead>
						<TableHead className="px-2 pr-3 sm:px-4 sm:pr-2 text-right text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-none whitespace-nowrap">
							Zmiana
						</TableHead>
						<TableHead className="hidden sm:table-cell w-9 border-none px-0" />
					</TableRow>
				</TableHeader>
				<TableBody>
					{items.map((item, idx) => {
						const isLast = idx === items.length - 1;
						const isSelected = selectedId === item.id;
						const { cleanName, isETF } = formatAssetName(
							item.name,
							variant === "index",
						);
						const subtitle = [item.ticker, item.sessionLabel]
							.filter(Boolean)
							.join(" • ");
						const formattedChange = formatPercentChange(item.change);

						return (
							<TableRow
								key={item.id}
								role="button"
								tabIndex={0}
								aria-pressed={isSelected}
								onClick={() => onSelect(item.id)}
								onKeyDown={(e) => {
									if (e.key === "Enter" || e.key === " ") {
										e.preventDefault();
										onSelect(item.id);
									}
								}}
								className={cn(
									"border-b border-t-border-subtle last:border-b-0 cursor-pointer transition-colors group focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-theme-primary",
									isSelected ? "bg-theme-soft/40" : "hover:bg-t-hover",
								)}
							>
								{/* Sticky Asset / Index Name Cell */}
								<TableCell
									className={cn(
										"sticky left-0 z-10 px-2.5 sm:px-4 py-3 bg-t-bg-sticky shadow-[4px_0_12px_-4px_rgba(0,0,0,0.1)] dark:shadow-[4px_0_12px_-4px_rgba(0,0,0,0.5)] border-none transition-colors",
										isSelected
											? "bg-t-bg-sticky-hover"
											: "group-hover:bg-t-bg-sticky-hover",
										isLast && "rounded-bl-2xl",
									)}
								>
									{/* Jawny max-w na kontenerze blokuje rozpychanie kolumny sticky */}
									<div className="flex items-center gap-2 sm:gap-2.5 pl-0.5 sm:pl-1 max-w-[152px] sm:max-w-[250px] lg:max-w-[330px] min-w-0 overflow-hidden">
										<div
											className={cn(
												"shrink-0 w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-t-bg-base border flex items-center justify-center overflow-hidden p-1 sm:p-1.5 transition-colors",
												isSelected ? "border-theme-border" : "border-t-border",
											)}
										>
											{item.logo ? (
												<Image
													src={item.logo}
													alt={cleanName}
													width={18}
													height={18}
													className="w-full h-full object-contain dark:invert"
												/>
											) : (
												<span className="text-[10px] font-bold text-t-text-tertiary">
													{cleanName.charAt(0)}
												</span>
											)}
										</div>
										<div className="min-w-0 flex-1">
											<div className="flex items-center gap-1.5 min-w-0">
												{isSelected && (
													<span
														className="h-1.5 w-1.5 rounded-full bg-theme-primary shrink-0"
														aria-hidden="true"
													/>
												)}
												<span
													className={cn(
														"block font-bold text-xs md:text-sm truncate transition-colors",
														isSelected
															? "text-theme-primary"
															: "text-t-text-primary group-hover:text-theme-primary",
													)}
													title={item.name}
												>
													{cleanName}
												</span>
												{isETF && (
													<span className="hidden sm:inline-flex shrink-0 px-1 rounded bg-t-bg-base border border-t-border-subtle text-[7px] font-bold uppercase text-t-text-tertiary tracking-widest">
														ETF
													</span>
												)}
											</div>
											{subtitle && (
												<p className="text-[9px] font-medium uppercase tracking-wider text-t-text-tertiary truncate">
													{subtitle}
												</p>
											)}
										</div>
									</div>
								</TableCell>

								{/* Sparkline Trend Cell */}
								<TableCell className="hidden sm:table-cell border-none py-2">
									<div className="flex flex-col items-center justify-center gap-0.5">
										<TableSparkline
											data={item.historyData}
											isSelected={isSelected}
										/>
										{item.sparklineRangeLabel &&
											item.historyData.length >= 2 && (
												<span className="text-[8px] font-mono font-semibold uppercase tracking-wider text-t-text-tertiary">
													{item.sparklineRangeLabel}
												</span>
											)}
									</div>
								</TableCell>

								{/* Price Cell */}
								<TableCell className="px-2 sm:px-4 text-right font-mono num border-none whitespace-nowrap">
									{item.price != null && item.price > 0 ? (
										<span className="text-xs md:text-sm font-bold text-t-text-primary whitespace-nowrap">
											{formatMarketPrice(item.price, item.currency)}
										</span>
									) : (
										<span className="text-xs text-t-text-tertiary">—</span>
									)}
								</TableCell>

								{/* Daily Change Cell */}
								<TableCell className="px-2 pr-3 sm:px-4 sm:pr-2 text-right border-none whitespace-nowrap">
									<span
										className={cn(
											"inline-flex items-center justify-end px-1.5 sm:px-2 py-0.5 rounded-sm font-mono num text-xs font-bold whitespace-nowrap",
											item.change > 0
												? "bg-emerald-500/10 text-gain"
												: item.change < 0
													? "bg-rose-500/10 text-loss"
													: "bg-black/5 dark:bg-white/10 text-t-text-tertiary",
										)}
									>
										{formattedChange}
									</span>
								</TableCell>

								{/* Expand Chart Indicator */}
								<TableCell className="hidden sm:table-cell border-none px-1 pr-3 text-right">
									<ArrowUpRight
										className={cn(
											"w-3.5 h-3.5 inline-block transition-all duration-200",
											isSelected
												? "text-theme-primary rotate-90"
												: "text-t-text-tertiary opacity-40 group-hover:opacity-100 group-hover:text-theme-primary",
										)}
										aria-hidden="true"
									/>
								</TableCell>
							</TableRow>
						);
					})}
				</TableBody>
			</Table>
		</div>
	);
}

/* =========================================
   MAIN SECTION COMPONENT
   ========================================= */
export function MarketRadarSection({
	indices,
	assets,
	summary,
	lastUpdated,
	isRefreshing,
	isRateLimited,
	refreshTooltip,
	onRefresh,
}: MarketRadarSectionProps) {
	// Default to table view to match StrategyAllocationSection
	const [viewMode, setViewMode] = useState<ViewMode>("table");
	const [selectedMarketId, setSelectedMarketId] = useState<string | null>(null);
	const [visibleAssetsCount, setVisibleAssetsCount] = useState<number>(
		INITIAL_VISIBLE_ASSETS,
	);

	const selectedIndex = useMemo(
		() => indices.find((item) => item.id === selectedMarketId) ?? null,
		[indices, selectedMarketId],
	);

	const selectedAsset = useMemo(
		() => assets.find((item) => item.id === selectedMarketId) ?? null,
		[assets, selectedMarketId],
	);

	const handleToggleSelect = (id: string) => {
		setSelectedMarketId((prev) => (prev === id ? null : id));
	};

	const visibleAssets = assets.slice(0, visibleAssetsCount);
	const hasToggleContent = indices.length > 0 || assets.length > 0;

	return (
		<SectionLayout
			title="Radar Rynkowy"
			titleIcon={Activity}
			subtitle="Śledź kluczowe wskaźniki"
			description="Zestawienie indeksów i walorów z Twojego portfela. Kliknij w wybrany wiersz lub kartę, aby otworzyć szczegółowy wykres."
			action={
				<div className="flex flex-col sm:flex-row items-end sm:items-center gap-2 w-full sm:w-auto">
					{lastUpdated && (
						<span className="text-[9px] text-t-text-tertiary font-bold tracking-widest uppercase mb-1 sm:mb-0 mr-1">
							Stan z:{" "}
							{format(new Date(lastUpdated), "HH:mm, dd MMM", {
								locale: pl,
							})}
						</span>
					)}
					<div className="flex items-center gap-2 w-full sm:w-auto">
						<button
							type="button"
							onClick={onRefresh}
							disabled={isRefreshing || isRateLimited}
							title={refreshTooltip}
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
				{summary.total > 0 && (
					<div className="grid grid-cols-1 sm:grid-cols-3 sm:divide-x divide-y sm:divide-y-0 divide-t-border-subtle rounded-2xl border border-t-border bg-t-bg-panel relative overflow-hidden">
						<div
							aria-hidden="true"
							className="pointer-events-none absolute -left-12 top-1/2 h-40 w-40 -translate-y-1/2 rounded-full border"
							style={{
								borderColor:
									"color-mix(in oklab, var(--theme-primary) 16%, transparent)",
								background:
									"radial-gradient(circle, color-mix(in oklab, var(--theme-primary) 10%, transparent) 0%, transparent 70%)",
							}}
						/>
						<div className="relative z-10 p-3.5 sm:p-4 flex flex-col gap-2.5">
							<div className="flex items-baseline justify-between gap-2">
								<span className="text-xs font-semibold text-t-text-secondary">
									Nastroje w portfelu
								</span>
								<span className="text-[10px] font-mono text-t-text-tertiary num">
									{summary.total} walorów
								</span>
							</div>
							<div className="flex h-1 w-full overflow-hidden rounded-full bg-t-border-subtle gap-px">
								{summary.advancing > 0 && (
									<div
										className="h-full bg-gain/75 transition-all duration-700"
										style={{
											width: `${(summary.advancing / summary.total) * 100}%`,
										}}
									/>
								)}
								{summary.declining > 0 && (
									<div
										className="h-full bg-loss/75 transition-all duration-700"
										style={{
											width: `${(summary.declining / summary.total) * 100}%`,
										}}
									/>
								)}
							</div>
							<div className="flex items-center gap-4 text-[11px] font-medium text-t-text-secondary num">
								<span className="flex items-center gap-1.5">
									<span className="w-1.5 h-1.5 rounded-full bg-gain/80" />
									{summary.advancing} rośnie
								</span>
								<span className="flex items-center gap-1.5">
									<span className="w-1.5 h-1.5 rounded-full bg-loss/80" />
									{summary.declining} spada
								</span>
							</div>
						</div>

						<div className="relative z-10 p-3.5 sm:p-4 flex flex-col justify-between gap-1">
							<span className="text-xs font-semibold text-t-text-tertiary">
								Najmocniejszy dziś
							</span>
							<div className="flex items-baseline justify-between gap-2 min-w-0">
								<span className="text-sm font-semibold text-t-text-primary truncate">
									{summary.best?.ticker ??
										(summary.best?.name
											? formatAssetName(summary.best.name, false).cleanName
											: "—")}
								</span>
								<span className="font-mono num text-xs font-semibold text-gain shrink-0">
									{formatPercentChange(summary.best?.dailyChange ?? 0)}
								</span>
							</div>
						</div>

						<div className="relative z-10 p-3.5 sm:p-4 flex flex-col justify-between gap-1">
							<span className="text-xs font-semibold text-t-text-tertiary">
								Najsłabszy dziś
							</span>
							<div className="flex items-baseline justify-between gap-2 min-w-0">
								<span className="text-sm font-semibold text-t-text-primary truncate">
									{summary.worst?.ticker ??
										(summary.worst?.name
											? formatAssetName(summary.worst.name, false).cleanName
											: "—")}
								</span>
								<span
									className={cn(
										"font-mono num text-xs font-semibold shrink-0",
										(summary.worst?.dailyChange ?? 0) < 0
											? "text-loss"
											: "text-t-text-secondary",
									)}
								>
									{formatPercentChange(summary.worst?.dailyChange ?? 0)}
								</span>
							</div>
						</div>
					</div>
				)}

				{/* ---------- VIEW MODE TOOLBAR ---------- */}
				{hasToggleContent && (
					<div className="flex items-center justify-between gap-2">
						<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
							Widok radaru ({indices.length + assets.length})
						</span>

						<div className="flex items-center gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-lg border border-t-border-subtle shrink-0">
							<button
								type="button"
								onClick={() => setViewMode("table")}
								className={cn(
									"p-1.5 rounded-md transition-all flex items-center justify-center",
									viewMode === "table"
										? "bg-t-bg-panel text-theme-primary shadow-sm"
										: "text-t-text-tertiary hover:text-t-text-primary",
								)}
								title="Widok Tabeli"
								aria-label="Widok Tabeli"
							>
								<LayoutList size={16} />
							</button>
							<button
								type="button"
								onClick={() => setViewMode("cards")}
								className={cn(
									"p-1.5 rounded-md transition-all flex items-center justify-center",
									viewMode === "cards"
										? "bg-t-bg-panel text-theme-primary shadow-sm"
										: "text-t-text-tertiary hover:text-t-text-primary",
								)}
								title="Widok Kafelków"
								aria-label="Widok Kafelków"
							>
								<LayoutGrid size={16} />
							</button>
						</div>
					</div>
				)}

				{/* ---------- GLOBAL INDICES ---------- */}
				{indices.length > 0 && (
					<div className="flex flex-col gap-2.5">
						<div className="flex items-center gap-2">
							<h4 className="text-xs font-bold text-t-text-secondary">
								Indeksy
							</h4>
							<span className="px-1.5 py-0.5 rounded-md bg-t-bg-sticky border border-t-border-subtle text-[9px] font-mono font-bold text-t-text-tertiary num">
								{indices.length}
							</span>
							<div className="h-px flex-1 bg-t-border-subtle" />
						</div>

						{viewMode === "table" ? (
							<MarketRadarTable
								items={indices}
								variant="index"
								selectedId={selectedMarketId}
								onSelect={handleToggleSelect}
							/>
						) : (
							<div className="grid grid-cols-1 xs:grid-cols-2 xl:grid-cols-4 gap-3 animate-in fade-in duration-300">
								{indices.map((indexItem) => {
									const isSelected = selectedMarketId === indexItem.id;
									return (
										<button
											key={indexItem.id}
											type="button"
											onClick={() => handleToggleSelect(indexItem.id)}
											className={cn(
												"group block w-full text-left rounded-2xl cursor-pointer transition-all duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-t-text-tertiary",
												!isSelected && "hover:opacity-95",
											)}
										>
											<PremiumMarketCard
												variant="index"
												name={indexItem.name}
												change={indexItem.change}
												price={indexItem.price}
												currency={indexItem.currency}
												sessionLabel={indexItem.sessionLabel}
												sparklineRangeLabel={indexItem.sparklineRangeLabel}
												historyData={indexItem.historyData}
												logo={indexItem.logo}
												isSelected={isSelected}
											/>
										</button>
									);
								})}
							</div>
						)}

						{/* Expanded chart for selected global index */}
						{selectedIndex && (
							<MarketDetailChart
								key={selectedIndex.id}
								name={selectedIndex.name}
								ticker={selectedIndex.ticker ?? selectedIndex.id}
								color="var(--theme-primary)"
								srcCurrency={selectedIndex.currency || "USD"}
								data={selectedIndex.chartData}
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
						{summary.total > 0 && (
							<span className="px-1.5 py-0.5 rounded-md bg-t-bg-sticky border border-t-border-subtle text-[9px] font-mono font-bold text-t-text-tertiary num">
								{summary.total}
							</span>
						)}
						<div className="h-px flex-1 bg-t-border-subtle" />
						{viewMode === "table" && assets.length > 0 && (
							<Link
								href="/settings?from=overview"
								className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary hover:text-theme-primary transition-colors shrink-0"
							>
								<Plus className="w-3 h-3" />
								Dodaj walor
							</Link>
						)}
					</div>

					{assets.length > 0 ? (
						viewMode === "table" ? (
							<MarketRadarTable
								items={visibleAssets}
								variant="asset"
								selectedId={selectedMarketId}
								onSelect={handleToggleSelect}
							/>
						) : (
							<div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5 animate-in fade-in duration-300">
								{visibleAssets.map((asset) => {
									const isSelected = selectedMarketId === asset.id;
									return (
										<button
											key={asset.id}
											type="button"
											onClick={() => handleToggleSelect(asset.id)}
											className={cn(
												"group block w-full text-left rounded-xl cursor-pointer transition-all duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-t-text-tertiary",
												!isSelected && "hover:opacity-95",
											)}
										>
											<PremiumMarketCard
												variant="asset"
												name={asset.name}
												ticker={asset.ticker}
												change={asset.change}
												price={asset.price}
												currency={asset.currency}
												sessionLabel={asset.sessionLabel}
												sparklineRangeLabel={asset.sparklineRangeLabel}
												logo={asset.logo}
												historyData={asset.historyData}
												isSelected={isSelected}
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
							</div>
						)
					) : (
						<div className="flex flex-col items-center justify-center py-10 px-4 text-center border border-dashed rounded-2xl border-t-border bg-t-bg-base/50">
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

					{/* Expanded chart for selected portfolio asset */}
					{selectedAsset && (
						<MarketDetailChart
							key={selectedAsset.id}
							name={selectedAsset.name}
							ticker={selectedAsset.ticker || undefined}
							srcCurrency={selectedAsset.currency || "USD"}
							color="var(--theme-primary)"
							data={selectedAsset.chartData}
							onClose={() => setSelectedMarketId(null)}
						/>
					)}

					{assets.length > INITIAL_VISIBLE_ASSETS && (
						<div className="flex justify-center pt-1">
							{visibleAssetsCount < assets.length ? (
								<button
									type="button"
									onClick={() =>
										setVisibleAssetsCount(
											(prev) => prev + INITIAL_VISIBLE_ASSETS,
										)
									}
									className="group flex items-center gap-2 px-4 h-9 rounded-xl bg-t-bg-panel border border-t-border text-t-text-secondary hover:text-t-text-primary text-[10px] font-bold uppercase tracking-widest transition-all shadow-xs"
								>
									Pokaż więcej ({assets.length - visibleAssetsCount} kolejnych)
									<ChevronDown className="w-3.5 h-3.5 transition-transform group-hover:translate-y-0.5" />
								</button>
							) : (
								<button
									type="button"
									onClick={() => setVisibleAssetsCount(INITIAL_VISIBLE_ASSETS)}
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
	);
}
