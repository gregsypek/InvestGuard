"use client";

import {
	ArrowUpRight,
	Briefcase,
	Layers,
	LayoutGrid,
	LayoutList,
	Plus,
	Target,
} from "lucide-react";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useMemo, useState } from "react";

import { AnimatedStat } from "../shared/AnimatedStat";
import Link from "next/link";
import { PortfolioWithAssets } from "@/lib/types";
import { Progress } from "@/components/ui/progress";
import { SafeActionButton } from "../ui/SafeActionButton";
import { SectionLayout } from "../shared/SectionLayout";
import { cn } from "@/lib/utils";
import { useChartContext } from "../providers/ChartProvider";
import { usePrivacyHidden } from "../shared/AmountPrivacyToggle";
import { useRouter } from "next/navigation";

interface StrategyAllocationSectionProps {
	portfolios: PortfolioWithAssets[];
	selectedIds: string[];
	/** Optional historical values per portfolio ID for future mini-sparklines */
	sparklinesByPortfolio?: Record<string, number[]>;
}

type RadarMode = "VALUE" | "PROFIT" | "GOAL";
type ViewMode = "cards" | "table";

// Single-hue tonal scale derived from the active global theme (no rainbow cards)
const SERIES_COLORS = [
	"var(--theme-primary)",
	"color-mix(in oklab, var(--theme-primary) 54%, #64748b)",
	"color-mix(in oklab, var(--theme-primary) 30%, #64748b)",
	"#64748b",
	"#475569",
	"#94a3b8",
];

const RING_RADIUS = 68;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const GOAL_RADII = [74, 60, 46, 32];

function getSeriesColor(index: number): string {
	return SERIES_COLORS[index % SERIES_COLORS.length];
}

function formatPositionsLabel(count: number): string {
	if (count === 1) return "1 pozycja";
	if (count >= 2 && count <= 4) return `${count} pozycje`;
	return `${count} pozycji`;
}

