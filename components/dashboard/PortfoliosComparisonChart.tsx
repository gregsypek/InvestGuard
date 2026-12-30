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
import { EndPills, PillItem, THEME_COLORS } from "../shared/EndPills";
import React, { useEffect, useMemo, useState } from "react";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";

import { ChartCardLayout } from "../shared/ChartCardLayout";
import { FilterBadge } from "../shared/FilterBadge";
import { KpiStrip } from "../shared/KpiStrip";
import { WalletCards } from "lucide-react";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { pl } from "date-fns/locale";
import { useChartContext } from "../providers/ChartProvider";

interface PortfolioDataPoint {
	date: string | Date;
	[portfolioId: string]: string | number | Date;
}

interface PortfolioInfo {
	id: string;
	name: string;
	colorTheme?: string;
}

interface PortfoliosComparisonChartProps {
	data: PortfolioDataPoint[];
	portfolios: PortfolioInfo[];
	activeIds: string[];
	chartMode: "VALUE" | "PERCENTAGE";
	setChartMode?: (mode: "VALUE" | "PERCENTAGE") => void;
	activeRange?: string;
	onRangeChange?: (range: string) => void;
	dataMode?: "REAL" | "SIMULATED";
	titleInside?: string;
	subtitleInside?: string;
	isRangeDisabled?: (range: string) => boolean;
	expandedHeaderExtra?: React.ReactNode;
}

interface TooltipPayloadItem {
	dataKey: string;
	value: number;
	name: string;
	color: string;
}

interface ComparisonTooltipProps {
	active?: boolean;
	payload?: TooltipPayloadItem[];
	label?: string | Date;
	hiddenLines: Record<string, boolean>;
	chartMode: "VALUE" | "PERCENTAGE";
}

const TIME_RANGES = ["1W", "1M", "3M", "YTD", "1Y", "3Y", "5Y", "MAX"];

