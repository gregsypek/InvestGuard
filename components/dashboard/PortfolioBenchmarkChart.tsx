"use client";

import {
	Brush,
	CartesianGrid,
	ComposedChart,
	Line,
	ReferenceLine,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import { Check, Plus, SlidersHorizontal, TrendingUp } from "lucide-react";
import { EndPills, PillItem, THEME_COLORS } from "../shared/EndPills";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useEffect, useMemo, useState } from "react";

import { ChartCardLayout } from "../shared/ChartCardLayout";
import { FilterBadge } from "../shared/FilterBadge";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { pl } from "date-fns/locale";
import { useChartContext } from "../providers/ChartProvider";

export interface BenchmarkDataPoint {
	date: string | Date;
	[key: string]: string | number | Date;
}

interface PortfolioInfo {
	id: string;
	name: string;
	colorTheme?: string;
}

interface PortfolioBenchmarkChartProps {
	data: BenchmarkDataPoint[];
	userIndices: string[];
	portfolios: PortfolioInfo[];
	activeIds: string[];
	chartMode: "VALUE" | "PERCENTAGE";
	setChartMode?: (mode: "VALUE" | "PERCENTAGE") => void;
	activeRange?: string;
	onRangeChange?: (range: string) => void;
	isRangeDisabled?: (range: string) => boolean;
	titleInside?: string;
	subtitleInside?: string;
	sumPortfolioIds?: string[];
	isCustomSum?: boolean;
	onSumPortfolioIdsChange?: (ids: string[] | null) => void;
}

const INDEX_COLORS: Record<string, string> = {
	SP500: "#8b5cf6",
	NASDAQ: "#ec4899",
	WIG20: "#3b82f6",
	DAX: "#06b6d4",
	BTC: "#f59e0b",
	GOLD: "#fbbf24",
};

const TOTAL_KEY = "TOTAL_CAPITAL";
// Distinct emerald avoids collision with WIG20 (#3b82f6) and portfolio blue themes
const TOTAL_COLOR = "#10b981";

const TIME_RANGES = ["1W", "1M", "3M", "YTD", "1Y", "3Y", "5Y", "MAX"];