export function StrategyAllocationSection({
	portfolios,
	selectedIds,
}: StrategyAllocationSectionProps) {
	const router = useRouter();
	const isHidden = usePrivacyHidden();
	const { convertPLN, currency } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const [radarMode, setRadarMode] = useState<RadarMode>("VALUE");
	const [viewMode, setViewMode] = useState<ViewMode>("table");
	const [hoveredId, setHoveredId] = useState<string | null>(null);

	const summary = useMemo(() => {
		const computed = portfolios.map((portfolio) => {
			const current = portfolio.assets.reduce(
				(sum, a) => sum + Number(a.currentValue || 0),
				0,
			);
			const invested = portfolio.assets.reduce(
				(sum, a) => sum + Number(a.investedCapital || 0),
				0,
			);
			const pnl = current - invested;
			const pnlPct = invested > 0 ? (pnl / invested) * 100 : 0;
			const activePositions = portfolio.assets.filter(
				(a) => Number(a.quantity || 0) > 0,
			).length;
			const goal = Number(portfolio.goal || 0);
			const goalPct = goal > 0 ? Math.min(100, (current / goal) * 100) : null;

			return {
				id: portfolio.id,
				name: portfolio.name,
				current,
				invested,
				pnl,
				pnlPct,
				activePositions,
				goal,
				goalPct,
			};
		});

		const totalValue = computed.reduce((s, item) => s + item.current, 0);
		const totalInvested = computed.reduce((s, item) => s + item.invested, 0);
		const totalPnL = totalValue - totalInvested;
		const totalPnLPct =
			totalInvested > 0 ? (totalPnL / totalInvested) * 100 : 0;

		const hasNegativePnL = computed.some((item) => item.pnl < 0);
		const maxAbsPnL = Math.max(
			...computed.map((item) => Math.abs(item.pnl)),
			1,
		);

		const goalItems = computed.filter((item) => item.goal > 0);
		const goalTargetSum = goalItems.reduce((s, item) => s + item.goal, 0);
		const goalCurrentSum = goalItems.reduce((s, item) => s + item.current, 0);
		const overallGoalPct =
			goalTargetSum > 0
				? Math.min(100, (goalCurrentSum / goalTargetSum) * 100)
				: null;

		const items = computed
			.map((item) => ({
				...item,
				sharePct: totalValue > 0 ? (item.current / totalValue) * 100 : 0,
				profitSharePct:
					!hasNegativePnL && totalPnL > 0 ? (item.pnl / totalPnL) * 100 : 0,
			}))
			.sort((a, b) => b.current - a.current);

		return {
			items,
			totalValue,
			totalInvested,
			totalPnL,
			totalPnLPct,
			hasNegativePnL,
			maxAbsPnL,
			goalItems: [...goalItems].sort((a, b) => b.current - a.current),
			goalTargetSum,
			overallGoalPct,
		};
	}, [portfolios]);

	const isFiltered = !selectedIds.includes("ALL");
	const hoveredItem = hoveredId
		? (summary.items.find((i) => i.id === hoveredId) ?? null)
		: null;

	// Build SVG donut segments for either Value or all-positive Profit mode
	const donutMode =
		radarMode === "VALUE" ||
		(radarMode === "PROFIT" && !summary.hasNegativePnL && summary.totalPnL > 0);

	const donutSegments = useMemo(() => {
		if (!donutMode) return [];
		const activeItems = summary.items.filter((item) =>
			radarMode === "VALUE" ? item.sharePct > 0 : item.profitSharePct > 0,
		);
		const gap = activeItems.length > 1 ? 4 : 0;
		let offset = 0;

		return activeItems.map((item, idx) => {
			const pct = radarMode === "VALUE" ? item.sharePct : item.profitSharePct;
			const rawLength = (pct / 100) * RING_CIRCUMFERENCE;
			const dash = rawLength > gap + 2 ? rawLength - gap : rawLength;
			const segment = {
				id: item.id,
				name: item.name,
				pct,
				dash,
				offset,
				color:
					radarMode === "PROFIT" && isHidden
						? "#64748b"
						: getSeriesColor(
								summary.items.findIndex((x) => x.id === item.id) >= 0
									? summary.items.findIndex((x) => x.id === item.id)
									: idx,
							),
			};
			offset += rawLength;
			return segment;
		});
	}, [donutMode, summary.items, radarMode, isHidden]);
	if (summary.items.length === 0) return null;

	// Resolve central KPI readout inside the radar panel
	const centerLabel = hoveredItem
		? hoveredItem.name
		: radarMode === "VALUE"
			? "Łączna wartość"
			: radarMode === "PROFIT"
				? "Łączny P&L"
				: "Realizacja celów";

	const centerValue = (() => {
		if (radarMode === "GOAL") {
			if (hoveredItem) {
				return hoveredItem.goalPct !== null
					? `${hoveredItem.goalPct.toFixed(0)}%`
					: "—";
			}
			return summary.overallGoalPct !== null
				? `${summary.overallGoalPct.toFixed(0)}%`
				: "—";
		}
		if (radarMode === "PROFIT") {
			const val = hoveredItem ? hoveredItem.pnl : summary.totalPnL;
			return `${val > 0 ? "+" : ""}${formatCurrency(convertPLN(val))}`;
		}
		const val = hoveredItem ? hoveredItem.current : summary.totalValue;
		return formatCurrency(convertPLN(val));
	})();

	const centerSublabel = (() => {
		if (radarMode === "GOAL") {
			if (hoveredItem && hoveredItem.goal > 0) {
				return isHidden
					? `Cel: ••• •••,•• ${currencySymbol}`
					: `Cel: ${formatCurrency(convertPLN(hoveredItem.goal))} ${currencySymbol}`;
			}
			if (summary.goalTargetSum > 0) {
				return isHidden
					? `Łączny cel: ••• •••,•• ${currencySymbol}`
					: `Łączny cel: ${formatCurrency(convertPLN(summary.goalTargetSum))} ${currencySymbol}`;
			}
			return "Brak ustawionych celów";
		}
		if (hoveredItem) {
			if (radarMode === "PROFIT") {
				return isHidden
					? "••,••%"
					: `${hoveredItem.pnlPct > 0 ? "+" : ""}${hoveredItem.pnlPct.toFixed(2)}%`;
			}
			return `${hoveredItem.sharePct.toFixed(1)}% udziału`;
		}
		if (radarMode === "PROFIT") {
			return isHidden
				? "••,••%"
				: `${summary.totalPnLPct > 0 ? "+" : ""}${summary.totalPnLPct.toFixed(2)}%`;
		}
		return `${summary.items.length} ${summary.items.length === 1 ? "portfel" : summary.items.length < 5 ? "portfele" : "portfeli"}`;
	})();

	return (
		<SectionLayout
			title="Alokacja Strategii"
			titleIcon={Layers}
			subtitle="Podział kapitału między portfelami"
			description="Skonsolidowany udział portfeli w całym majątku. Przełączaj tryb radaru między wartością, wynikiem i celami lub zmień widok na tabelę."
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
			<div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
				{/* =========================================
					LEFT: RADAR ALLOCATION INSTRUMENT
				========================================= */}
				<div className="relative overflow-hidden lg:col-span-5 xl:col-span-4 rounded-2xl border border-t-border bg-t-bg-panel p-4 sm:p-5 flex flex-col justify-between gap-4">
					{/* Ambient radar rings echoing HeaderTexture */}
					<div
						aria-hidden="true"
						className="pointer-events-none absolute inset-0 overflow-hidden select-none"
					>
						<div
							className="absolute left-1/2 top-1/2 h-[300px] w-[300px] -translate-x-1/2 -translate-y-1/2 rounded-full"
							style={{
								background:
									"radial-gradient(circle, color-mix(in oklab, var(--theme-primary) 13%, transparent) 0%, transparent 66%)",
							}}
						/>
						<div
							className="absolute left-1/2 top-1/2 h-[220px] w-[220px] -translate-x-1/2 -translate-y-1/2 rounded-full border"
							style={{
								borderColor:
									"color-mix(in oklab, var(--theme-primary) 12%, transparent)",
							}}
						/>
						<div className="absolute left-1/2 top-1/2 h-[240px] w-[240px] -translate-x-1/2 -translate-y-1/2">
							<div
								className="ig-radar-sweep h-full w-full rounded-full opacity-40"
								style={{
									background:
										"conic-gradient(from 0deg, transparent 0deg, transparent 318deg, color-mix(in oklab, var(--theme-primary) 16%, transparent) 359deg, transparent 360deg)",
								}}
							/>
						</div>
					</div>

					{/* Mode segmented switcher: Value / Profit / Goal */}
					<div className="relative z-10 flex items-center justify-between gap-2">
						<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
							Widok radaru
						</span>
						<div className="inline-flex items-center gap-0.5 rounded-lg border border-t-border-subtle bg-black/5 dark:bg-white/5 p-0.5">
							{(
								[
									{ id: "VALUE", label: "Wartość" },
									{ id: "PROFIT", label: "Zysk" },
									{ id: "GOAL", label: "Cel" },
								] as const
							).map((tab) => {
								const isActive = radarMode === tab.id;
								return (
									<button
										key={tab.id}
										type="button"
										onClick={() => {
											setRadarMode(tab.id);
											setHoveredId(null);
										}}
										className={cn(
											"px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider transition-all",
											isActive
												? "bg-t-bg-panel text-theme-primary shadow-sm"
												: "text-t-text-tertiary hover:text-t-text-primary",
										)}
									>
										{tab.label}
									</button>
								);
							})}
						</div>
					</div>

					{/* Central Visualization */}
					<div className="relative z-10 flex flex-1 items-center justify-center min-h-[200px]">
						{donutMode && (
							<div className="relative h-[190px] w-[190px] flex items-center justify-center">
								<svg
									viewBox="0 0 180 180"
									className="h-full w-full overflow-visible"
									role="img"
									aria-label={
										radarMode === "VALUE"
											? "Wykres udziału portfeli w wartości całkowitej"
											: "Wykres udziału portfeli w zysku"
									}
								>
									{/* Subtle axis crosshairs */}
									<line
										x1="90"
										y1="8"
										x2="90"
										y2="172"
										stroke="var(--t-border-subtle)"
										strokeWidth="1"
										strokeDasharray="2 4"
									/>
									<line
										x1="8"
										y1="90"
										x2="172"
										y2="90"
										stroke="var(--t-border-subtle)"
										strokeWidth="1"
										strokeDasharray="2 4"
									/>

									{/* Track ring */}
									<circle
										cx="90"
										cy="90"
										r={RING_RADIUS}
										fill="none"
										stroke="var(--t-border)"
										strokeWidth="10"
										strokeOpacity="0.45"
									/>

									{/* Segments */}
									<g transform="rotate(-90 90 90)">
										{donutSegments.map((seg) => {
											const isActive = hoveredId === seg.id;
											const isDimmed = hoveredId !== null && !isActive;
											return (
												<circle
													key={seg.id}
													cx="90"
													cy="90"
													r={RING_RADIUS}
													fill="none"
													stroke={seg.color}
													strokeWidth={isActive ? 14 : 10}
													strokeLinecap="butt"
													strokeDasharray={`${seg.dash} ${RING_CIRCUMFERENCE}`}
													strokeDashoffset={-seg.offset}
													onMouseEnter={() => setHoveredId(seg.id)}
													onMouseLeave={() => setHoveredId(null)}
													className="transition-all duration-300 cursor-pointer"
													style={{
														opacity: isDimmed ? 0.25 : 1,
													}}
												/>
											);
										})}
									</g>
								</svg>

								{/* Centered KPI readout */}
								<div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
									<span className="text-[9px] font-bold uppercase tracking-widest text-t-text-tertiary truncate max-w-[118px]">
										{centerLabel}
									</span>
									<span
										data-sensitive-tone={
											radarMode === "PROFIT" ? "text" : undefined
										}
										className={cn(
											"mt-0.5 font-mono num text-base sm:text-lg font-black tracking-tight text-t-text-primary leading-tight",
											radarMode === "PROFIT" &&
												!isHidden &&
												(hoveredItem
													? hoveredItem.pnl >= 0
													: summary.totalPnL >= 0)
												? "text-gain"
												: radarMode === "PROFIT" && !isHidden
													? "text-loss"
													: "",
										)}
									>
										<AnimatedStat
											animationKey={`alloc-center-${radarMode}-${hoveredId ?? "ALL"}`}
											// Inside donutMode, radarMode is already narrowed to "VALUE" | "PROFIT"
											unitKey={currencySymbol}
											sensitive={true}
											maskText="••• •••,••"
										>
											{centerValue}
										</AnimatedStat>
									</span>
									<span className="mt-0.5 text-[10px] font-mono num text-t-text-tertiary">
										{radarMode === "VALUE" && !hoveredItem
											? centerSublabel
											: radarMode === "VALUE"
												? centerSublabel
												: centerSublabel}
									</span>
								</div>
							</div>
						)}

						{/* Diverging zero-axis horizontal bars when any portfolio has negative P&L */}
						{radarMode === "PROFIT" && !donutMode && (
							<div className="w-full flex flex-col gap-3 py-2">
								<p className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary text-center">
									Odchylenie od zera (P&L)
								</p>
								{summary.items.map((item) => {
									const isPositive = item.pnl >= 0;
									const barPct = isHidden
										? 14
										: Math.max(
												4,
												(Math.abs(item.pnl) / summary.maxAbsPnL) * 48,
											);
									const isActive = hoveredId === item.id;
									return (
										<div
											key={item.id}
											onMouseEnter={() => setHoveredId(item.id)}
											onMouseLeave={() => setHoveredId(null)}
											className={cn(
												"flex flex-col gap-1 transition-opacity cursor-default",
												hoveredId !== null && !isActive && "opacity-40",
											)}
										>
											<div className="flex items-center justify-between text-[11px] font-medium">
												<span className="truncate text-t-text-primary max-w-[140px]">
													{item.name}
												</span>
												<span
													data-sensitive-tone="text"
													className={cn(
														"font-mono num font-bold",
														isPositive ? "text-gain" : "text-loss",
													)}
												>
													<AnimatedStat
														animationKey={`div-bar-${item.id}`}
														unitKey={currencySymbol}
														maskText="••• •••,••"
													>
														{`${item.pnl > 0 ? "+" : ""}${formatCurrency(convertPLN(item.pnl))}`}
													</AnimatedStat>
												</span>
											</div>
											<div className="relative h-2 w-full rounded-full bg-t-border-subtle overflow-hidden">
												{/* Center zero axis */}
												<span
													className="absolute left-1/2 top-0 bottom-0 w-px bg-t-text-tertiary/60 z-10"
													aria-hidden="true"
												/>
												<div
													className={cn(
														"absolute top-0 bottom-0 rounded-full transition-all duration-500",
														isHidden
															? "bg-slate-400/50 left-1/2 -translate-x-1/2"
															: isPositive
																? "bg-emerald-500/80 left-1/2"
																: "bg-rose-500/80 right-1/2",
													)}
													style={{ width: `${barPct}%` }}
												/>
											</div>
										</div>
									);
								})}
							</div>
						)}

						{/* Concentric goal rings (up to 4 portfolios with goal > 0) */}
						{radarMode === "GOAL" && (
							<>
								{summary.goalItems.length === 0 ? (
									<div className="flex flex-col items-center justify-center gap-2 text-center py-6 px-4">
										<div className="flex h-11 w-11 items-center justify-center rounded-full border border-dashed border-t-border bg-t-bg-base/70">
											<Target className="h-5 w-5 text-t-text-tertiary" />
										</div>
										<p className="text-xs font-bold text-t-text-primary">
											Brak ustawionych celów
										</p>
										<p className="text-[11px] text-t-text-tertiary max-w-[200px]">
											Dodaj cel kwotowy w ustawieniach portfela, aby śledzić
											postęp na pierścieniach.
										</p>
										<Link
											href="/portfolios?from=overview"
											className="mt-1 text-[10px] font-bold uppercase tracking-widest text-theme-primary hover:underline"
										>
											Ustaw cele →
										</Link>
									</div>
								) : (
									<div className="relative h-[190px] w-[190px] flex items-center justify-center">
										<svg
											viewBox="0 0 180 180"
											className="h-full w-full overflow-visible"
											role="img"
											aria-label="Koncentryczne pierścienie postępu celów portfeli"
										>
											<g transform="rotate(-90 90 90)">
												{summary.goalItems.slice(0, 4).map((item, idx) => {
													const r = GOAL_RADII[idx];
													const c = 2 * Math.PI * r;
													const pct = item.goalPct ?? 0;
													const dash = (pct / 100) * c;
													const isActive = hoveredId === item.id;
													const isDimmed = hoveredId !== null && !isActive;

													return (
														<g
															key={item.id}
															onMouseEnter={() => setHoveredId(item.id)}
															onMouseLeave={() => setHoveredId(null)}
															className="cursor-pointer transition-opacity duration-200"
															style={{ opacity: isDimmed ? 0.28 : 1 }}
														>
															<circle
																cx="90"
																cy="90"
																r={r}
																fill="none"
																stroke="var(--t-border)"
																strokeWidth="7"
																strokeOpacity="0.4"
															/>
															<circle
																cx="90"
																cy="90"
																r={r}
																fill="none"
																stroke={getSeriesColor(idx)}
																strokeWidth={isActive ? 9 : 7}
																strokeLinecap="round"
																strokeDasharray={`${dash} ${c}`}
																className="transition-all duration-500"
															/>
														</g>
													);
												})}
											</g>
										</svg>

										<div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
											<span className="text-[9px] font-bold uppercase tracking-widest text-t-text-tertiary truncate max-w-[92px]">
												{centerLabel}
											</span>
											<span className="font-mono num text-lg font-black text-t-text-primary leading-tight">
												{centerValue}
											</span>
										</div>
									</div>
								)}
							</>
						)}
					</div>

					{/* Compact legend strip */}
					<div className="relative z-10 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 pt-2 border-t border-t-border-subtle">
						{summary.items.map((item, idx) => {
							const isActive = hoveredId === item.id;
							const legendPct =
								radarMode === "GOAL"
									? item.goalPct !== null
										? `${item.goalPct.toFixed(0)}%`
										: "—"
									: radarMode === "PROFIT"
										? isHidden
											? "••%"
											: `${item.pnlPct > 0 ? "+" : ""}${item.pnlPct.toFixed(1)}%`
										: `${item.sharePct.toFixed(1)}%`;

							return (
								<button
									key={item.id}
									type="button"
									onMouseEnter={() => setHoveredId(item.id)}
									onMouseLeave={() => setHoveredId(null)}
									className={cn(
										"inline-flex items-center gap-1.5 text-[11px] font-medium transition-opacity",
										hoveredId !== null && !isActive && "opacity-40",
									)}
								>
									<span
										className="h-2 w-2 rounded-full shrink-0"
										style={{
											backgroundColor:
												radarMode === "PROFIT" && isHidden
													? "#64748b"
													: getSeriesColor(idx),
										}}
									/>
									<span className="truncate max-w-[110px] text-t-text-secondary">
										{item.name}
									</span>
									<span className="font-mono num text-t-text-tertiary">
										{legendPct}
									</span>
								</button>
							);
						})}
					</div>
				</div>

				{/* =========================================
					RIGHT: CARDS / TABLE (AssetLedgerTable style)
				========================================= */}
				<div className="lg:col-span-7 xl:col-span-8 flex flex-col gap-3 min-w-0">
					{/* Toolbar mirroring AssetLedgerTable view mode toggle */}
					<div className="flex items-center justify-between gap-2">
						<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
							Portfele ({summary.items.length})
						</span>

						<div className="flex items-center gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-lg border border-t-border-subtle shrink-0">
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
						</div>
					</div>

					{/* VIEW 1: CARDS (matches AssetLedgerTable 3-band card anatomy) */}
					{viewMode === "cards" && (
						<div
							className={cn(
								"grid gap-3 flex-1 animate-in fade-in duration-300",
								summary.items.length === 1
									? "grid-cols-1"
									: "grid-cols-1 sm:grid-cols-2",
							)}
						>
							{summary.items.map((item, idx) => {
								const isActive =
									hoveredId === item.id ||
									(isFiltered && selectedIds.includes(item.id));
								const dotColor = getSeriesColor(idx);
								const formattedCurrent = formatCurrency(
									convertPLN(item.current),
								);
								const formattedInvested = formatCurrency(
									convertPLN(item.invested),
								);
								const formattedPnL = `${item.pnl > 0 ? "+" : ""}${formatCurrency(convertPLN(item.pnl))}`;
								const formattedPnLPct = `${item.pnlPct > 0 ? "+" : ""}${item.pnlPct.toFixed(2)}%`;

								return (
									<div
										key={item.id}
										onMouseEnter={() => setHoveredId(item.id)}
										onMouseLeave={() => setHoveredId(null)}
										onClick={() =>
											router.push(`/dashboard/${item.id}?from=overview`)
										}
										className={cn(
											"group flex flex-col bg-t-bg-panel border rounded-2xl shadow-sm overflow-hidden transition-colors cursor-pointer",
											isActive
												? "border-theme-border"
												: "border-t-border hover:border-theme-border/80",
										)}
									>
										{/* Top band */}
										<div className="flex items-start justify-between gap-2 p-4 border-b border-t-border-subtle bg-black/5 dark:bg-white/5">
											<div className="flex items-start gap-2.5 min-w-0">
												<span
													className="mt-1.5 h-2 w-2 rounded-full shrink-0"
													style={{ backgroundColor: dotColor }}
													aria-hidden="true"
												/>
												<div className="min-w-0">
													<div className="flex items-center gap-1.5">
														<Link
															href={`/dashboard/${item.id}?from=overview`}
															onClick={(e) => e.stopPropagation()}
															className="font-bold text-sm text-t-text-primary truncate hover:text-theme-primary transition-colors"
														>
															{item.name}
														</Link>
														<ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-t-text-tertiary opacity-0 group-hover:opacity-100 transition-opacity" />
													</div>
													<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary num">
														{formatPositionsLabel(item.activePositions)}
													</span>
												</div>
											</div>

											<Link
												href={`/dashboard/${item.id}/add-asset?source=overview`}
												onClick={(e) => e.stopPropagation()}
												title={`Dodaj aktywo do ${item.name}`}
												aria-label={`Dodaj aktywo do ${item.name}`}
												className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-t-border bg-t-bg-base text-t-text-tertiary hover:border-theme-border hover:text-theme-primary transition-colors"
											>
												<Plus className="h-3.5 w-3.5" />
											</Link>
										</div>

										{/* Middle band: allocation & optional goal bar */}
										<div className="p-4 flex flex-col gap-3 flex-1 justify-center">
											<div className="flex flex-col gap-1.5">
												<div className="flex justify-between items-center text-[10px] font-bold uppercase tracking-widest">
													<span className="text-t-text-tertiary">Alokacja</span>
													<span className="text-t-text-primary font-mono num">
														{item.sharePct.toFixed(1)}%
													</span>
												</div>
												<Progress
													value={item.sharePct}
													indicatorColor={dotColor}
													className="h-1.5 bg-slate-200 dark:bg-slate-800"
												/>
												{/* Direct inline backgroundColor avoids Progress indicatorColor parsing issues with color-mix */}
												{/* <div
													role="progressbar"
													aria-valuenow={Math.round(item.sharePct)}
													aria-valuemin={0}
													aria-valuemax={100}
													className="relative h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
												>
													<div
														className="h-full rounded-full transition-all duration-500"
														style={{
															width: `${Math.min(100, Math.max(0, item.sharePct))}%`,
															backgroundColor: dotColor,
														}}
													/>
												</div> */}
											</div>

											{item.goalPct !== null && (
												<div className="flex flex-col gap-1">
													<div className="flex justify-between items-center text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
														<span>Cel kwotowy</span>
														<span className="font-mono num text-t-text-secondary">
															{item.goalPct.toFixed(0)}%
														</span>
													</div>
													<div className="h-1 w-full rounded-full bg-t-border-subtle overflow-hidden">
														<div
															className="h-full rounded-full bg-t-text-secondary/60 transition-all duration-500"
															style={{ width: `${item.goalPct}%` }}
														/>
													</div>
												</div>
											)}
										</div>

										{/* Bottom band: invested / P&L & valuation */}
										<div className="p-4 bg-t-bg-base/30 dark:bg-black/20 border-t border-t-border-subtle flex items-end justify-between gap-2">
											<div className="flex flex-col gap-1 min-w-0">
												<span className="text-[10px] font-mono num text-t-text-tertiary truncate">
													Wkład:{" "}
													<AnimatedStat
														animationKey={`alloc-inv-${item.id}`}
														unitKey={currencySymbol}
														maskText="••• •••,••"
													>
														{formattedInvested}
													</AnimatedStat>{" "}
													{currencySymbol}
												</span>
												<div className="flex items-center gap-1.5 font-mono num text-xs font-bold">
													<span
														data-sensitive-tone="text"
														className={cn(
															item.pnl > 0
																? "text-gain"
																: item.pnl < 0
																	? "text-loss"
																	: "text-t-text-tertiary",
														)}
													>
														<AnimatedStat
															animationKey={`alloc-pnl-${item.id}`}
															unitKey={currencySymbol}
															maskText="••• •••,••"
														>
															{formattedPnL}
														</AnimatedStat>
													</span>
													<span
														data-sensitive-tone="badge"
														className={cn(
															"px-1.5 py-0.5 rounded-sm border border-transparent text-[10px]",
															item.pnl > 0
																? "bg-emerald-500/10 text-gain"
																: item.pnl < 0
																	? "bg-rose-500/10 text-loss"
																	: "bg-black/5 dark:bg-white/10 text-t-text-tertiary",
														)}
													>
														<AnimatedStat
															animationKey={`alloc-pct-${item.id}`}
															maskText="••,••%"
														>
															{formattedPnLPct}
														</AnimatedStat>
													</span>
												</div>
											</div>

											<div className="flex flex-col items-end shrink-0">
												<span className="text-[9px] font-bold uppercase tracking-widest text-t-text-tertiary mb-0.5">
													Wartość
												</span>
												<span className="text-base font-black text-t-text-primary font-mono num tracking-tight">
													<AnimatedStat
														animationKey={`alloc-val-${item.id}`}
														unitKey={currencySymbol}
														maskText="••• •••,••"
													>
														{formattedCurrent}
													</AnimatedStat>
													<span className="text-[10px] text-t-text-tertiary ml-1">
														{currencySymbol}
													</span>
												</span>
											</div>
										</div>
									</div>
								);
							})}
						</div>
					)}

					{/* VIEW 2: TABLE (matches AssetLedgerTable column and sticky styling) */}
					{viewMode === "table" && (
						<div className="w-full overflow-x-auto no-scrollbar rounded-2xl border border-t-border bg-t-bg-panel animate-in fade-in duration-300">
							<Table className="min-w-[600px]">
								<TableHeader>
									<TableRow className="border-b border-t-border-subtle hover:bg-transparent">
										<TableHead className="sticky left-0 z-20 rounded-tl-2xl bg-t-bg-sticky min-w-[180px] text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary py-4 shadow-[4px_0_12px_-4px_rgba(0,0,0,0.1)] dark:shadow-[4px_0_12px_-4px_rgba(0,0,0,0.5)] border-none">
											Portfel
										</TableHead>
										<TableHead className="w-32 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary text-center border-none">
											Alokacja (%)
										</TableHead>
										<TableHead className="hidden sm:table-cell text-right text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-none">
											Wkład
										</TableHead>
										<TableHead className="text-right text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-none">
											Zysk / Strata
										</TableHead>
										<TableHead className="text-right text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-none pr-3">
											Wartość Rynkowa
										</TableHead>
										<TableHead className="w-10 border-none px-0" />
									</TableRow>
								</TableHeader>
								<TableBody>
									{summary.items.map((item, idx) => {
										const isLast = idx === summary.items.length - 1;
										const dotColor = getSeriesColor(idx);
										const formattedCurrent = formatCurrency(
											convertPLN(item.current),
										);
										const formattedInvested = formatCurrency(
											convertPLN(item.invested),
										);
										const formattedPnL = `${item.pnl > 0 ? "+" : ""}${formatCurrency(convertPLN(item.pnl))}`;
										const formattedPnLPct = `${item.pnlPct > 0 ? "+" : ""}${item.pnlPct.toFixed(2)}%`;

										return (
											<TableRow
												key={item.id}
												onMouseEnter={() => setHoveredId(item.id)}
												onMouseLeave={() => setHoveredId(null)}
												onClick={() =>
													router.push(`/dashboard/${item.id}?from=overview`)
												}
												className="border-b border-t-border-subtle last:border-b-0 cursor-pointer hover:bg-t-hover transition-colors group"
											>
												<TableCell
													className={cn(
														"sticky left-0 z-10 py-3 bg-t-bg-sticky group-hover:bg-t-bg-sticky-hover shadow-[4px_0_12px_-4px_rgba(0,0,0,0.1)] dark:shadow-[4px_0_12px_-4px_rgba(0,0,0,0.5)] border-none transition-colors",
														isLast && "rounded-bl-2xl",
													)}
												>
													<div className="flex items-center gap-2.5 pl-1 min-w-0">
														<span
															className="h-2 w-2 rounded-full shrink-0"
															style={{ backgroundColor: dotColor }}
														/>
														<div className="min-w-0">
															<Link
																href={`/dashboard/${item.id}?from=overview`}
																onClick={(e) => e.stopPropagation()}
																className="block font-bold text-xs md:text-sm text-t-text-primary truncate group-hover:text-theme-primary transition-colors"
															>
																{item.name}
															</Link>
															<span className="text-[10px] font-bold text-t-text-tertiary uppercase tracking-wider num">
																{formatPositionsLabel(item.activePositions)}
															</span>
														</div>
													</div>
												</TableCell>

												<TableCell className="border-none">
													<div className="space-y-1.5 px-2">
														<div className="flex justify-center text-[10px] font-bold font-mono num text-t-text-primary">
															{item.sharePct.toFixed(1)}%
														</div>
														<Progress
															value={item.sharePct}
															indicatorColor={dotColor}
															className="h-2 bg-slate-200 dark:bg-slate-800"
														/>
														{/* Direct inline backgroundColor ensures color-mix fills render consistently */}
														{/* <div
															role="progressbar"
															aria-valuenow={Math.round(item.sharePct)}
															aria-valuemin={0}
															aria-valuemax={100}
															className="relative h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
														>
															<div
																className="h-full rounded-full transition-all duration-500"
																style={{
																	width: `${Math.min(100, Math.max(0, item.sharePct))}%`,
																	backgroundColor: dotColor,
																}}
															/>
														</div> */}
													</div>
												</TableCell>

												<TableCell className="hidden sm:table-cell text-right font-mono num text-xs text-t-text-secondary border-none">
													<AnimatedStat
														animationKey={`alloc-tbl-inv-${item.id}`}
														unitKey={currencySymbol}
														maskText="••• •••,••"
													>
														{formattedInvested}
													</AnimatedStat>{" "}
													<span className="text-[10px] text-t-text-tertiary">
														{currencySymbol}
													</span>
												</TableCell>

												<TableCell className="text-right border-none">
													<div
														data-sensitive-tone="text"
														className={cn(
															"text-xs md:text-sm font-bold font-mono num tracking-tight",
															item.pnl > 0
																? "text-gain"
																: item.pnl < 0
																	? "text-loss"
																	: "text-t-text-tertiary",
														)}
													>
														<div>
															<AnimatedStat
																animationKey={`alloc-tbl-pnl-${item.id}`}
																unitKey={currencySymbol}
																maskText="••• •••,••"
															>
																{formattedPnL}
															</AnimatedStat>
														</div>
														<div className="text-[9px] md:text-[10px] opacity-85 mt-0.5">
															<AnimatedStat
																animationKey={`alloc-tbl-pct-${item.id}`}
																maskText="••,••%"
															>
																{formattedPnLPct}
															</AnimatedStat>
														</div>
													</div>
												</TableCell>

												<TableCell className="text-right font-mono num border-none pr-3">
													<span className="text-xs md:text-sm font-bold text-t-text-primary">
														<AnimatedStat
															animationKey={`alloc-tbl-val-${item.id}`}
															unitKey={currencySymbol}
															maskText="••• •••,••"
														>
															{formattedCurrent}
														</AnimatedStat>
													</span>
													<span className="text-[10px] font-bold text-t-text-tertiary ml-1">
														{currencySymbol}
													</span>
												</TableCell>

												<TableCell
													className="border-none px-1 pr-2 text-right"
													onClick={(e) => e.stopPropagation()}
												>
													<Link
														href={`/dashboard/${item.id}/add-asset?source=overview`}
														title={`Dodaj aktywo do ${item.name}`}
														aria-label={`Dodaj aktywo do ${item.name}`}
														className="inline-flex h-7 w-7 items-center justify-center rounded-md text-t-text-tertiary hover:bg-t-hover hover:text-theme-primary transition-colors"
													>
														<Plus className="h-3.5 w-3.5" />
													</Link>
												</TableCell>
											</TableRow>
										);
									})}
								</TableBody>
							</Table>
						</div>
					)}
				</div>
			</div>
		</SectionLayout>
	);
}
