"use client";

import {
	Brush,
	CartesianGrid,
	ComposedChart,
	Line,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import { EndPills, PillItem } from "../shared/EndPills";
import {
	Info,
	LineChart as LineChartIcon,
	TrendingDown,
	TrendingUp,
	X,
} from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import {
	convertCurrency,
	formatCurrency,
	getCurrencySymbol,
} from "@/lib/utils/format-currency";

import { ChartCardLayout } from "../shared/ChartCardLayout";
import { FilterBadge } from "../shared/FilterBadge";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { pl } from "date-fns/locale";
import { useChartContext } from "../providers/ChartProvider";

export interface MarketHistoryPoint {
	date: string;
	value: number;
}

interface MarketTooltipProps {
	active?: boolean;
	payload?: Array<{ value?: number }>;
	label?: string | number;
	color: string;
	currency: string;
	currencySymbol: string;
	exchangeRates: Record<string, number>;
}

interface MarketDetailChartProps {
	data: MarketHistoryPoint[];
	name: string;
	ticker?: string;
	color?: string;
	srcCurrency?: string;
	onClose?: () => void;
}

const TIME_RANGES = ["1W", "1M", "3M", "YTD", "1Y", "3Y", "5Y", "MAX"] as const;
type TimeRange = (typeof TIME_RANGES)[number];

const MS_PER_DAY = 24 * 60 * 60 * 1000;

// Parse date-only strings (YYYY-MM-DD) strictly at UTC midnight
function parseDateToUtcMs(dateStr: string): number {
	const trimmed = dateStr.trim();
	if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
		return Date.parse(`${trimmed}T00:00:00.000Z`);
	}
	return Date.parse(trimmed);
}

