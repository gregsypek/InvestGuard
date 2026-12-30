"use client";

import {
	Area,
	Bar,
	CartesianGrid,
	Cell,
	ComposedChart,
	Legend,
	Line,
	ReferenceLine,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useEffect, useState } from "react";

import { ChartCardLayout } from "../shared/ChartCardLayout";
import { FilterBadge } from "../shared/FilterBadge";
import { PortfolioWithAssets } from "@/lib/types";
import { TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { pl } from "date-fns/locale";
import { useChartContext } from "../providers/ChartProvider";

export interface AbsolutePnLDataPoint {
	date: string;
	exactChangePLN: number;
	totalPortfolioValue: number;
	netCashFlow: number;
	isLive?: boolean;
}

// 1. Add optional prop to AbsoluteDailyPnLChartProps
interface AbsoluteDailyPnLChartProps {
	data: AbsolutePnLDataPoint[];
	portfolios?: PortfolioWithAssets[];
	activeIds?: string[];
	onPortfolioToggle?: (id: string) => void;
	activeRange?: string;
	onRangeChange?: (range: string) => void;
	dataMode?: "REAL" | "SIMULATED";
	isRangeDisabled?: (range: string) => boolean;
	// Disable header TWR pill when a parent KPI strip already shows the same values
	showSummaryBadge?: boolean;
	// Kept for backwards compatibility with callers like DashboardAnalytics
	tabLayout?: boolean;
	// Optional block (e.g. KpiStrip) rendered in fullscreen and PNG exports
	expandedHeaderExtra?: React.ReactNode;
	// Optional custom range buttons (defaults to TIME_RANGES)
	timeRanges?: readonly string[];
}

interface CashFlowDotProps {
	cx?: number;
	cy?: number;
	index?: number;
	payload?: AbsolutePnLDataPoint;
}

const TIME_RANGES = ["1W", "1M", "3M", "6M", "YTD", "1Y", "3Y", "5Y", "MAX"];

function formatCompactAxisTick(converted: number): string {
	const abs = Math.abs(converted);
	if (abs < 0.5) return "0";
	const sign = converted < 0 ? "\u2212" : "";
	if (abs >= 10_000) {
		return `${sign}${(abs / 1000).toFixed(0)}k`;
	}
	if (abs >= 1_000) {
		return `${sign}${(abs / 1000).toFixed(1).replace(/\.0$/, "").replace(".", ",")}k`;
	}
	return `${sign}${Math.round(abs)}`;
}

function formatSignedCurrency(amount: number, decimals = 2): string {
	const threshold = decimals > 0 ? 0.5 / Math.pow(10, decimals) : 0.5;
	const normalized = Math.abs(amount) < threshold ? 0 : amount;
	const sign = normalized > 0 ? "+" : normalized < 0 ? "\u2212" : "";
	return `${sign}${formatCurrency(Math.abs(normalized), decimals)}`;
}

function formatSignedPercent(value: number): string {
	const normalized = Math.abs(value) < 0.005 ? 0 : value;
	const sign = normalized > 0 ? "+" : normalized < 0 ? "\u2212" : "";
	return `${sign}${Math.abs(normalized).toFixed(2).replace(".", ",")}%`;
}

export function AbsoluteDailyPnLChart({
	data,
	portfolios,
	activeIds = [],
	onPortfolioToggle,
	activeRange,
	onRangeChange,
	dataMode,
	isRangeDisabled,
	showSummaryBadge = true,
	expandedHeaderExtra,
	timeRanges,
}: AbsoluteDailyPnLChartProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);
	const [isMobile, setIsMobile] = useState(false);

	useEffect(() => {
		const handleResize = () => {
			setIsMobile(window.innerWidth < 640);
		};
		handleResize();
		window.addEventListener("resize", handleResize);
		return () => window.removeEventListener("resize", handleResize);
	}, []);

	const footerRanges = onRangeChange
		? (timeRanges ?? TIME_RANGES).map((range) => {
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
							isSelected={activeRange === range && !disabled}
							onToggle={disabled ? () => {} : (id) => onRangeChange(id)}
						/>
					</div>
				);
			})
		: null;

	if (!data || data.length === 0) {
		return (
			<ChartCardLayout
				title="Nominalny Wynik Dzienny"
				subtitle={`${activeRange ? `Zakres: ${activeRange} • ` : ""}Oś Y przedstawia wynik w ${currencySymbol}`}
				icon={TrendingUp}
				footer={footerRanges}
				watermarkVariant="none"
			>
				<div className="flex items-center justify-center flex-1 h-full min-h-[240px] opacity-60 px-4 text-center">
					<p className="text-xs font-bold uppercase tracking-widest text-t-text-tertiary">
						Brak danych do wyliczenia dziennego wyniku
					</p>
				</div>
			</ChartCardLayout>
		);
	}

	const maxAbsPnL = Math.max(
		...data.map((d) => Math.abs(d.exactChangePLN)),
		50,
	);
	const maxAbsCashFlow = Math.max(
		...data.map((d) => Math.abs(d.netCashFlow)),
		1000,
	);
	const hasNegativeValues = data.some(
		(d) => d.exactChangePLN < 0 || d.netCashFlow < 0,
	);
	// Keep y=0 aligned at the exact same vertical fraction on both axes
	const lowerRatio = hasNegativeValues ? 1.2 : 0.2;
	const upperRatio = 1.2;
	const pnlDomain: [number, number] = [
		-maxAbsPnL * lowerRatio,
		maxAbsPnL * upperRatio,
	];
	const cashDomain: [number, number] = [
		-maxAbsCashFlow * lowerRatio,
		maxAbsCashFlow * upperRatio,
	];

	const spanDays =
		data.length >= 2
			? Math.abs(
					new Date(data[data.length - 1].date).getTime() -
						new Date(data[0].date).getTime(),
				) / 86_400_000
			: 0;
	const isShortRange = activeRange
		? ["1W", "1M", "3M", "YTD"].includes(activeRange)
		: spanDays <= 120;

	let trendBadge = undefined;
	if (showSummaryBadge) {
		let twrMultiplier = 1;
		let totalPnL = 0;

		data.forEach((d) => {
			totalPnL += d.exactChangePLN;
			const startingCapital =
				d.totalPortfolioValue - d.exactChangePLN - d.netCashFlow;
			if (startingCapital > 0) {
				twrMultiplier *= 1 + d.exactChangePLN / startingCapital;
			}
		});

		const pnlPercent = (twrMultiplier - 1) * 100;
		const normalizedPct = Math.abs(pnlPercent) < 0.005 ? 0 : pnlPercent;
		const isTwrPositive = normalizedPct >= 0;
		const isNominalPositive = totalPnL >= 0;

		trendBadge = (
			<div className="flex flex-wrap justify-center md:justify-start items-center gap-2 md:gap-3">
				<div
					className={cn(
						"flex items-center gap-1.5 rounded-full border px-2 py-0.5 sm:px-2.5 sm:py-1",
						isTwrPositive
							? "bg-emerald-500/10 border-emerald-500/20"
							: "bg-rose-500/10 border-rose-500/20",
					)}
				>
					<span
						className={cn(
							"text-[11px] font-bold tabular-nums",
							isTwrPositive ? "text-emerald-500" : "text-rose-500",
						)}
					>
						<span className="text-t-text-tertiary mr-1 font-medium">TWR:</span>
						{formatSignedPercent(normalizedPct)}
					</span>
					<span
						className={cn(
							"text-[10px] font-semibold tabular-nums opacity-80",
							isNominalPositive ? "text-emerald-500" : "text-rose-500",
						)}
					>
						({formatSignedCurrency(convertPLN(totalPnL), 0)}
						<span className="text-[8px] font-medium ml-0.5">
							{currencySymbol}
						</span>
						)
					</span>
				</div>

				{/* Named group scopes hover state strictly to the tooltip trigger */}
				<div className="group/tooltip relative hidden sm:flex items-center justify-center w-5 h-5 cursor-help z-50">
					<div className="w-full h-full rounded-full border border-t-text-tertiary flex items-center justify-center">
						<span className="text-[10px] font-bold text-t-text-tertiary transition-colors">
							i
						</span>
					</div>

					<div className="absolute top-full mt-2 left-1/2 -translate-x-1/2 w-56 p-3 bg-t-bg-panel border border-t-border rounded-xl shadow-xl opacity-0 invisible scale-95 group-hover/tooltip:opacity-100 group-hover/tooltip:visible group-hover/tooltip:scale-100 transition-all duration-200 pointer-events-none z-50">
						<p className="text-[10px] text-t-text-secondary leading-relaxed normal-case">
							<strong className="text-t-text-primary block mb-1">
								Stopa TWR (Time-Weighted Return)
							</strong>
							Pokazuje czystą skuteczność portfela. Ignoruje wpływ Twoich wpłat
							i wypłat w tym okresie, traktując je neutralnie.
						</p>
					</div>
				</div>
			</div>
		);
	}

	const renderLegend = () => {
		const liveEntry = data.find((d) => d.isLive);
		const isTodayPositive = (liveEntry?.exactChangePLN ?? 0) >= 0;

		return (
			<div className="flex flex-wrap items-center justify-center gap-x-4 sm:gap-x-6 gap-y-1.5 pt-0 mt-2">
				<div className="flex items-center gap-1.5">
					<span className="w-2.5 h-2.5 rounded-full bg-linear-to-br from-emerald-400 to-emerald-600 shadow-[0_0_8px_rgba(16,185,129,0.5)] shrink-0" />
					<span className="text-[9px] sm:text-[10px] uppercase font-bold tracking-widest text-t-text-secondary">
						Dzienny Wynik
					</span>
				</div>
				{liveEntry && (
					<div className="flex items-center gap-1.5 animate-in fade-in duration-200">
						<span
							className={`inline-block w-3 h-3 rounded-sm border border-dashed shrink-0 ${
								isTodayPositive
									? "bg-emerald-500/20 border-emerald-500"
									: "bg-rose-500/20 border-rose-500"
							}`}
						/>
						<span className="text-[9px] sm:text-[10px] uppercase font-bold tracking-widest text-t-text-secondary">
							Dzisiaj
						</span>
					</div>
				)}
				<div className="flex items-center gap-1.5">
					<span
						className="w-2.5 h-2.5 rounded-full shrink-0"
						style={{
							backgroundColor: "var(--theme-primary)",
							boxShadow: "0 0 8px var(--theme-soft)",
						}}
					/>
					<span className="text-[9px] sm:text-[10px] uppercase font-bold tracking-widest text-t-text-secondary">
						Transfery
					</span>
				</div>
			</div>
		);
	};

	const portfoliosOverlay = portfolios?.map((p) => {
		const isActive = activeIds.includes("ALL") || activeIds.includes(p.id);
		return (
			<FilterBadge
				key={p.id}
				id={p.id}
				label={p.name}
				isSelected={isActive}
				onToggle={() => onPortfolioToggle?.(p.id)}
			/>
		);
	});

	// 3. Forward it to ChartCardLayout
	return (
		<ChartCardLayout
			title="Nominalny Wynik Dzienny"
			subtitle={`${activeRange ? `Zakres: ${activeRange} • ` : ""}Oś Y przedstawia wynik w ${currencySymbol}`}
			icon={TrendingUp}
			headerExtra={trendBadge}
			expandedHeaderExtra={expandedHeaderExtra}
			topOverlay={portfoliosOverlay}
			footer={footerRanges}
		>
			<div className="w-full flex-1 min-h-0 relative z-10 flex flex-col">
				<div className="w-full flex-1 min-h-[240px] pb-1 relative h-full">
					<ResponsiveContainer
						width="100%"
						height="100%"
						minWidth={1}
						minHeight={1}
					>
						<ComposedChart
							data={data}
							margin={{
								top: 10,
								right: isMobile ? 0 : 8,
								left: isMobile ? -8 : 4,
								bottom: isMobile ? 28 : 20,
							}}
						>
							<defs>
								<linearGradient
									id="positiveBarGradient"
									x1="0"
									y1="0"
									x2="0"
									y2="1"
								>
									<stop offset="0%" stopColor="#34d399" stopOpacity={0.95} />
									<stop offset="100%" stopColor="#059669" stopOpacity={0.85} />
								</linearGradient>
								<linearGradient
									id="negativeBarGradient"
									x1="0"
									y1="0"
									x2="0"
									y2="1"
								>
									<stop offset="0%" stopColor="#fb7185" stopOpacity={0.95} />
									<stop offset="100%" stopColor="#e11d48" stopOpacity={0.85} />
								</linearGradient>
								<linearGradient
									id="cashFlowGradient"
									x1="0"
									y1="0"
									x2="1"
									y2="0"
								>
									<stop offset="0%" stopColor="var(--theme-primary)" />
									<stop offset="100%" stopColor="var(--theme-primary)" />
								</linearGradient>
								<linearGradient
									id="cashFlowAreaGradient"
									x1="0"
									y1="0"
									x2="0"
									y2="1"
								>
									<stop
										offset="0%"
										stopColor="var(--theme-primary)"
										stopOpacity={0.25}
									/>
									<stop
										offset="100%"
										stopColor="var(--theme-primary)"
										stopOpacity={0}
									/>
								</linearGradient>
								<filter
									id="dotGlow"
									x="-100%"
									y="-100%"
									width="300%"
									height="300%"
								>
									<feGaussianBlur stdDeviation="3" result="blur" />
									<feMerge>
										<feMergeNode in="blur" />
										<feMergeNode in="SourceGraphic" />
									</feMerge>
								</filter>
							</defs>

							<CartesianGrid
								strokeDasharray="2 6"
								vertical={false}
								stroke="var(--t-border-subtle)"
							/>

							<XAxis
								dataKey="date"
								axisLine={false}
								tickLine={false}
								tick={{
									fontSize: 9,
									fill: "var(--t-text-tertiary)",
									fontWeight: 500,
								}}
								tickMargin={10}
								tickFormatter={(val) =>
									format(new Date(val), isShortRange ? "dd MMM" : "MMM yy", {
										locale: pl,
									})
								}
								minTickGap={25}
							/>

							<YAxis
								yAxisId="left"
								orientation="left"
								axisLine={false}
								tickLine={false}
								tick={{
									fontSize: 10,
									fill: "var(--t-text-tertiary)",
									fontWeight: 500,
								}}
								tickFormatter={(val: number) =>
									formatCompactAxisTick(convertPLN(val))
								}
								width={isMobile ? 48 : 64}
								domain={pnlDomain}
							/>

							<YAxis
								yAxisId="right"
								orientation="right"
								axisLine={false}
								tickLine={false}
								tick={{
									fontSize: 10,
									fill: "var(--theme-primary)",
									fontWeight: 600,
								}}
								tickFormatter={(val: number) =>
									Math.abs(val) < 0.01
										? ""
										: formatCompactAxisTick(convertPLN(val))
								}
								width={isMobile ? 48 : 64}
								domain={cashDomain}
							/>

							<ReferenceLine
								y={0}
								yAxisId="left"
								stroke="var(--t-border)"
								strokeWidth={1}
							/>

							<Tooltip
								content={<AbsolutePnLTooltip />}
								cursor={{ fill: "var(--t-hover)" }}
								wrapperStyle={{ zIndex: 1000, outline: "none" }}
							/>

							<Legend
								content={renderLegend}
								wrapperStyle={{ zIndex: 10 }}
								verticalAlign="bottom"
							/>

							<Bar
								yAxisId="left"
								dataKey="exactChangePLN"
								name="Dzienny Wynik Rynkowy"
								radius={[6, 6, 6, 6]}
								maxBarSize={28}
							>
								{data.map((entry, index) => {
									const isPositive = entry.exactChangePLN >= 0;
									return (
										<Cell
											key={`cell-${index}`}
											fill={
												entry.isLive
													? isPositive
														? "rgba(16, 185, 129, 0.2)"
														: "rgba(244, 63, 94, 0.2)"
													: isPositive
														? "url(#positiveBarGradient)"
														: "url(#negativeBarGradient)"
											}
											stroke={
												entry.isLive
													? isPositive
														? "#10b981"
														: "#f43f5e"
													: "none"
											}
											strokeDasharray={entry.isLive ? "4 4" : "none"}
											strokeWidth={entry.isLive ? 2 : 0}
										/>
									);
								})}
							</Bar>

							<Area
								yAxisId="right"
								type="monotone"
								dataKey="netCashFlow"
								stroke="none"
								fill="url(#cashFlowAreaGradient)"
								legendType="none"
								tooltipType="none"
							/>
							<Line
								yAxisId="right"
								type="monotone"
								dataKey="netCashFlow"
								name="Wpłaty / Wypłaty"
								stroke="url(#cashFlowGradient)"
								strokeDasharray="5 5"
								strokeOpacity={0.7}
								strokeWidth={2.5}
								dot={(dotProps: CashFlowDotProps) => {
									const { cx, cy, payload, index } = dotProps;
									if (
										cx == null ||
										cy == null ||
										!payload ||
										payload.netCashFlow === 0
									) {
										return <g key={`cashflow-empty-${index}`} />;
									}
									return (
										<circle
											key={`cashflow-dot-${payload.date}-${index}`}
											cx={cx}
											cy={cy}
											r={4}
											fill="var(--theme-primary)"
											stroke="var(--t-bg-panel)"
											strokeWidth={1.5}
											filter="url(#dotGlow)"
										/>
									);
								}}
								activeDot={{
									r: 6,
									fill: "var(--theme-primary)",
									stroke: "var(--t-bg-panel)",
									strokeWidth: 2,
									filter: "url(#dotGlow)",
								}}
							/>
						</ComposedChart>
					</ResponsiveContainer>
				</div>
			</div>
		</ChartCardLayout>
	);
}