export function PortfolioBenchmarkChart({
	data,
	userIndices,
	portfolios,
	activeIds,
	chartMode,
	setChartMode,
	activeRange,
	onRangeChange,
	isRangeDisabled,
	titleInside,
	subtitleInside,
	sumPortfolioIds,
	isCustomSum = false,
	onSumPortfolioIdsChange,
}: PortfolioBenchmarkChartProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const [hiddenLines, setHiddenLines] = useState<Record<string, boolean>>({});
	// Keep individual portfolios collapsed by default to avoid duplicating PortfoliosComparisonChart
	const [showIndividualPortfolios, setShowIndividualPortfolios] =
		useState(false);
	const [isMobile, setIsMobile] = useState(false);
	const [isSumMenuOpen, setIsSumMenuOpen] = useState(false);

	const dataLen = data?.length ?? 0;
	const lastIdx = Math.max(0, dataLen - 1);

	const [brushIndex, setBrushIndex] = useState({ start: 0, end: lastIdx });

	const currentDataKey =
		dataLen > 0
			? `${dataLen}-${String(data[0].date)}-${String(data[lastIdx].date)}`
			: "empty";

	const [prevDataKey, setPrevDataKey] = useState(currentDataKey);

	// Reset brush bounds synchronously during render when the series window changes
	if (currentDataKey !== prevDataKey) {
		setPrevDataKey(currentDataKey);
		setBrushIndex({ start: 0, end: lastIdx });
	}

	const brush = useMemo(() => {
		const start = Math.min(Math.max(0, brushIndex.start), lastIdx);
		const end = Math.min(Math.max(start, brushIndex.end), lastIdx);
		return { start, end };
	}, [brushIndex.start, brushIndex.end, lastIdx]);

	useEffect(() => {
		const checkMobile = () => setIsMobile(window.innerWidth < 640);
		checkMobile();
		window.addEventListener("resize", checkMobile);
		return () => window.removeEventListener("resize", checkMobile);
	}, []);

	// Declared before effectiveSumIds to avoid TDZ errors during render
	const allowedPortfolios = useMemo(
		() =>
			portfolios.filter(
				(p) => activeIds.includes("ALL") || activeIds.includes(p.id),
			),
		[portfolios, activeIds],
	);

	const effectiveSumIds = useMemo(() => {
		if (sumPortfolioIds && sumPortfolioIds.length > 0) return sumPortfolioIds;
		return allowedPortfolios.map((p) => p.id);
	}, [sumPortfolioIds, allowedPortfolios]);

	const includedPortfolios = useMemo(
		() => portfolios.filter((p) => effectiveSumIds.includes(p.id)),
		[portfolios, effectiveSumIds],
	);

	const sumSummaryText = useMemo(() => {
		if (includedPortfolios.length === 0) return "Brak";
		if (includedPortfolios.length === portfolios.length) {
			return `Wszystkie (${includedPortfolios.length})`;
		}
		return includedPortfolios.map((p) => p.name).join(" + ");
	}, [includedPortfolios, portfolios.length]);

	// Only allow single-portfolio overlays in % mode (VALUE mode simulates indices via PME on sum cash flows)
	const isPortfoliosVisible =
		chartMode === "PERCENTAGE" && showIndividualPortfolios;

	const visiblePortfolioIds = useMemo(
		() =>
			isPortfoliosVisible
				? allowedPortfolios.filter((p) => !hiddenLines[p.id]).map((p) => p.id)
				: [],
		[isPortfoliosVisible, allowedPortfolios, hiddenLines],
	);

	const visibleIndices = useMemo(
		() => userIndices.filter((idx) => !hiddenLines[idx]),
		[userIndices, hiddenLines],
	);

	const pills = useMemo<PillItem[]>(() => {
		if (!data?.length) return [];
		const out: PillItem[] = [];

		if (!hiddenLines[TOTAL_KEY]) {
			for (let i = brush.end; i >= brush.start; i--) {
				const v = data[i]?.[TOTAL_KEY];
				if (v != null) {
					out.push({
						id: TOTAL_KEY,
						color: TOTAL_COLOR,
						value: Number(v),
						index: i - brush.start,
					});
					break;
				}
			}
		}

		if (isPortfoliosVisible) {
			allowedPortfolios.forEach((p) => {
				if (!visiblePortfolioIds.includes(p.id)) return;
				const color = THEME_COLORS[p.colorTheme || "blue"] || THEME_COLORS.blue;
				for (let i = brush.end; i >= brush.start; i--) {
					const v = data[i]?.[p.id];
					if (v != null) {
						out.push({
							id: p.id,
							color,
							value: Number(v),
							index: i - brush.start,
						});
						break;
					}
				}
			});
		}

		userIndices.forEach((idx) => {
			if (!visibleIndices.includes(idx)) return;
			const color = INDEX_COLORS[idx] || "#64748b";
			for (let i = brush.end; i >= brush.start; i--) {
				const v = data[i]?.[idx];
				if (v != null) {
					out.push({
						id: idx,
						color,
						value: Number(v),
						index: i - brush.start,
					});
					break;
				}
			}
		});

		return out;
	}, [
		data,
		isPortfoliosVisible,
		allowedPortfolios,
		userIndices,
		visiblePortfolioIds,
		visibleIndices,
		hiddenLines,
		brush.start,
		brush.end,
	]);

	const yDomain = useMemo<[number, number]>(() => {
		const keysToCheck = [...visiblePortfolioIds, ...visibleIndices];
		if (!hiddenLines[TOTAL_KEY]) keysToCheck.push(TOTAL_KEY);

		if (!data?.length || keysToCheck.length === 0) return [-5, 5];

		let min = Infinity;
		let max = -Infinity;

		for (let i = brush.start; i <= brush.end; i++) {
			keysToCheck.forEach((key) => {
				const v = data[i]?.[key];
				if (v != null) {
					const n = Number(v);
					if (n < min) min = n;
					if (n > max) max = n;
				}
			});
		}

		if (!isFinite(min) || !isFinite(max)) return [-5, 5];
		if (chartMode === "PERCENTAGE") {
			min = Math.min(min, 0);
			max = Math.max(max, 0);
		}
		const pad = (max - min || 1) * 0.12;
		return [min - pad, max + pad];
	}, [
		data,
		visiblePortfolioIds,
		visibleIndices,
		hiddenLines,
		brush.start,
		brush.end,
		chartMode,
	]);

	if (!data || dataLen === 0) {
		return (
			<div className="flex items-center justify-center h-full min-h-75 opacity-60">
				<p className="text-xs font-bold uppercase tracking-widest text-t-text-tertiary">
					Brak danych do benchmarku
				</p>
			</div>
		);
	}

	const toggleLine = (id: string) => {
		setHiddenLines((prev) => ({ ...prev, [id]: !prev[id] }));
	};

	const togglePortfolioInSum = (portfolioId: string) => {
		if (!onSumPortfolioIdsChange) return;
		const exists = effectiveSumIds.includes(portfolioId);
		// Keep at least one portfolio selected in TOTAL_CAPITAL
		if (exists && effectiveSumIds.length <= 1) return;
		const next = exists
			? effectiveSumIds.filter((id) => id !== portfolioId)
			: [...effectiveSumIds, portfolioId];
		onSumPortfolioIdsChange(next);
	};

	const renderChip = (
		id: string,
		label: string,
		color: string,
		isDashed = false,
	) => {
		const isSelected = !hiddenLines[id];
		return (
			<button
				key={id}
				type="button"
				aria-pressed={isSelected}
				onClick={() => toggleLine(id)}
				className={cn(
					"inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer",
					isSelected
						? "bg-t-bg-base border-t-border text-t-text-primary shadow-xs"
						: "bg-transparent border-t-border-subtle text-t-text-tertiary opacity-50 hover:opacity-80",
				)}
			>
				<span
					className={cn(
						"w-3.5 h-0 shrink-0 border-t-2",
						isDashed ? "border-dashed" : "border-solid",
					)}
					style={{ borderColor: color }}
				/>
				<span className={cn(!isSelected && "line-through")}>{label}</span>
			</button>
		);
	};

	const topControls = setChartMode ? (
		<div className="flex items-center gap-1">
			<FilterBadge
				id={currencySymbol}
				label={currencySymbol}
				isSelected={chartMode === "VALUE"}
				onToggle={() => setChartMode("VALUE")}
			/>
			<FilterBadge
				id="%"
				label="%"
				isSelected={chartMode === "PERCENTAGE"}
				onToggle={() => setChartMode("PERCENTAGE")}
			/>
		</div>
	) : undefined;

	// Single unified bar combining color-coded legend, custom sum selector, and toggle controls
	const combinedOverlay = (
		<div className="flex flex-wrap items-center gap-1.5 md:justify-end justify-center w-full">
			<div className="relative inline-flex items-center gap-1">
				{renderChip(
					TOTAL_KEY,
					`Suma Portfeli (${includedPortfolios.length}/${portfolios.length})`,
					TOTAL_COLOR,
					false,
				)}

				{onSumPortfolioIdsChange && portfolios.length > 1 && (
					<button
						type="button"
						onClick={() => setIsSumMenuOpen((prev) => !prev)}
						aria-expanded={isSumMenuOpen}
						title="Wybierz portfele wchodzące w skład sumy"
						className={cn(
							"inline-flex items-center justify-center rounded-full border p-1.5 transition-colors cursor-pointer",
							isCustomSum
								? "border-emerald-500/40 bg-emerald-500/10 text-emerald-500"
								: "border-t-border bg-t-bg-base text-t-text-tertiary hover:text-t-text-primary hover:bg-t-hover",
						)}
					>
						<SlidersHorizontal className="w-3 h-3" />
					</button>
				)}

				{isSumMenuOpen && onSumPortfolioIdsChange && (
					<>
						{/* Invisible backdrop closes menu on outside click */}
						<div
							className="fixed inset-0 z-40"
							onClick={() => setIsSumMenuOpen(false)}
						/>
						<div
							className={cn(
								"absolute top-full mt-2 z-50 w-60 rounded-xl border border-t-border bg-t-bg-panel p-2.5 shadow-xl",
								userIndices.length === 0 ? "right-0" : "left-0",
							)}
						>
							<div className="flex items-center justify-between gap-2 border-b border-t-border-subtle pb-2 mb-2">
								<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
									Skład sumy
								</span>
								{isCustomSum && (
									<button
										type="button"
										onClick={() => {
											onSumPortfolioIdsChange(null);
											setIsSumMenuOpen(false);
										}}
										className="text-[10px] font-bold text-blue-500 hover:underline cursor-pointer"
									>
										Jak w nagłówku
									</button>
								)}
							</div>

							<div className="space-y-1">
								{portfolios.map((p) => {
									const checked = effectiveSumIds.includes(p.id);
									const isLastChecked = checked && effectiveSumIds.length === 1;
									const dotColor =
										THEME_COLORS[p.colorTheme || "blue"] || THEME_COLORS.blue;

									return (
										<button
											key={p.id}
											type="button"
											disabled={isLastChecked}
											onClick={() => togglePortfolioInSum(p.id)}
											className={cn(
												"flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors",
												checked
													? "bg-t-bg-base text-t-text-primary font-semibold"
													: "text-t-text-secondary hover:bg-t-hover",
												isLastChecked
													? "opacity-60 cursor-not-allowed"
													: "cursor-pointer",
											)}
										>
											<span className="flex items-center gap-2 min-w-0">
												<span
													className="w-2 h-2 rounded-full shrink-0"
													style={{ backgroundColor: dotColor }}
												/>
												<span className="truncate">{p.name}</span>
											</span>
											<span
												className={cn(
													"flex h-4 w-4 shrink-0 items-center justify-center rounded border",
													checked
														? "border-emerald-500 bg-emerald-500 text-white"
														: "border-t-border bg-transparent",
												)}
											>
												{checked && <Check className="w-3 h-3 stroke-3" />}
											</span>
										</button>
									);
								})}
							</div>

							<button
								type="button"
								onClick={() =>
									onSumPortfolioIdsChange(portfolios.map((p) => p.id))
								}
								className="mt-2 w-full rounded-lg border border-t-border-subtle py-1 text-[10px] font-bold uppercase tracking-wider text-t-text-tertiary hover:bg-t-hover hover:text-t-text-primary transition-colors cursor-pointer"
							>
								Zaznacz wszystkie
							</button>
						</div>
					</>
				)}
			</div>

			{userIndices.length > 0 && (
				<div className="hidden sm:block w-px h-4 bg-t-border mx-1" />
			)}
			{userIndices.map((idx) =>
				renderChip(idx, idx, INDEX_COLORS[idx] || "#64748b", true),
			)}

			{chartMode === "PERCENTAGE" && allowedPortfolios.length > 0 && (
				<>
					<div className="hidden sm:block w-px h-4 bg-t-border mx-1" />
					{isPortfoliosVisible &&
						allowedPortfolios.map((p) =>
							renderChip(
								p.id,
								p.name,
								THEME_COLORS[p.colorTheme || "blue"] || THEME_COLORS.blue,
								false,
							),
						)}
					<button
						type="button"
						onClick={() => setShowIndividualPortfolios((prev) => !prev)}
						className="inline-flex items-center gap-1 rounded-full border border-dashed border-t-border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-t-text-tertiary hover:text-t-text-primary hover:bg-t-hover transition-colors cursor-pointer"
					>
						<Plus
							className={cn(
								"w-3 h-3 transition-transform",
								isPortfoliosVisible && "rotate-45",
							)}
						/>
						{isPortfoliosVisible ? "Ukryj portfele" : "Portfele"}
					</button>
				</>
			)}
		</div>
	);

	const leader = [...pills].sort((a, b) => b.value - a.value)[0];
	const leaderName =
		leader?.id === TOTAL_KEY
			? "Suma Portfeli"
			: portfolios.find((p) => p.id === leader?.id)?.name || leader?.id;
	const leaderValue = leader
		? chartMode === "PERCENTAGE"
			? `${leader.value > 0 ? "+" : ""}${leader.value.toFixed(2)}%`
			: `${formatCurrency(convertPLN(leader.value))} ${currencySymbol}`
		: null;
	const isLeaderPositive = (leader?.value ?? 0) >= 0;

	const headerExtra = (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
			{leader && (
				<div
					className={cn(
						"hidden md:flex items-center gap-1.5 rounded-full border px-2.5 py-1",
						chartMode === "VALUE"
							? "bg-blue-500/10 border-blue-500/20 text-blue-500"
							: isLeaderPositive
								? "bg-emerald-500/10 border-emerald-500/20 text-emerald-500"
								: "bg-rose-500/10 border-rose-500/20 text-rose-500",
					)}
				>
					<span className="text-[11px] font-bold tabular-nums">
						<span className="text-t-text-tertiary mr-1 font-medium">
							PROWADZI:
						</span>
						{leaderName} {leaderValue}
					</span>
				</div>
			)}
			<span className="text-[10px] font-medium text-t-text-tertiary">
				W sumie:{" "}
				<strong className="font-semibold text-t-text-secondary">
					{sumSummaryText}
				</strong>
				{isCustomSum ? " (własny wybór)" : " (z nagłówka)"}
			</span>
			<span className="hidden lg:inline text-[10px] font-medium text-t-text-tertiary opacity-80">
				•{" "}
				{chartMode === "VALUE"
					? "PME: te same wpłaty i wypłaty zainwestowane w indeksy"
					: "Linia ciągła: portfel • przerywana: indeksy"}
			</span>
		</div>
	);

	const footerRanges = onRangeChange
		? TIME_RANGES.map((range) => {
				const disabled = isRangeDisabled ? isRangeDisabled(range) : false;
				return (
					<div
						key={range}
						className={cn(
							!activeRange && "opacity-40 grayscale pointer-events-none",
							disabled &&
								"opacity-30 grayscale cursor-not-allowed pointer-events-none",
						)}
					>
						<FilterBadge
							id={range}
							label={range}
							isSelected={activeRange === range && !disabled}
							onToggle={disabled ? () => {} : (id) => onRangeChange?.(id)}
						/>
					</div>
				);
			})
		: null;

	return (
		<ChartCardLayout
			title={titleInside || "Benchmark Portfeli"}
			subtitle={
				subtitleInside || "Stopa zwrotu i wycena Twoich strategii na tle rynków"
			}
			controls={topControls}
			icon={TrendingUp}
			headerExtra={headerExtra}
			topOverlay={combinedOverlay}
			footer={footerRanges}
		>
			<div className="w-full flex-1 min-h-0 border-b border-t-border-subtle pb-2 relative h-full">
				{pills.length === 0 && (
					<div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
						<p className="text-[11px] font-bold uppercase tracking-widest text-t-text-tertiary opacity-70">
							Zaznacz co najmniej jedną serię powyżej
						</p>
					</div>
				)}
				<ResponsiveContainer width="100%" height="100%">
					<ComposedChart
						data={data}
						margin={{
							top: 40,
							right: isMobile ? 35 : 50,
							left: 16,
							bottom: 0,
						}}
					>
						<CartesianGrid
							strokeDasharray="4 4"
							vertical={false}
							stroke="var(--t-border)"
						/>
						<XAxis dataKey="date" hide />
						<YAxis
							orientation="right"
							axisLine={false}
							tickLine={false}
							tick={{
								fontSize: 10,
								fill: "var(--t-text-tertiary)",
								fontWeight: 500,
							}}
							tickFormatter={(val) =>
								chartMode === "PERCENTAGE"
									? `${val > 0 ? "+" : ""}${Math.round(val)}%`
									: new Intl.NumberFormat("pl-PL", {
											notation: "compact",
											compactDisplay: "short",
										}).format(convertPLN(val))
							}
							domain={yDomain}
							allowDataOverflow
							width={isMobile ? 42 : 58}
						/>
						{chartMode === "PERCENTAGE" && (
							<ReferenceLine
								y={0}
								stroke="var(--t-border-strong, var(--t-border))"
								strokeWidth={1}
							/>
						)}
						<Tooltip
							content={
								<BenchmarkTooltip
									hiddenLines={hiddenLines}
									chartMode={chartMode}
									portfolios={portfolios}
									sumSummaryText={sumSummaryText}
								/>
							}
							offset={15}
							cursor={{ stroke: "var(--t-border-subtle)", strokeWidth: 2 }}
							wrapperStyle={{
								zIndex: 1000,
								outline: "none",
								pointerEvents: "none",
							}}
						/>

						{dataLen > 1 && (
							<Brush
								key={currentDataKey}
								dataKey="date"
								height={24}
								startIndex={brush.start}
								endIndex={brush.end}
								stroke="var(--t-text-tertiary)"
								fill="transparent"
								onChange={(e) => {
									if (
										e &&
										Number.isFinite(e.startIndex) &&
										Number.isFinite(e.endIndex) &&
										e.startIndex >= 0 &&
										e.endIndex <= lastIdx &&
										(e.startIndex !== brush.start || e.endIndex !== brush.end)
									) {
										setBrushIndex({ start: e.startIndex, end: e.endIndex });
									}
								}}
								tickFormatter={(val) => {
									const date = new Date(val);
									const isShortRange = ["1W", "1M", "3M", "YTD"].includes(
										activeRange || "",
									);
									return date.toLocaleDateString(
										"pl-PL",
										isShortRange
											? { day: "numeric", month: "short" }
											: { month: "short", year: "2-digit" },
									);
								}}
								traveller={(props: any) => {
									const { x, y, width, height } = props;
									return (
										<g
											transform={`translate(${x}, ${y})`}
											className="cursor-ew-resize"
										>
											<rect
												x={0}
												y={0}
												width={width}
												height={height}
												rx={4}
												fill="var(--t-text-tertiary)"
											/>
											<line
												x1={width / 2}
												y1={height * 0.25}
												x2={width / 2}
												y2={height * 0.75}
												stroke="var(--t-bg-base)"
												strokeWidth={2}
												strokeLinecap="round"
											/>
										</g>
									);
								}}
							/>
						)}

						{/* Market indices: secondary dashed reference lines */}
						{userIndices.map((idx) => {
							if (hiddenLines[idx]) return null;
							return (
								<Line
									key={`idx-${idx}`}
									type="monotone"
									dataKey={idx}
									name={idx}
									stroke={INDEX_COLORS[idx] || "#64748b"}
									strokeWidth={2}
									strokeDasharray="5 5"
									connectNulls={true}
									dot={false}
									activeDot={{ r: 4, strokeWidth: 0 }}
									opacity={0.85}
									pointerEvents="none"
									isAnimationActive={false}
								/>
							);
						})}

						{/* Combined portfolio: primary solid bold line */}
						{!hiddenLines[TOTAL_KEY] && (
							<Line
								key={`port-${TOTAL_KEY}`}
								connectNulls={true}
								type="monotone"
								dataKey={TOTAL_KEY}
								name="Suma Portfeli"
								stroke={TOTAL_COLOR}
								strokeWidth={3.5}
								dot={false}
								activeDot={{
									r: 6,
									fill: TOTAL_COLOR,
									stroke: "var(--t-bg-panel)",
									strokeWidth: 2,
								}}
								pointerEvents="none"
								isAnimationActive={false}
							/>
						)}

						{/* Individual portfolios: opt-in overlay available in % mode only */}
						{isPortfoliosVisible &&
							allowedPortfolios.map((p) => {
								if (hiddenLines[p.id]) return null;
								const themeColor =
									THEME_COLORS[p.colorTheme || "blue"] || THEME_COLORS.blue;

								return (
									<Line
										key={`port-${p.id}`}
										connectNulls={true}
										type="monotone"
										dataKey={p.id}
										name={p.name}
										stroke={themeColor}
										strokeWidth={2}
										opacity={0.8}
										dot={false}
										activeDot={{
											r: 5,
											fill: themeColor,
											stroke: "var(--t-bg-panel)",
											strokeWidth: 2,
										}}
										pointerEvents="none"
										isAnimationActive={false}
									/>
								);
							})}

						<EndPills
							pills={pills}
							count={brush.end - brush.start + 1}
							domain={yDomain}
							mode={chartMode}
							currencySymbol={currencySymbol}
							convertPLN={convertPLN}
						/>
					</ComposedChart>
				</ResponsiveContainer>
			</div>
		</ChartCardLayout>
	);
}