export function MarketDetailChart({
	data,
	name,
	ticker,
	color = "var(--theme-primary)",
	srcCurrency = "USD",
	onClose,
}: MarketDetailChartProps) {
	const { currency, exchangeRates } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);
	const [isMobile, setIsMobile] = useState(false);

	const [activeRange, setActiveRange] = useState<TimeRange>("1Y");
	const [customBrush, setCustomBrush] = useState<{
		start: number;
		end: number;
	} | null>(null);

	useEffect(() => {
		const checkMobile = () => setIsMobile(window.innerWidth < 640);
		checkMobile();
		window.addEventListener("resize", checkMobile);
		return () => window.removeEventListener("resize", checkMobile);
	}, []);

	// Normalize, validate timestamps, and sort ascending
	const sortedData = useMemo(() => {
		if (!Array.isArray(data) || data.length === 0) return [];
		return data
			.map((d) => ({
				...d,
				ts: parseDateToUtcMs(d.date),
			}))
			.filter((d) => Number.isFinite(d.ts))
			.sort((a, b) => a.ts - b.ts);
	}, [data]);

	// Check whether we have enough points to enable time-range slicing
	const hasEnoughHistory = sortedData.length >= 5;

	const historySpanDays = useMemo(() => {
		if (sortedData.length < 2) return 0;
		const firstTs = sortedData[0].ts;
		const lastTs = sortedData[sortedData.length - 1].ts;
		return Math.max(0, (lastTs - firstTs) / MS_PER_DAY);
	}, [sortedData]);

	const isRangeAvailable = useMemo(() => {
		const earliestYear =
			sortedData.length > 0 ? new Date(sortedData[0].ts).getUTCFullYear() : 0;
		const latestYear =
			sortedData.length > 0
				? new Date(sortedData[sortedData.length - 1].ts).getUTCFullYear()
				: 0;

		return (range: TimeRange): boolean => {
			if (!hasEnoughHistory) return range === "MAX";
			switch (range) {
				case "1W":
					return historySpanDays >= 5;
				case "1M":
					return historySpanDays >= 25;
				case "3M":
					return historySpanDays >= 85;
				case "YTD":
					return earliestYear < latestYear;
				case "1Y":
					return historySpanDays >= 355;
				case "3Y":
					return historySpanDays >= 1065;
				case "5Y":
					return historySpanDays >= 1600;
				case "MAX":
				default:
					return true;
			}
		};
	}, [sortedData, hasEnoughHistory, historySpanDays]);

	// Fall back to MAX if the selected range exceeds the available history span
	const effectiveRange: TimeRange = isRangeAvailable(activeRange)
		? activeRange
		: "MAX";

	const startDateFormatted = useMemo(() => {
		if (sortedData.length === 0) return "";
		return format(new Date(sortedData[0].ts), "dd MMMM yyyy", { locale: pl });
	}, [sortedData]);

	const filteredData = useMemo(() => {
		if (sortedData.length === 0) return [];
		if (!hasEnoughHistory || effectiveRange === "MAX") return sortedData;

		// Anchor range cutoffs to the latest available quote date instead of wall-clock today
		const latestDate = new Date(sortedData[sortedData.length - 1].ts);
		const cutoff = new Date(latestDate.getTime());

		switch (effectiveRange) {
			case "1W":
				cutoff.setUTCDate(cutoff.getUTCDate() - 7);
				break;
			case "1M":
				cutoff.setUTCMonth(cutoff.getUTCMonth() - 1);
				break;
			case "3M":
				cutoff.setUTCMonth(cutoff.getUTCMonth() - 3);
				break;
			case "YTD":
				cutoff.setTime(Date.UTC(latestDate.getUTCFullYear(), 0, 1));
				break;
			case "1Y":
				cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
				break;
			case "3Y":
				cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 3);
				break;
			case "5Y":
				cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 5);
				break;
		}

		const cutoffMs = cutoff.getTime();
		const filtered = sortedData.filter((d) => d.ts >= cutoffMs);
		return filtered.length >= 2 ? filtered : sortedData.slice(-2);
	}, [sortedData, effectiveRange, hasEnoughHistory]);

	// Convert prices into the currently selected UI currency using shared FX helper
	const chartDataWithCurrency = useMemo(() => {
		return filteredData.map((d) => ({
			date: d.date,
			value: convertCurrency(d.value, srcCurrency, currency, exchangeRates),
		}));
	}, [filteredData, srcCurrency, currency, exchangeRates]);

	const brush = useMemo(() => {
		const lastIdx = Math.max(0, chartDataWithCurrency.length - 1);
		if (!customBrush) return { start: 0, end: lastIdx };
		const start = Math.min(Math.max(0, customBrush.start), lastIdx);
		const end = Math.min(Math.max(start, customBrush.end), lastIdx);
		return { start, end };
	}, [customBrush, chartDataWithCurrency.length]);

	const percentChange = useMemo(() => {
		if (chartDataWithCurrency.length === 0) return 0;
		const startVal = chartDataWithCurrency[brush.start]?.value ?? 0;
		const endVal = chartDataWithCurrency[brush.end]?.value ?? 0;
		if (startVal === 0) return 0;
		return ((endVal - startVal) / startVal) * 100;
	}, [chartDataWithCurrency, brush.start, brush.end]);

	const yDomain = useMemo<[number, number]>(() => {
		if (chartDataWithCurrency.length === 0) return [-5, 5];
		let min = Infinity;
		let max = -Infinity;
		for (let i = brush.start; i <= brush.end; i++) {
			const v = chartDataWithCurrency[i]?.value;
			if (v != null) {
				if (v < min) min = v;
				if (v > max) max = v;
			}
		}
		if (!isFinite(min) || !isFinite(max)) return [-5, 5];
		const pad = (max - min || 1) * 0.1;
		return [min - pad, max + pad];
	}, [chartDataWithCurrency, brush.start, brush.end]);

	const pills = useMemo<PillItem[]>(() => {
		if (chartDataWithCurrency.length === 0) return [];
		const lastVal =
			chartDataWithCurrency[brush.end]?.value ??
			chartDataWithCurrency[chartDataWithCurrency.length - 1]?.value;
		return [
			{
				id: ticker || name,
				color,
				value: lastVal,
				index: brush.end - brush.start,
			},
		];
	}, [chartDataWithCurrency, brush.start, brush.end, ticker, name, color]);

	if (sortedData.length < 2) {
		return (
			<div className="flex flex-col items-center justify-center p-8 bg-t-bg-panel border border-t-border rounded-2xl shadow-sm my-4">
				<p className="text-sm font-bold text-t-text-primary mb-1">
					Brak pełnej historii wycen
				</p>
				<p className="text-xs text-t-text-secondary text-center max-w-md">
					Dla waloru <strong>{name}</strong> nie zebrano jeszcze wystarczającej
					ilości danych historycznych.
				</p>
			</div>
		);
	}

	const footerContent = (
		<div className="relative z-10 flex flex-wrap items-center justify-between gap-2 w-full">
			{hasEnoughHistory ? (
				<div className="flex flex-wrap items-center gap-1.5">
					{TIME_RANGES.map((range) => {
						const enabled = isRangeAvailable(range);
						return (
							<div
								key={range}
								className={cn(!enabled && "opacity-40 pointer-events-none")}
								title={
									enabled
										? undefined
										: `Dostępne po zebraniu dłuższej historii (dane od ${startDateFormatted})`
								}
							>
								<FilterBadge
									id={range}
									label={range}
									isSelected={effectiveRange === range}
									onToggle={() => {
										setActiveRange(range);
										setCustomBrush(null);
									}}
								/>
							</div>
						);
					})}
				</div>
			) : (
				<span className="text-[10px] font-medium text-t-text-tertiary">
					Zakres czasowy zablokowany • Zbieranie danych w toku
				</span>
			)}

			{onClose && (
				<button
					type="button"
					onClick={onClose}
					className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-t-border bg-t-bg-base text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary hover:text-t-text-primary hover:border-theme-border transition-colors ml-auto"
				>
					<X className="h-3 w-3" />
					Zamknij
				</button>
			)}
		</div>
	);
	return (
		<div className="w-full animate-in slide-in-from-top-4 fade-in duration-300 mb-6">
			<div className="relative h-[400px] sm:h-[500px] w-full flex flex-col bg-t-bg-panel border border-t-border rounded-2xl p-2 sm:p-4 shadow-md overflow-hidden">
				<ChartCardLayout
					title={name}
					subtitle={
						<div className="flex items-center gap-2 mt-1">
							<span className="text-xs text-t-text-secondary">
								{ticker
									? `Symbol: ${ticker}`
									: "Historia wycen zebrana z rynku"}
							</span>
							<div
								className={cn(
									"flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold tracking-widest",
									percentChange >= 0
										? "bg-gain/10 text-gain"
										: "bg-loss/10 text-loss",
								)}
							>
								{percentChange >= 0 ? (
									<TrendingUp className="w-3 h-3" />
								) : (
									<TrendingDown className="w-3 h-3" />
								)}
								{percentChange >= 0 ? "+" : ""}
								{percentChange.toFixed(2)}%
							</div>
						</div>
					}
					icon={LineChartIcon}
					footer={footerContent}
				>
					<div className="w-full flex-1 min-h-0 overflow-hidden border-b border-t-border-subtle pb-2 relative">
						<ResponsiveContainer width="100%" height="100%">
							<ComposedChart
								data={chartDataWithCurrency}
								margin={{
									top: 20,
									right: isMobile ? 30 : 40,
									left: 10,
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
										`${formatCurrency(val, 1, currency, currency, exchangeRates)}\u00A0${currencySymbol}`
									}
									domain={yDomain}
									width={isMobile ? 45 : 55}
								/>
								<Tooltip
									content={
										<MarketTooltip
											color={color}
											currency={currency}
											currencySymbol={currencySymbol}
											exchangeRates={exchangeRates}
										/>
									}
									cursor={{ stroke: "var(--t-border-subtle)", strokeWidth: 2 }}
								/>
								{/* Remount Brush whenever ticker, range, or series length changes to clear internal indices */}
								{hasEnoughHistory && chartDataWithCurrency.length > 1 && (
									<Brush
										key={`${ticker || name}-${effectiveRange}-${chartDataWithCurrency.length}`}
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
												Number.isFinite(e.endIndex)
											) {
												const lastIdx = Math.max(
													0,
													chartDataWithCurrency.length - 1,
												);
												// Keep customBrush null when brush covers the entire visible range
												if (e.startIndex <= 0 && e.endIndex >= lastIdx) {
													setCustomBrush(null);
												} else {
													setCustomBrush({
														start: e.startIndex,
														end: e.endIndex,
													});
												}
											}
										}}
									/>
								)}
								<Line
									type="monotone"
									dataKey="value"
									stroke={color}
									strokeWidth={3}
									dot={false}
									activeDot={{
										r: 6,
										fill: color,
										stroke: "var(--t-bg-panel)",
										strokeWidth: 2,
									}}
									isAnimationActive={false}
								/>
								<EndPills
									pills={pills}
									count={brush.end - brush.start + 1}
									domain={yDomain}
									mode="VALUE"
									currencySymbol={currencySymbol}
									convertPLN={(v) => v}
								/>
							</ComposedChart>
						</ResponsiveContainer>
					</div>
				</ChartCardLayout>
			</div>

			{!hasEnoughHistory && (
				<div className="flex items-center gap-2.5 p-3 mt-3 rounded-xl bg-theme-soft border border-theme-border text-t-text-primary text-xs font-medium shadow-sm">
					<Info className="w-4 h-4 shrink-0 text-theme-primary" />
					<span>
						Zbieranie historii w toku. Wykres prezentuje wstępne dane gromadzone
						od dnia <strong>{startDateFormatted}</strong>.
					</span>
				</div>
			)}
		</div>
	);
}