export function PortfoliosComparisonChart({
	data,
	portfolios,
	activeIds,
	chartMode,
	setChartMode,
	activeRange,
	onRangeChange,
	dataMode,
	titleInside,
	subtitleInside,
	isRangeDisabled,
	expandedHeaderExtra,
}: PortfoliosComparisonChartProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const [hiddenLines, setHiddenLines] = useState<Record<string, boolean>>({});
	const [prevActiveIds, setPrevActiveIds] = useState<string>("");
	const [isMobile, setIsMobile] = useState(false);

	const [brushIndex, setBrushIndex] = useState({
		start: 0,
		end: data && data.length > 0 ? data.length - 1 : 0,
	});

	// Include activeRange so range changes always reset brush bounds cleanly
	const currentDataKey =
		data && data.length > 0
			? `${activeRange || "ALL"}-${data.length}-${String(data[0].date)}-${String(data[data.length - 1].date)}`
			: `empty-${activeRange || "ALL"}`;

	const [prevDataKey, setPrevDataKey] = useState(currentDataKey);

	if (currentDataKey !== prevDataKey) {
		setPrevDataKey(currentDataKey);
		setBrushIndex({
			start: 0,
			end: data && data.length > 0 ? data.length - 1 : 0,
		});
	}

	const dataLen = data?.length ?? 0;
	const lastIdx = Math.max(0, dataLen - 1);
	const brush = useMemo(() => {
		const start = Math.min(Math.max(0, brushIndex.start), lastIdx);
		const end = Math.min(Math.max(start, brushIndex.end), lastIdx);
		return { start, end };
	}, [brushIndex.start, brushIndex.end, lastIdx]);

	const allowedPortfolios = useMemo(
		() =>
			portfolios.filter(
				(p) => activeIds.includes("ALL") || activeIds.includes(p.id),
			),
		[portfolios, activeIds],
	);

	const visibleIds = useMemo(
		() => allowedPortfolios.filter((p) => !hiddenLines[p.id]).map((p) => p.id),
		[allowedPortfolios, hiddenLines],
	);

	const currentActiveIdsStr = activeIds.join(",");

	useEffect(() => {
		const checkMobile = () => setIsMobile(window.innerWidth < 640);
		checkMobile();
		window.addEventListener("resize", checkMobile);
		return () => window.removeEventListener("resize", checkMobile);
	}, []);

	useEffect(() => {
		if (currentActiveIdsStr !== prevActiveIds) {
			setPrevActiveIds(currentActiveIdsStr);
			const nextHidden: Record<string, boolean> = {};
			portfolios.forEach((p) => {
				nextHidden[p.id] = !(
					activeIds.includes("ALL") || activeIds.includes(p.id)
				);
			});
			setHiddenLines(nextHidden);
		}
	}, [currentActiveIdsStr, portfolios, activeIds, prevActiveIds]);

	const pills = useMemo<PillItem[]>(() => {
		if (!data?.length) return [];
		const out: PillItem[] = [];
		allowedPortfolios.forEach((p) => {
			if (!visibleIds.includes(p.id)) return;
			const color = THEME_COLORS[p.colorTheme || "blue"] || THEME_COLORS.blue;
			for (
				let i = Math.min(brush.end, data.length - 1);
				i >= brush.start;
				i--
			) {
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
		return out;
	}, [data, allowedPortfolios, visibleIds, brush.start, brush.end]);

	const yDomain = useMemo<[number, number]>(() => {
		if (!data?.length || visibleIds.length === 0) return [-5, 5];
		let min = Infinity;
		let max = -Infinity;
		for (let i = brush.start; i <= Math.min(brush.end, data.length - 1); i++) {
			visibleIds.forEach((id) => {
				const v = data[i]?.[id];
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
	}, [data, visibleIds, brush.start, brush.end, chartMode]);

	if (!data || data.length === 0 || portfolios.length === 0) {
		return (
			<div className="flex flex-col items-center justify-center h-full min-h-[300px] bg-t-bg-panel border border-t-border rounded-2xl shadow-sm text-center space-y-2 opacity-60">
				<p className="text-xs font-bold uppercase tracking-widest text-t-text-tertiary">
					Brak danych do porównania
				</p>
			</div>
		);
	}

	const toggleLine = (id: string) => {
		setHiddenLines((prev) => ({ ...prev, [id]: !prev[id] }));
	};

	// Unified chip selector replacing duplicate legend and FilterBadge rows
	const portfoliosOverlay = allowedPortfolios.map((p) => {
		const isVisible = !hiddenLines[p.id];
		const themeColor =
			THEME_COLORS[p.colorTheme || "blue"] || THEME_COLORS.blue;

		return (
			<button
				key={p.id}
				type="button"
				aria-pressed={isVisible}
				onClick={() => toggleLine(p.id)}
				className={cn(
					"inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer",
					isVisible
						? "bg-t-bg-base border-t-border text-t-text-primary shadow-xs"
						: "bg-transparent border-t-border-subtle text-t-text-tertiary opacity-50 hover:opacity-80",
				)}
			>
				<span
					className="w-3.5 h-0 shrink-0 border-t-2 border-solid"
					style={{ borderColor: themeColor }}
				/>
				<span className={cn(!isVisible && "line-through")}>{p.name}</span>
			</button>
		);
	});

	const topControls = setChartMode ? (
		<div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-t-bg-base/70 border border-t-border">
			<FilterBadge
				id={currencySymbol}
				label={currencySymbol}
				showIcon={false}
				isSelected={chartMode === "VALUE"}
				onToggle={() => setChartMode("VALUE")}
				className="border-transparent"
			/>
			<FilterBadge
				id="%"
				label="%"
				showIcon={false}
				isSelected={chartMode === "PERCENTAGE"}
				onToggle={() => setChartMode("PERCENTAGE")}
				className="border-transparent"
			/>
		</div>
	) : null;

	const leader = [...pills].sort((a, b) => b.value - a.value)[0];
	const leaderName = portfolios.find((p) => p.id === leader?.id)?.name;
	const leaderValue = leader
		? chartMode === "PERCENTAGE"
			? `${leader.value > 0 ? "+" : ""}${leader.value.toFixed(2)}%`
			: `${formatCurrency(convertPLN(leader.value))} ${currencySymbol}`
		: null;
	const isLeaderPositive = (leader?.value ?? 0) >= 0;

	const headerExtra = (
		<div className="flex flex-wrap items-center justify-center md:justify-start gap-x-3 gap-y-1.5">
			{leader && (
				<div
					className={cn(
						"flex items-center gap-1.5 rounded-full border px-2.5 py-1",
						chartMode === "VALUE"
							? "bg-theme-soft border-theme-border text-theme-primary"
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
			<span className="hidden lg:inline text-[10px] font-medium text-t-text-tertiary opacity-80">
				Kliknij nazwę portfela powyżej wykresu, aby pokazać lub ukryć serię
			</span>
		</div>
	);

	const footerRanges = onRangeChange
		? TIME_RANGES.map((range) => {
				const disabled =
					dataMode !== "SIMULATED" && isRangeDisabled
						? isRangeDisabled(range)
						: false;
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
							showIcon={false}
							isSelected={activeRange === range && !disabled}
							onToggle={disabled ? () => {} : (id) => onRangeChange?.(id)}
						/>
					</div>
				);
			})
		: null;
	return (
		<ChartCardLayout
			title={titleInside || "Wyścig Portfeli"}
			subtitle={subtitleInside || "Porównanie Strategii"}
			icon={WalletCards}
			controls={topControls}
			headerExtra={headerExtra}
			expandedHeaderExtra={expandedHeaderExtra}
			topOverlay={portfoliosOverlay}
			footer={footerRanges}
		>
			<div className="w-full flex-1 min-h-0 relative">
				{pills.length === 0 && (
					<div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
						<p className="text-[11px] font-bold uppercase tracking-widest text-t-text-tertiary opacity-70">
							Zaznacz co najmniej jeden portfel powyżej
						</p>
					</div>
				)}
				<ResponsiveContainer width="100%" height="100%">
					<ComposedChart
						data={data}
						syncId="portfolioSyncComparison"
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
								<ComparisonTooltip
									hiddenLines={hiddenLines}
									chartMode={chartMode}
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
						{allowedPortfolios.map((p) => {
							const themeColor =
								THEME_COLORS[p.colorTheme || "blue"] || THEME_COLORS.blue;
							if (hiddenLines[p.id]) return null;
							return (
								<Line
									key={`line-${p.id}`}
									connectNulls
									type="monotone"
									dataKey={p.id}
									name={p.name}
									stroke={themeColor}
									strokeWidth={2.5}
									dot={false}
									activeDot={{
										r: 6,
										strokeWidth: 2,
										fill: themeColor,
										stroke: "var(--t-bg-panel)",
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

function ComparisonTooltip({
	active,
	payload,
	label,
	hiddenLines,
	chartMode,
}: ComparisonTooltipProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	if (!active || !payload || !payload.length) return null;

	const cleanPayload = payload.filter(
		(p) => !String(p.dataKey).startsWith("lastValue_") && p.dataKey !== "date",
	);

	const sortedPayload = [...cleanPayload]
		.filter((entry) => !(hiddenLines && hiddenLines[entry.dataKey]))
		.sort((a, b) => b.value - a.value);

	const topEntry = sortedPayload[0];
	const isTopPositive = topEntry ? topEntry.value >= 0 : true;

	return (
		<div className="bg-t-bg-panel/95 backdrop-blur-md border border-t-border rounded-xl p-4 shadow-xl min-w-[260px] relative overflow-hidden">
			<div
				className={cn(
					"absolute top-0 left-0 right-0 h-0.5 bg-linear-to-r",
					chartMode === "VALUE"
						? "from-(--theme-primary) to-(--theme-primary)"
						: isTopPositive
							? "from-emerald-400 to-emerald-600"
							: "from-rose-400 to-rose-600",
				)}
			/>
			<p className="text-[10px] font-bold text-t-text-tertiary uppercase tracking-widest mb-3 border-b border-t-border pb-1.5">
				{format(new Date(label as string | Date), "dd MMMM yyyy", {
					locale: pl,
				})}
			</p>
			<div className="space-y-2.5">
				{sortedPayload.map((entry, index) => {
					const isPositive = entry.value >= 0;
					return (
						<div
							key={index}
							className="flex justify-between items-center gap-6"
						>
							<div className="flex items-center gap-2 min-w-0">
								<span
									className="w-2 h-2 rounded-full shrink-0"
									style={{ backgroundColor: entry.color }}
								/>
								<span className="text-xs font-medium text-t-text-secondary line-clamp-1">
									{entry.name}
								</span>
							</div>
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
						</div>
					);
				})}
			</div>
		</div>
	);
}