// ----------------------------------------------------------------------
// TOOLTIP
// ----------------------------------------------------------------------
interface TooltipPayloadItem {
	dataKey: string;
	value: number;
	name: string;
	color: string;
	payload?: BenchmarkDataPoint;
}

interface BenchmarkTooltipProps {
	active?: boolean;
	payload?: TooltipPayloadItem[];
	label?: string;
	hiddenLines?: Record<string, boolean>;
	chartMode: "VALUE" | "PERCENTAGE";
	portfolios: PortfolioInfo[];
	sumSummaryText: string;
}

function BenchmarkTooltip({
	active,
	payload,
	label,
	hiddenLines,
	chartMode,
	portfolios,
	sumSummaryText,
}: BenchmarkTooltipProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	if (!active || !payload || payload.length === 0 || !label) return null;

	const uniquePayload = Array.from(
		new Map(payload.map((item) => [item.dataKey, item])).values(),
	);

	const sortedPayload = uniquePayload
		.filter((entry) => !(hiddenLines && hiddenLines[entry.dataKey]))
		.sort((a, b) => b.value - a.value);

	const rawRow = payload[0]?.payload;
	const rawTotal = rawRow?.[TOTAL_KEY];
	const totalValue =
		rawTotal !== undefined && Number.isFinite(Number(rawTotal))
			? Number(rawTotal)
			: null;

	const topEntry = sortedPayload[0];
	const isTopPositive = topEntry ? topEntry.value >= 0 : true;

	return (
		<div className="bg-t-bg-panel/95 backdrop-blur-md border border-t-border rounded-xl p-4 shadow-xl min-w-60 max-w-75 relative overflow-hidden">
			<div
				className={cn(
					"absolute top-0 left-0 right-0 h-0.5 bg-linear-to-r",
					chartMode === "VALUE"
						? "from-blue-400 to-blue-600"
						: isTopPositive
							? "from-emerald-400 to-emerald-600"
							: "from-rose-400 to-rose-600",
				)}
			/>
			<p className="text-[10px] font-bold text-t-text-tertiary uppercase tracking-widest mb-3 border-b border-t-border pb-1.5">
				{format(new Date(label), "dd MMMM yyyy", { locale: pl })}
			</p>
			<div className="space-y-2.5">
				{sortedPayload.map((entry, index) => {
					const isPositive = entry.value >= 0;
					const isTotal = entry.dataKey === TOTAL_KEY;
					const isPortfolio =
						isTotal || portfolios.some((p) => p.id === entry.dataKey);
					const displayName = isTotal ? "Suma Portfeli" : entry.name;
					const diffFromTotal =
						!isTotal && totalValue !== null ? entry.value - totalValue : null;

					return (
						<div
							key={`${entry.dataKey}-${index}`}
							className={cn(
								"flex justify-between items-center gap-6",
								isPortfolio &&
									"bg-t-bg-base -mx-2 px-2 py-1.5 rounded-lg border border-t-border",
							)}
						>
							<div className="flex items-center gap-2 min-w-0">
								<span
									className="w-2 h-2 rounded-full shrink-0"
									style={{ backgroundColor: entry.color }}
								/>
								<div className="min-w-0">
									<span
										className={cn(
											"block text-xs line-clamp-1 max-w-35",
											isPortfolio
												? "font-bold text-t-text-primary"
												: "font-medium text-t-text-secondary",
										)}
									>
										{displayName}
									</span>
									{isTotal && (
										<span className="block text-[9px] text-t-text-tertiary line-clamp-1 max-w-35">
											{sumSummaryText}
										</span>
									)}
								</div>
							</div>
							<div className="text-right shrink-0">
								<span
									className={cn(
										"text-sm font-bold tabular-nums whitespace-nowrap",
										chartMode === "VALUE"
											? "text-t-text-primary"
											: isPositive
												? "text-emerald-500"
												: "text-rose-500",
									)}
								>
									{chartMode === "PERCENTAGE"
										? `${isPositive ? "+" : ""}${Number(entry.value).toFixed(2)}%`
										: `${formatCurrency(convertPLN(entry.value))} ${currencySymbol}`}
								</span>
								{diffFromTotal !== null && (
									<p className="text-[9px] font-medium tabular-nums text-t-text-tertiary whitespace-nowrap">
										vs portfel: {diffFromTotal >= 0 ? "+" : ""}
										{chartMode === "PERCENTAGE"
											? `${diffFromTotal.toFixed(2)} p.p.`
											: `${formatCurrency(convertPLN(diffFromTotal), 0)} ${currencySymbol}`}
									</p>
								)}
							</div>
						</div>
					);
				})}
			</div>
		</div>
	);
}
