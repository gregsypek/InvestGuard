"use client";

import {
	Area,
	AreaChart,
	Brush,
	CartesianGrid,
	ComposedChart,
	Line,
	ReferenceLine,
	ResponsiveContainer,
	Scatter,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import { ChartCardLayout, SingleValuePill } from "../shared/ChartCardLayout";
// import { ChartCardLayout, SingleValuePill } from "../shared/ChartCardLayout";
import {
	ChevronLeft,
	ChevronRight,
	Eye,
	EyeOff,
	Wallet2,
	X,
} from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";

import { FilterBadge } from "../shared/FilterBadge";
import { PortfolioWithAssets } from "@/lib/types";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { pl } from "date-fns/locale";
import { useChartContext } from "../providers/ChartProvider";

export interface ChartDataPoint {
	date: string;
	value: number;
	invested: number;
	twrIndex?: number;
}

export interface TransactionData {
	id?: string;
	type: "BUY" | "SELL" | "DEPOSIT" | "WITHDRAWAL" | string;
	date?: string;
	executedAt?: string | Date | null;
	ticker?: string | null;
	assetName?: string | null;
	executedValue?: number | null;
	[key: string]: unknown;
}

export interface MergedDataPoint extends ChartDataPoint {
	buyEvent: number | null;
	sellEvent: number | null;
	multiEvent: number | null;
	txDetails: TransactionData[] | null;
	drawdown: number;
}

interface PortfolioChartProps {
	data: ChartDataPoint[];
	transactions?: TransactionData[];
	mode?: "VALUE" | "PERCENTAGE";
	activeRange?: string;
	onRangeChange?: (range: string) => void;
	setMode?: (mode: "VALUE" | "PERCENTAGE") => void;
	dataMode?: "REAL" | "SIMULATED";
	showBrush?: boolean;
	titleInside?: string;
	subtitleInside?: string;
	portfolios?: PortfolioWithAssets[];
	onPortfolioToggle?: (id: string) => void;
	activeIds?: string[];
	isRangeDisabled?: (range: string) => boolean;
}

const TIME_RANGES = ["1W", "1M", "3M", "YTD", "1Y", "3Y", "5Y", "MAX"];

const getUtcDayKey = (dateInput: string | Date): string => {
	if (typeof dateInput === "string" && /^\d{4}-\d{2}-\d{2}/.test(dateInput)) {
		return dateInput.slice(0, 10);
	}
	const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
	return d.toISOString().slice(0, 10);
};

const parseLocalDate = (dateStr: string): Date => {
	const [year, month, day] = dateStr.slice(0, 10).split("-").map(Number);
	return new Date(year, month - 1, day);
};

const getChartTxMeta = (type: string) => {
	if (type === "BUY" || type === "DEPOSIT") {
		return {
			label: "Kupno / Wpłata",
			colorClass: "text-emerald-500 font-bold",
		};
	}
	if (type === "INTEREST") {
		return {
			label: "Odsetki / Dywidenda",
			colorClass: "text-purple-500 font-bold",
		};
	}
	if (type === "UPDATE") {
		return { label: "Korekta", colorClass: "text-theme-primary font-bold" };
	}
	return { label: "Sprzedaż / Wypłata", colorClass: "text-rose-500 font-bold" };
};

const formatPercentageTick = (val: number) => {
	const rounded =
		Math.abs(val) < 10 && !Number.isInteger(val)
			? val.toFixed(1)
			: Math.round(val).toString();
	return `${val > 0 ? "+" : ""}${rounded}%`;
};

export function PortfolioChart({
	data,
	transactions = [],
	mode = "VALUE",
	activeRange = "1M",
	onRangeChange,
	setMode,
	dataMode,
	showBrush = true,
	titleInside,
	subtitleInside,
	portfolios,
	onPortfolioToggle,
	activeIds = [],
	isRangeDisabled,
}: PortfolioChartProps) {
	const [isMobile, setIsMobile] = useState(false);
	const [clickedData, setClickedData] = useState<MergedDataPoint | null>(null);
	const [txPage, setTxPage] = useState(0);
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const [brushIndex, setBrushIndex] = useState({
		start: 0,
		end: data && data.length > 0 ? data.length - 1 : 0,
	});

	// Persist drawdown visibility in localStorage
	const DRAWDOWN_STORAGE_KEY = "GregFolio:showDrawdown";
	const [showDrawdown, setShowDrawdown] = useState(true);
	const [drawdownReady, setDrawdownReady] = useState(false);

	useEffect(() => {
		try {
			const saved = window.localStorage.getItem(DRAWDOWN_STORAGE_KEY);
			if (saved === "false") setShowDrawdown(false);
		} catch {
			// Ignore storage access errors
		} finally {
			setDrawdownReady(true);
		}
	}, []);

	const toggleDrawdown = () => {
		setShowDrawdown((prev) => {
			const next = !prev;
			try {
				window.localStorage.setItem(DRAWDOWN_STORAGE_KEY, String(next));
			} catch {
				// Ignore storage access errors
			}
			return next;
		});
	};

	// Reset brush bounds synchronously when range or data changes
	const currentDataKey =
		data && data.length > 0
			? `${activeRange}-${data.length}-${data[0].date}`
			: `empty-${activeRange}`;

	const [prevDataKey, setPrevDataKey] = useState(currentDataKey);
	const lastIdx = Math.max(0, (data?.length ?? 0) - 1);
	const clampedStart = Math.min(Math.max(0, brushIndex.start), lastIdx);
	const clampedEnd = Math.min(Math.max(clampedStart, brushIndex.end), lastIdx);
	const safeBrush = { start: clampedStart, end: clampedEnd };

	if (currentDataKey !== prevDataKey) {
		setPrevDataKey(currentDataKey);
		setBrushIndex({
			start: 0,
			end: data && data.length > 0 ? data.length - 1 : 0,
		});
	}

	useEffect(() => {
		const checkMobile = () => setIsMobile(window.innerWidth < 640);
		checkMobile();
		window.addEventListener("resize", checkMobile);
		return () => window.removeEventListener("resize", checkMobile);
	}, []);

	const mergedData: MergedDataPoint[] = useMemo(() => {
		if (!data || data.length === 0) return [];

		const txsWithDay = transactions
			.filter((t) => t.type !== "UPDATE")
			.map((t) => {
				const txDateStr = t.executedAt || t.date;
				return {
					...t,
					dayKey: txDateStr ? getUtcDayKey(txDateStr) : "",
				};
			})
			.filter((t) => t.dayKey !== "");

		// Compute drawdown on TWR equity curve so cash flows do not mask real losses
		const getDrawdownSeriesValue = (p: ChartDataPoint) => {
			if (typeof p.twrIndex === "number" && p.twrIndex > 0) return p.twrIndex;
			if (mode === "PERCENTAGE") return 1 + p.value / 100;
			return p.invested > 0 ? p.value / p.invested : p.value;
		};

		let maxPeak = -Infinity;
		return data.map((point, index) => {
			const pointDayKey = getUtcDayKey(point.date);
			const prevDayKey = index > 0 ? getUtcDayKey(data[index - 1].date) : "";

			// On the first point, keep only same-day events so pre-window history does not pile up on index 0
			const periodTxs = txsWithDay.filter((t) =>
				index === 0
					? t.dayKey === pointDayKey
					: t.dayKey > prevDayKey && t.dayKey <= pointDayKey,
			);
			const isMulti = periodTxs.length > 1;
			const hasBuy =
				!isMulti &&
				periodTxs.some((t) => t.type === "BUY" || t.type === "DEPOSIT");
			const hasSell =
				!isMulti &&
				periodTxs.some((t) => t.type === "SELL" || t.type === "WITHDRAWAL");
			const hasMarker = isMulti || hasBuy || hasSell;

			const ddValue = getDrawdownSeriesValue(point);
			if (ddValue > maxPeak) maxPeak = ddValue;
			const drawdown = maxPeak > 0 ? ((ddValue - maxPeak) / maxPeak) * 100 : 0;

			return {
				...point,
				buyEvent: hasBuy ? point.value : null,
				sellEvent: hasSell ? point.value : null,
				multiEvent: isMulti ? point.value : null,
				txDetails: hasMarker ? periodTxs : null,
				drawdown,
			};
		});
	}, [data, transactions, mode]);

	if (!mergedData || mergedData.length === 0) {
		return (
			<div className="flex flex-col items-center justify-center h-full min-h-[300px] bg-t-bg-panel border border-t-border rounded-2xl shadow-sm text-center space-y-2 opacity-60">
				<p className="text-xs font-bold uppercase tracking-widest text-t-text-tertiary">
					Brak danych historycznych
				</p>
			</div>
		);
	}

	const lastPoint = mergedData[mergedData.length - 1];
	const maxDrawdown = mergedData.reduce(
		(min, p) => (p.drawdown < min ? p.drawdown : min),
		0,
	);
	const currentDrawdown = lastPoint.drawdown;
	const hasVisibleTxEvents = mergedData.some(
		(p) => p.txDetails && p.txDetails.length > 0,
	);
	const hasTrueTwr = typeof lastPoint.twrIndex === "number";

	let isPositive = true;
	let trendValue = "";
	if (mode === "PERCENTAGE") {
		isPositive = lastPoint.value >= 0;
		trendValue = `${isPositive ? "+" : ""}${lastPoint.value.toFixed(2)}%`;
	} else {
		const netProfit = lastPoint.value - lastPoint.invested;
		isPositive = netProfit >= 0;
		const pct =
			lastPoint.invested > 0 ? (netProfit / lastPoint.invested) * 100 : 0;
		trendValue = `${isPositive ? "+" : ""}${pct.toFixed(2)}%`;
	}

	const trendBadge = (
		<div className="flex flex-wrap justify-center md:justify-start items-center gap-2 md:gap-3">
			<div
				className={cn(
					"flex items-center gap-1.5 rounded-full border px-2.5 py-1",
					isPositive
						? "bg-emerald-500/10 border-emerald-500/20"
						: "bg-rose-500/10 border-rose-500/20",
				)}
			>
				<span
					className={cn(
						"text-[11px] font-bold tabular-nums",
						isPositive ? "text-emerald-500" : "text-rose-500",
					)}
				>
					<span className="text-t-text-tertiary mr-1 font-medium">
						{mode === "PERCENTAGE" && hasTrueTwr ? "TWR:" : "ROI:"}
					</span>
					{trendValue}
				</span>
			</div>

			{hasVisibleTxEvents && (
				<div className="flex flex-wrap items-center gap-3 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
					<div className="flex items-center gap-1.5">
						<span className="w-4 h-4 flex items-center justify-center rounded-full bg-emerald-500 border-t-bg-panel border-2 text-[9px] font-bold text-white">
							K
						</span>
						Kupno / Wpłata
					</div>
					<div className="flex items-center gap-1.5">
						<span className="w-4 h-4 flex items-center justify-center rounded-full bg-rose-500 border-t-bg-panel border-2 text-[9px] font-bold text-white">
							S
						</span>
						Sprzedaż / Wypłata
					</div>
					<div className="flex items-center gap-1.5">
						<span className="w-4 h-4 flex items-center justify-center rounded-full bg-purple-600 border-t-bg-panel border-2 text-[9px] font-bold text-white">
							W
						</span>
						Wiele <span className="hidden lg:inline">zdarzeń</span>
					</div>
				</div>
			)}
		</div>
	);

	const topControls = setMode ? (
		<div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-t-bg-base/70 border border-t-border">
			<FilterBadge
				id={currencySymbol}
				label={currencySymbol}
				showIcon={false}
				isSelected={mode === "VALUE"}
				onToggle={() => setMode("VALUE")}
				className="border-transparent"
			/>
			<FilterBadge
				id="%"
				label="%"
				showIcon={false}
				isSelected={mode === "PERCENTAGE"}
				onToggle={() => setMode("PERCENTAGE")}
				className="border-transparent"
			/>
		</div>
	) : null;

	// Unified chip bar matching PortfolioBenchmarkChart style with per-portfolio theme color
	const portfoliosOverlay = portfolios?.map((p) => {
		const isActive = activeIds.includes("ALL") || activeIds.includes(p.id);
		return (
			<button
				key={p.id}
				type="button"
				data-theme={p.colorTheme || "blue"}
				aria-pressed={isActive}
				onClick={() => onPortfolioToggle?.(p.id)}
				className={cn(
					"inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer",
					isActive
						? "bg-t-bg-base border-t-border text-t-text-primary shadow-xs"
						: "bg-transparent border-t-border-subtle text-t-text-tertiary opacity-50 hover:opacity-80",
				)}
			>
				<span
					className="w-2 h-2 rounded-full shrink-0"
					style={{
						backgroundColor: isActive
							? "var(--theme-primary)"
							: "var(--t-text-tertiary)",
					}}
				/>
				<span className={cn(!isActive && "line-through")}>{p.name}</span>
			</button>
		);
	});

	const EventLabel = (props: any) => {
		const { cx, cy, type, payload } = props;
		if (!cx || !cy) return null;
		const color =
			type === "BUY" ? "#10b981" : type === "SELL" ? "#f43f5e" : "#9333ea";
		const letter = type === "BUY" ? "K" : type === "SELL" ? "S" : "W";
		return (
			<g
				style={{ outline: "none" }}
				className="cursor-pointer hover:opacity-80 transition-opacity"
				onClick={(e) => {
					e.stopPropagation();
					if (payload && payload.txDetails && payload.txDetails.length > 0) {
						setClickedData(payload);
						setTxPage(0);
					}
				}}
			>
				<circle
					cx={cx}
					cy={cy}
					r={14}
					fill="rgba(255, 255, 255, 0)"
					pointerEvents="all"
				/>
				<circle
					cx={cx}
					cy={cy}
					r={10}
					fill={color}
					stroke="var(--t-bg-panel)"
					strokeWidth={2}
					pointerEvents="none"
				/>
				<text
					x={cx}
					y={cy}
					dy={3.5}
					textAnchor="middle"
					fill="#fff"
					fontSize={10}
					fontWeight="bold"
					pointerEvents="none"
				>
					{letter}
				</text>
			</g>
		);
	};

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

	const renderBrush = () =>
		showBrush && mergedData.length > 1 ? (
			<Brush
				key={currentDataKey}
				dataKey="date"
				height={24}
				startIndex={safeBrush.start}
				endIndex={safeBrush.end}
				stroke="var(--t-text-tertiary)"
				fill="transparent"
				onChange={(e) => {
					if (
						e &&
						typeof e.startIndex === "number" &&
						typeof e.endIndex === "number" &&
						e.startIndex >= 0 &&
						e.endIndex <= lastIdx &&
						(e.startIndex !== safeBrush.start || e.endIndex !== safeBrush.end)
					) {
						setBrushIndex({ start: e.startIndex, end: e.endIndex });
					}
				}}
				tickFormatter={(val) => {
					const date = parseLocalDate(val);
					const isShortRange = ["1W", "1M", "3M", "YTD"].includes(
						activeRange || "",
					);
					return format(date, isShortRange ? "d MMM" : "MMM yy", {
						locale: pl,
					});
				}}
				traveller={(props: any) => {
					const { x, y, width, height } = props;
					return (
						<g transform={`translate(${x}, ${y})`} className="cursor-ew-resize">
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
		) : null;

	return (
		<ChartCardLayout
			title={titleInside}
			subtitle={subtitleInside}
			icon={Wallet2}
			controls={topControls}
			headerExtra={trendBadge}
			topOverlay={portfoliosOverlay}
			footer={footerRanges}
		>
			<div className="w-full flex-1 min-h-0 border-b border-t-border-subtle pb-2 relative">
				<ResponsiveContainer width="100%" height="100%">
					<ComposedChart
						data={mergedData}
						syncId="portfolioSync"
						margin={{ top: 40, right: isMobile ? 15 : 20, left: 16, bottom: 0 }}
					>
						<defs>
							<filter
								id="glowPrimary"
								x="-20%"
								y="-20%"
								width="140%"
								height="140%"
							>
								<feGaussianBlur stdDeviation="4" result="blur" />
								<feMerge>
									<feMergeNode in="blur" />
									<feMergeNode in="SourceGraphic" />
								</feMerge>
							</filter>
						</defs>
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
							width={isMobile ? 42 : 52}
							domain={["auto", "auto"]}
							tickFormatter={(val) =>
								mode === "PERCENTAGE"
									? formatPercentageTick(val)
									: new Intl.NumberFormat("pl-PL", {
											notation: "compact",
											compactDisplay: "short",
										}).format(convertPLN(val))
							}
						/>
						{mode === "PERCENTAGE" && (
							<ReferenceLine y={0} stroke="var(--t-border)" strokeWidth={1} />
						)}
						<Tooltip
							content={<CustomTooltip mode={mode} />}
							offset={15}
							cursor={{ stroke: "var(--t-border-subtle)", strokeWidth: 2 }}
							wrapperStyle={{
								zIndex: 1000,
								outline: "none",
								pointerEvents: "none",
							}}
						/>
						<Area
							type="monotone"
							dataKey="value"
							stroke="var(--theme-primary)"
							strokeWidth={2.5}
							fillOpacity={1}
							fill="transparent"
							filter="url(#glowPrimary)"
							pointerEvents="none"
							isAnimationActive={false}
							activeDot={{
								r: 6,
								fill: "var(--theme-primary)",
								stroke: "var(--t-bg-panel)",
								strokeWidth: 2,
								pointerEvents: "none",
							}}
							label={(props: any) => (
								<SingleValuePill
									{...props}
									customProps={{
										brushEndIndex: safeBrush.end,
										mode,
										currencySymbol,
										convertPLN,
									}}
								/>
							)}
						/>
						{mode === "VALUE" && (
							<Line
								type="stepAfter"
								dataKey="invested"
								stroke="var(--t-text-tertiary)"
								strokeWidth={2}
								strokeDasharray="5 5"
								dot={false}
								activeDot={false}
								opacity={0.6}
								pointerEvents="none"
								isAnimationActive={false}
							/>
						)}
						{transactions.length > 0 && (
							<Scatter
								dataKey="buyEvent"
								shape={(props: any) => <EventLabel {...props} type="BUY" />}
							/>
						)}
						{transactions.length > 0 && (
							<Scatter
								dataKey="sellEvent"
								shape={(props: any) => <EventLabel {...props} type="SELL" />}
							/>
						)}
						{transactions.length > 0 && (
							<Scatter
								dataKey="multiEvent"
								shape={(props: any) => <EventLabel {...props} type="MULTI" />}
							/>
						)}
					</ComposedChart>
				</ResponsiveContainer>

				{/* Modal for transaction event details */}
				{clickedData && (
					<div
						className="absolute inset-0 z-[2000] flex items-center justify-center pointer-events-auto bg-t-bg-base/75 backdrop-blur-xs rounded-xl"
						onClick={() => setClickedData(null)}
					>
						<div
							className="bg-t-bg-panel border border-t-border shadow-2xl rounded-2xl p-5 w-full max-w-[320px] animate-in zoom-in-95 fade-in duration-200"
							onClick={(e) => e.stopPropagation()}
						>
							<div className="flex justify-between items-center mb-4 border-b border-t-border pb-3">
								<div className="flex items-center gap-2">
									{clickedData.txDetails && clickedData.txDetails.length > 1 ? (
										<>
											<button
												type="button"
												onClick={() => setTxPage(Math.max(0, txPage - 1))}
												disabled={txPage === 0}
												className="hover:text-t-text-primary disabled:opacity-30 p-1.5 bg-t-bg-base rounded-md border border-t-border-subtle transition-colors cursor-pointer disabled:cursor-not-allowed"
											>
												<ChevronLeft className="w-4 h-4" />
											</button>
											<span className="text-xs font-bold w-12 text-center tabular-nums">
												{txPage + 1} / {clickedData.txDetails.length}
											</span>
											<button
												type="button"
												onClick={() =>
													setTxPage(
														Math.min(
															(clickedData.txDetails?.length || 1) - 1,
															txPage + 1,
														),
													)
												}
												disabled={
													txPage === (clickedData.txDetails?.length || 1) - 1
												}
												className="hover:text-t-text-primary disabled:opacity-30 p-1.5 bg-t-bg-base rounded-md border border-t-border-subtle transition-colors cursor-pointer disabled:cursor-not-allowed"
											>
												<ChevronRight className="w-4 h-4" />
											</button>
										</>
									) : (
										<span className="text-[11px] font-bold text-t-text-secondary uppercase tracking-wider">
											Szczegóły zdarzenia
										</span>
									)}
								</div>
								<button
									type="button"
									onClick={() => setClickedData(null)}
									aria-label="Zamknij szczegóły"
									className="text-rose-500 hover:bg-rose-500/10 hover:text-rose-600 font-bold w-7 h-7 flex items-center justify-center rounded-full transition-colors cursor-pointer"
								>
									<X className="w-4 h-4" />
								</button>
							</div>
							{(() => {
								const activeTx = clickedData.txDetails?.[txPage];
								if (!activeTx) return null;
								const txMeta = getChartTxMeta(activeTx.type);

								return (
									<div className="space-y-3">
										<div className="flex justify-between items-center text-sm border-b border-t-border-subtle pb-2">
											<span className="text-t-text-tertiary text-xs">Data</span>
											<span className="font-bold">
												{format(parseLocalDate(clickedData.date), "dd.MM.yyyy")}
											</span>
										</div>
										<div className="flex justify-between items-center text-sm border-b border-t-border-subtle pb-2">
											<span className="text-t-text-tertiary text-xs">Typ</span>
											<span className={txMeta.colorClass}>{txMeta.label}</span>
										</div>
										<div className="flex justify-between items-center text-sm border-b border-t-border-subtle pb-2">
											<span className="text-t-text-tertiary text-xs">
												Walor
											</span>
											<span
												className="font-medium truncate max-w-[150px] text-right"
												title={activeTx.assetName || activeTx.ticker || ""}
											>
												{activeTx.assetName || activeTx.ticker || "-"}
											</span>
										</div>
										<div className="flex justify-between items-center text-sm">
											<span className="text-t-text-tertiary text-xs">
												Kwota
											</span>
											<span className="font-mono font-bold text-base tabular-nums">
												{formatCurrency(
													convertPLN(Math.abs(activeTx.executedValue || 0)),
												)}{" "}
												{currencySymbol}
											</span>
										</div>
									</div>
								);
							})()}
						</div>
					</div>
				)}
			</div>

			{!drawdownReady ? (
				<div className="w-full shrink-0 px-3 py-2.5 flex items-center justify-between">
					<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary opacity-50">
						Drawdown portfela (%)
					</span>
				</div>
			) : !showDrawdown ? (
				<div className="w-full shrink-0 pt-2 flex flex-col gap-1.5">
					<div className="flex items-center justify-between gap-2 px-3">
						<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
							Obsunięcie (Drawdown) ukryte
						</span>
						<button
							type="button"
							onClick={toggleDrawdown}
							aria-expanded={false}
							className="inline-flex items-center gap-1.5 rounded-lg border border-t-border bg-t-bg-base/60 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-t-text-secondary hover:bg-t-hover hover:text-t-text-primary transition-colors cursor-pointer"
						>
							<Eye className="w-3.5 h-3.5" />
							Pokaż
						</button>
					</div>

					{showBrush && mergedData.length > 1 && (
						<div className="w-full h-[36px] px-1">
							<ResponsiveContainer width="100%" height="100%">
								<AreaChart
									data={mergedData}
									syncId="portfolioSync"
									margin={{
										top: 4,
										right: isMobile ? 15 : 20,
										left: 16,
										bottom: 4,
									}}
								>
									<XAxis dataKey="date" hide />
									{renderBrush()}
								</AreaChart>
							</ResponsiveContainer>
						</div>
					)}
				</div>
			) : (
				<div className="relative flex flex-col w-full h-[185px] sm:h-[205px] shrink-0 pt-2">
					<div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-1">
						<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
							Drawdown portfela (%)
						</span>
						<div className="flex items-center gap-3 text-[10px] font-mono font-bold tabular-nums">
							<span className="text-t-text-tertiary">
								Obecny:{" "}
								<span
									className={
										currentDrawdown < -0.01
											? "text-rose-500"
											: "text-emerald-500"
									}
								>
									{currentDrawdown.toFixed(2)}%
								</span>
							</span>
							<span className="text-t-text-tertiary">
								Max DD:{" "}
								<span className="text-rose-500">{maxDrawdown.toFixed(2)}%</span>
							</span>
							<button
								type="button"
								onClick={toggleDrawdown}
								aria-expanded={true}
								title="Ukryj wykres obsunięcia kapitału"
								className="inline-flex items-center gap-1 rounded-lg border border-t-border bg-t-bg-base/60 px-2 py-0.5 font-sans text-[10px] font-bold uppercase tracking-wider text-t-text-tertiary hover:bg-t-hover hover:text-t-text-primary transition-colors cursor-pointer"
							>
								<EyeOff className="w-3 h-3" />
								<span className="hidden sm:inline">Ukryj</span>
							</button>
						</div>
					</div>

					<div className="w-full flex-1 min-h-0">
						<ResponsiveContainer width="100%" height="100%">
							<AreaChart
								data={mergedData}
								syncId="portfolioSync"
								margin={{
									top: 10,
									right: isMobile ? 15 : 20,
									left: 16,
									bottom: 6,
								}}
							>
								<defs>
									<linearGradient id="drawdownFill" x1="0" y1="0" x2="0" y2="1">
										<stop offset="0%" stopColor="#ef4444" stopOpacity={0.04} />
										<stop
											offset="100%"
											stopColor="#ef4444"
											stopOpacity={0.28}
										/>
									</linearGradient>
								</defs>
								<CartesianGrid
									strokeDasharray="3 3"
									vertical={false}
									stroke="var(--t-border)"
									opacity={0.7}
								/>
								<XAxis
									dataKey="date"
									axisLine={false}
									tickLine={false}
									tick={{
										fontSize: 10,
										fill: "var(--t-text-tertiary)",
										fontWeight: 500,
									}}
									tickMargin={8}
									tickFormatter={(val) => {
										const date = parseLocalDate(val);
										const isShortRange = ["1W", "1M", "3M", "YTD"].includes(
											activeRange || "",
										);
										return format(date, isShortRange ? "d MMM" : "MMM yy", {
											locale: pl,
										});
									}}
									minTickGap={20}
									padding={{ left: 10, right: 10 }}
								/>
								<YAxis
									orientation="right"
									axisLine={false}
									tickLine={false}
									tick={{
										fontSize: 10,
										fill: "var(--t-text-tertiary)",
										fontWeight: 600,
									}}
									width={isMobile ? 42 : 52}
									allowDecimals={false}
									domain={[
										(dataMin: number) =>
											Math.floor(Math.min(dataMin, -1) / 2) * 2,
										0,
									]}
									tickFormatter={(val) => `${val.toFixed(0)}%`}
								/>
								<Tooltip
									content={<CustomTooltip mode="DRAWDOWN" />}
									cursor={{ stroke: "var(--t-border-subtle)", strokeWidth: 2 }}
									wrapperStyle={{ zIndex: 1000, outline: "none" }}
								/>
								<Area
									type="linear"
									dataKey="drawdown"
									stroke="#ef4444"
									strokeWidth={2}
									fill="url(#drawdownFill)"
									isAnimationActive={false}
									dot={(dotProps: any) => {
										const { cx, cy, payload, index } = dotProps;
										if (!cx || !cy || !payload || payload.drawdown < -0.001) {
											return <g key={`dd-empty-${index}`} />;
										}
										return (
											<circle
												key={`dd-ath-${index}`}
												cx={cx}
												cy={cy}
												r={2}
												fill="#10b981"
											/>
										);
									}}
									activeDot={{
										r: 4,
										fill: "#ef4444",
										stroke: "var(--t-bg-panel)",
										strokeWidth: 2,
									}}
								/>
								<ReferenceLine
									y={0}
									stroke="#ef4444"
									strokeDasharray="4 4"
									strokeOpacity={0.65}
									label={{
										value: "Szczyt (ATH): 0%",
										position: "insideTopRight",
										offset: 8,
										fill: "#ef4444",
										fontSize: 9,
										fontWeight: 700,
									}}
								/>
								{renderBrush()}
							</AreaChart>
						</ResponsiveContainer>
					</div>
				</div>
			)}
		</ChartCardLayout>
	);
}

interface TooltipPayloadItem {
	dataKey: string;
	value: number;
	payload: MergedDataPoint;
}

interface CustomTooltipProps {
	active?: boolean;
	payload?: TooltipPayloadItem[];
	label?: string;
	mode: "VALUE" | "PERCENTAGE" | "DRAWDOWN";
}

function CustomTooltip({ active, payload, label, mode }: CustomTooltipProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	if (!active || !payload || !payload.length || !label) return null;

	const dataObj = payload[0].payload;
	if (mode === "DRAWDOWN") {
		return (
			<div className="bg-t-bg-panel/95 backdrop-blur-md border border-t-border rounded-xl p-3 shadow-xl">
				<p className="text-[9px] font-bold text-t-text-tertiary uppercase tracking-widest mb-1.5">
					{format(parseLocalDate(label), "dd MMM yyyy", { locale: pl })}
				</p>
				<div className="flex items-center gap-2">
					<span className="text-xs text-t-text-secondary">
						Obsunięcie od szczytu:
					</span>
					<span className="text-sm font-bold text-rose-500 tabular-nums">
						{dataObj.drawdown.toFixed(2)}%
					</span>
				</div>
			</div>
		);
	}

	const value = payload.find((p) => p.dataKey === "value")?.value || 0;
	const invested = payload.find((p) => p.dataKey === "invested")?.value || 0;
	const formatVal = (val: number) =>
		mode === "PERCENTAGE"
			? `${val > 0 ? "+" : ""}${val.toFixed(2)}%`
			: `${formatCurrency(convertPLN(val))} ${currencySymbol}`;
	const isProfit = mode === "PERCENTAGE" ? value >= 0 : value >= invested;
	const difference = value - invested;
	const txs = dataObj.txDetails || [];
	const totalTxs = txs.length;

	return (
		<div className="bg-t-bg-panel/95 backdrop-blur-md border border-t-border rounded-xl p-4 shadow-xl min-w-[260px] relative overflow-hidden">
			<div
				className={cn(
					"absolute top-0 left-0 right-0 h-0.5 bg-linear-to-r",
					isProfit
						? "from-emerald-400 to-emerald-600"
						: "from-rose-400 to-rose-600",
				)}
			/>
			<p className="text-[10px] font-bold text-t-text-tertiary uppercase tracking-widest mb-3 border-b border-t-border pb-1.5">
				{format(parseLocalDate(label), "dd MMMM yyyy", { locale: pl })}
			</p>
			<div className="space-y-2.5">
				<div className="flex justify-between items-center text-xs gap-4">
					<div className="flex items-center gap-2">
						<span
							className="w-2 h-2 rounded-full animate-pulse shrink-0"
							style={{ backgroundColor: "var(--theme-primary)" }}
						/>
						<span className="text-t-text-secondary">
							{mode === "PERCENTAGE" ? "Zwrot:" : "Wycena:"}
						</span>
					</div>
					<span
						className={cn(
							"font-bold tabular-nums",
							mode === "PERCENTAGE"
								? isProfit
									? "text-emerald-500"
									: "text-rose-500"
								: "text-t-text-primary",
						)}
					>
						{formatVal(value)}
					</span>
				</div>
				{mode === "VALUE" && (
					<>
						<div className="flex justify-between items-center text-xs gap-4">
							<div className="flex items-center gap-2">
								<span className="w-2 h-2 rounded-full bg-t-text-tertiary shrink-0" />
								<span className="text-t-text-secondary">Zainwestowano:</span>
							</div>
							<span className="font-bold text-t-text-primary tabular-nums">
								{formatVal(invested)}
							</span>
						</div>
						<div className="pt-2 mt-2 border-t border-t-border-subtle flex justify-between items-center">
							<span className="text-[11px] font-bold text-t-text-tertiary uppercase">
								Zysk / Strata:
							</span>
							<span
								className={cn(
									"text-sm font-black tabular-nums",
									isProfit ? "text-emerald-500" : "text-rose-500",
								)}
							>
								{isProfit ? "+" : ""}
								{formatVal(difference)}
							</span>
						</div>
					</>
				)}
			</div>
			{totalTxs === 1 &&
				(() => {
					const singleTx = txs[0];
					const txMeta = getChartTxMeta(singleTx.type);

					return (
						<div className="mt-3 pt-3 border-t border-t-border-subtle flex flex-col gap-1.5">
							<span className="text-[9px] font-black text-t-text-tertiary uppercase tracking-widest mb-1">
								Zdarzenie (Szczegóły)
							</span>
							<div className="flex justify-between items-center text-xs">
								<span className="text-t-text-tertiary">Typ</span>
								<span className={txMeta.colorClass}>{txMeta.label}</span>
							</div>
							<div className="flex justify-between items-center text-xs">
								<span className="text-t-text-tertiary">Walor</span>
								<span
									className="font-medium truncate max-w-[120px]"
									title={singleTx.assetName || singleTx.ticker || ""}
								>
									{singleTx.assetName || singleTx.ticker || "-"}
								</span>
							</div>
							<div className="flex justify-between items-center text-xs">
								<span className="text-t-text-tertiary">Kwota</span>
								<span className="font-mono font-bold text-t-text-primary tabular-nums">
									{formatCurrency(
										convertPLN(Math.abs(singleTx.executedValue || 0)),
									)}{" "}
									{currencySymbol}
								</span>
							</div>
						</div>
					);
				})()}
			{totalTxs > 1 && (
				<>
					<div className="mt-3 pt-3 border-t border-t-border-subtle flex items-center justify-between mb-2">
						<span className="text-xs font-bold text-t-text-secondary">
							Wiele zdarzeń
						</span>
						<span className="text-[10px] font-bold bg-t-bg-base border border-t-border px-1.5 py-0.5 rounded tabular-nums">
							{totalTxs} ×
						</span>
					</div>
					<div className="text-center text-[9px] text-t-text-tertiary uppercase tracking-widest bg-t-bg-base/50 py-1.5 rounded font-bold">
						Kliknij w kółko W na wykresie, aby rozwinąć
					</div>
				</>
			)}
		</div>
	);
}