function MarketTooltip({
	active,
	payload,
	label,
	color,
	currency,
	currencySymbol,
	exchangeRates,
}: MarketTooltipProps) {
	if (!active || !payload || payload.length === 0) return null;
	const val = payload[0].value;
	const labelMs = parseDateToUtcMs(String(label));
	return (
		<div className="bg-t-bg-panel/95 backdrop-blur-md border border-t-border rounded-xl p-3 shadow-xl min-w-[200px]">
			<p className="text-[10px] font-bold text-t-text-tertiary uppercase tracking-widest mb-2 border-b border-t-border pb-1">
				{Number.isFinite(labelMs)
					? format(new Date(labelMs), "dd MMMM yyyy", { locale: pl })
					: String(label)}
			</p>
			<div className="flex flex-col gap-1 mb-2">
				<div className="flex justify-between items-center gap-4">
					<div className="flex items-center gap-1.5">
						<span
							className="w-2 h-2 rounded-full"
							style={{ backgroundColor: color }}
						/>
						<span className="text-xs font-bold text-t-text-primary">
							Wycena Rynkowa
						</span>
					</div>
					<span className="text-sm font-bold tabular-nums text-t-text-primary">
						{formatCurrency(val, 2, currency, currency, exchangeRates)}
						{"\u00A0"}
						{currencySymbol}
					</span>
				</div>
			</div>
			<div className="pt-2 mt-2 border-t border-t-border-subtle">
				<p className="text-[9px] text-t-text-tertiary leading-tight">
					Dane historyczne pobrane na koniec sesji giełdowej.
				</p>
			</div>
		</div>
	);
}