interface TooltipPayloadItem {
	dataKey: string;
	value: number;
	payload: AbsolutePnLDataPoint;
}

interface CustomTooltipProps {
	active?: boolean;
	payload?: TooltipPayloadItem[];
	label?: string;
}

function AbsolutePnLTooltip({ active, payload, label }: CustomTooltipProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	if (active && payload && payload.length && label) {
		const changeValue =
			payload.find((p) => p.dataKey === "exactChangePLN")?.value || 0;
		const netCashFlow =
			payload.find((p) => p.dataKey === "netCashFlow")?.value || 0;

		const rawPayload = payload[0].payload;
		const totalValue = rawPayload.totalPortfolioValue || 0;
		const isLive = Boolean(rawPayload.isLive);
		const isPositive = changeValue >= 0;
		const date = new Date(label);

		return (
			<div className="relative overflow-hidden bg-t-bg-panel/95 backdrop-blur-md border border-t-border rounded-xl p-4 shadow-xl max-w-70">
				<div
					className={`absolute top-0 left-0 right-0 h-0.5 ${isPositive ? "bg-linear-to-r from-emerald-400 to-emerald-600" : "bg-linear-to-r from-rose-400 to-rose-600"}`}
				/>
				<div className="flex items-center justify-between gap-4 mb-3 border-b border-t-border pb-2">
					<p className="text-[10px] font-bold text-t-text-tertiary uppercase tracking-widest">
						{format(date, "dd MMMM yyyy", { locale: pl })}
					</p>
					{isLive && (
						<span className="bg-theme-soft text-theme-primary border-theme-border border px-1.5 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider animate-pulse">
							Na żywo
						</span>
					)}
				</div>
				<div className="space-y-1 mb-3">
					<p className="text-[10px] text-t-text-secondary uppercase tracking-wider font-semibold">
						Czysty Wynik Rynkowy
					</p>
					<p
						className={`text-xl font-black tracking-tight tabular-nums ${isPositive ? "text-emerald-500" : "text-rose-500"}`}
					>
						{formatSignedCurrency(convertPLN(changeValue))}
						<span className="text-xs font-bold ml-1">{currencySymbol}</span>
					</p>
				</div>

				{netCashFlow !== 0 && (
					<div className="mb-3 pt-2 border-t border-t-border-subtle flex justify-between items-center bg-(--theme-soft) -mx-1 px-2 py-1.5 rounded-lg">
						<span className="text-[9px] text-(--theme-primary) uppercase tracking-widest font-bold">
							{netCashFlow > 0 ? "Wpłata" : "Wypłata"}
						</span>
						<span className="text-[11px] text-(--theme-primary) font-bold tabular-nums">
							{formatSignedCurrency(convertPLN(netCashFlow), 0)}
							<span className="text-[9px] font-semibold ml-0.5">
								{currencySymbol}
							</span>
						</span>
					</div>
				)}
				<div className="mt-2 pt-2 border-t border-t-border-subtle flex justify-between items-center gap-4">
					<span className="text-[9px] text-t-text-tertiary uppercase tracking-widest font-bold">
						Suma aktywów
					</span>
					<span className="text-[10px] text-t-text-primary font-bold tabular-nums">
						{formatCurrency(convertPLN(totalValue), 0)}
						<span className="text-[9px] font-semibold ml-0.5">
							{currencySymbol}
						</span>
					</span>
				</div>
			</div>
		);
	}
	return null;
}
