"use client";

import {
	Area,
	AreaChart,
	CartesianGrid,
	ReferenceLine,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import { Info, TrendingUp, Wallet2 } from "lucide-react";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useEffect, useMemo, useRef, useState } from "react";

import { AlphaPoint } from "../InteractiveChartSection";
import { ChartCardLayout } from "../shared/ChartCardLayout";
import { FilterBadge } from "../shared/FilterBadge";
import { cn } from "@/lib/utils";
import { useChartContext } from "../providers/ChartProvider";

interface AlphaChartProps {
	data: AlphaPoint[];
	isCashOnly?: boolean;
	isEstimatedReturn?: boolean;
	defaultYAxisScale?: "FULL" | "CROPPED";
	// Disable header balance/TWR pill when a parent KPI strip already shows the same values
	showSummaryBadge?: boolean;
	expandedHeaderExtra?: React.ReactNode;
}

interface AlphaChartPoint extends AlphaPoint {
	wkładConverted: number;
	wycenaConverted: number;
}

function isNonNegative(value: number, threshold = 0.005): boolean {
	return (Math.abs(value) < threshold ? 0 : value) >= 0;
}

function formatSignedCurrency(amount: number, decimals = 0): string {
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

export function AlphaChart({
	data,
	isCashOnly = false,
	isEstimatedReturn = false,
	defaultYAxisScale = "FULL",
	showSummaryBadge = true,
	expandedHeaderExtra,
}: AlphaChartProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);
	const [mode, setMode] = useState<"VALUE" | "RETURN">("VALUE");
	const [yAxisScale, setYAxisScale] = useState<"FULL" | "CROPPED">(
		defaultYAxisScale,
	);
	const [isHelpOpen, setIsHelpOpen] = useState(false);
	const helpRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!isHelpOpen) return;

		const handleClickOutside = (event: MouseEvent) => {
			if (helpRef.current && !helpRef.current.contains(event.target as Node)) {
				setIsHelpOpen(false);
			}
		};
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") setIsHelpOpen(false);
		};

		document.addEventListener("mousedown", handleClickOutside);
		document.addEventListener("keydown", handleKeyDown);
		return () => {
			document.removeEventListener("mousedown", handleClickOutside);
			document.removeEventListener("keydown", handleKeyDown);
		};
	}, [isHelpOpen]);

	const effectiveMode = isCashOnly ? "VALUE" : mode;
	const returnShortLabel = isEstimatedReturn ? "Szac. stopa" : "TWR";

	const chartData = useMemo<AlphaChartPoint[]>(
		() =>
			(data ?? []).map((d) => ({
				...d,
				wkładConverted: convertPLN(d.wkład),
				wycenaConverted: convertPLN(d.wycena),
			})),
		[data, convertPLN],
	);

	// Compute dynamic Y-axis domain for full vs cropped scale modes
	const yDomain = useMemo<[number, number]>(() => {
		const values =
			isCashOnly || effectiveMode === "VALUE"
				? chartData.flatMap((d) =>
						isCashOnly
							? [d.wycenaConverted]
							: [d.wkładConverted, d.wycenaConverted],
					)
				: chartData.map((d) => d.stopaZwrotu);

		const finite = values.filter((v) => Number.isFinite(v));
		if (finite.length === 0) return [0, 100];

		const minVal = Math.min(...finite);
		const maxVal = Math.max(...finite);
		const span = maxVal - minVal;

		if (yAxisScale === "FULL") {
			if (effectiveMode === "RETURN") {
				const low = Math.min(0, minVal);
				const high = Math.max(0, maxVal);
				const pad = high - low > 0 ? (high - low) * 0.1 : 1;
				return [
					Number((low - pad).toFixed(2)),
					Number((high + pad).toFixed(2)),
				];
			}
			const top = maxVal > 0 ? Math.ceil(maxVal * 1.08) : minVal < 0 ? 0 : 100;
			return [Math.min(0, Math.floor(minVal)), top];
		}

		// Cropped scale zooms into the actual min-max range with breathing room
		const pad =
			span > 0
				? span * 0.14
				: Math.max(
						Math.abs(maxVal) * 0.05,
						effectiveMode === "RETURN" ? 0.5 : 100,
					);
		const rawMin = minVal - pad;
		const rawMax = maxVal + pad;

		if (effectiveMode === "RETURN") {
			return [Number(rawMin.toFixed(2)), Number(rawMax.toFixed(2))];
		}
		return [
			minVal >= 0 ? Math.max(0, Math.floor(rawMin)) : Math.floor(rawMin),
			Math.ceil(rawMax),
		];
	}, [chartData, isCashOnly, effectiveMode, yAxisScale]);

	if (chartData.length === 0) {
		return (
			<ChartCardLayout
				title={isCashOnly ? "Saldo Gotówki" : "Wzrost Kapitału"}
				subtitle={
					isCashOnly
						? `Historia salda gotówkowego w ${currencySymbol}`
						: `Skumulowany wkład vs wycena w ${currencySymbol}`
				}
				icon={isCashOnly ? Wallet2 : TrendingUp}
				watermarkVariant="none"
				expandedHeaderExtra={expandedHeaderExtra}
			>
				<div className="flex flex-1 h-full min-h-[220px] items-center justify-center text-xs text-t-text-tertiary italic text-center px-4">
					Brak danych do wyświetlenia
				</div>
			</ChartCardLayout>
		);
	}

	const isSinglePoint = chartData.length === 1;
	const latestPoint = chartData[chartData.length - 1];
	const latestBalance = latestPoint.wycenaConverted;
	const latestTwr = latestPoint.stopaZwrotu;
	const latestProfit = latestPoint.wycenaConverted - latestPoint.wkładConverted;
	const isTwrPositive = isNonNegative(latestTwr, 0.005);
	const isProfitPositive = isNonNegative(latestProfit, 0.5);
	const returnColor = isTwrPositive ? "#10b981" : "#f43f5e";

	const formatYAxisTick = (v: number): string => {
		if (effectiveMode === "RETURN") {
			const normalized = Math.abs(v) < 0.05 ? 0 : v;
			const sign = normalized > 0 ? "+" : normalized < 0 ? "\u2212" : "";
			return `${sign}${Math.abs(normalized).toFixed(1).replace(".", ",")}%`;
		}
		if (Math.abs(v) < 0.5) return "0";
		const sign = v < 0 ? "\u2212" : "";
		const abs = Math.abs(v);
		if (abs >= 1_000) {
			const span = yDomain[1] - yDomain[0];
			if (span > 0 && span < 2_000) {
				return `${sign}${Math.round(abs)}`;
			}
			const decimals = span > 0 && span < 15_000 ? 1 : 0;
			return `${sign}${(abs / 1_000).toFixed(decimals).replace(/\.0$/, "").replace(".", ",")}k`;
		}
		return `${sign}${Math.round(abs)}`;
	};

	const topControls = (
		<div className="flex flex-wrap items-center gap-1.5">
			{!isCashOnly && (
				<>
					<FilterBadge
						id="VALUE"
						label={`Wartość (${currencySymbol})`}
						isSelected={effectiveMode === "VALUE"}
						onToggle={() => setMode("VALUE")}
					/>
					<FilterBadge
						id="RETURN"
						label={isEstimatedReturn ? "Szac. stopa (%)" : "Stopa (TWR %)"}
						isSelected={effectiveMode === "RETURN"}
						onToggle={() => setMode("RETURN")}
					/>
					<span
						aria-hidden="true"
						className="mx-0.5 hidden sm:inline-block h-4 w-px bg-t-border-subtle"
					/>
				</>
			)}
			<FilterBadge
				id="SCALE_FULL"
				label="Oś: Pełna"
				isSelected={yAxisScale === "FULL"}
				onToggle={() => setYAxisScale("FULL")}
			/>
			<FilterBadge
				id="SCALE_CROPPED"
				label="Oś: Przycięta"
				isSelected={yAxisScale === "CROPPED"}
				onToggle={() => setYAxisScale("CROPPED")}
			/>
		</div>
	);

	const headerBadge = (
		<div
			className={cn(
				"relative flex flex-wrap items-center gap-2",
				showSummaryBadge ? "justify-between" : "justify-end",
			)}
		>
			{showSummaryBadge &&
				(isCashOnly ? (
					<div className="inline-flex items-center gap-1.5 rounded-full border border-t-border bg-t-bg-base/60 px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-t-text-primary">
						<span className="text-t-text-tertiary font-medium">
							Saldo gotówki:
						</span>
						<span>
							{formatCurrency(latestBalance, 0)} {currencySymbol}
						</span>
					</div>
				) : (
					<div
						className={cn(
							"inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tabular-nums",
							isTwrPositive
								? "bg-emerald-500/10 border-emerald-500/20"
								: "bg-rose-500/10 border-rose-500/20",
						)}
					>
						<span className="text-t-text-tertiary font-medium">
							{returnShortLabel}:
						</span>
						<span
							className={isTwrPositive ? "text-emerald-500" : "text-rose-500"}
						>
							{formatSignedPercent(latestTwr)}
						</span>
						<span
							className={cn(
								"text-[10px] opacity-85",
								isProfitPositive ? "text-emerald-500" : "text-rose-500",
							)}
						>
							({formatSignedCurrency(latestProfit, 0)} {currencySymbol})
						</span>
					</div>
				))}

			<div ref={helpRef} className="relative">
				<button
					type="button"
					onClick={() => setIsHelpOpen((prev) => !prev)}
					aria-expanded={isHelpOpen}
					className="inline-flex items-center gap-1 rounded-full border border-t-border bg-t-bg-base/60 px-2 py-0.5 text-[10px] font-bold text-t-text-tertiary hover:text-t-text-primary hover:border-t-border-subtle transition-colors cursor-pointer"
					aria-label="Jak czytać ten wykres?"
				>
					<Info className="w-3 h-3" />
					<span>Jak czytać?</span>
				</button>

				{isHelpOpen && (
					<div className="absolute right-0 top-full mt-2 w-72 sm:w-80 max-w-[calc(100vw-3rem)] p-3.5 bg-t-bg-panel/95 backdrop-blur-md border border-t-border rounded-xl shadow-2xl z-50 text-left space-y-2">
						<p className="text-[11px] font-bold text-t-text-primary border-b border-t-border pb-1.5">
							{isCashOnly
								? "Jak czytać saldo gotówki?"
								: "Jak czytać wykres wzrostu?"}
						</p>
						{isCashOnly ? (
							<p className="text-[10px] text-t-text-secondary leading-relaxed">
								Ten portfel zawiera wyłącznie gotówkę, dlatego wskaźnik TWR jest
								ukryty. Wykres schodkowy prezentuje skumulowane saldo na koniec
								każdego miesiąca (wpłaty minus wypłaty).
							</p>
						) : (
							<ul className="space-y-1.5 text-[10px] text-t-text-secondary leading-relaxed">
								<li>
									<strong className="text-t-text-primary">
										Wkład netto vs Wycena:
									</strong>{" "}
									Przerywana linia pokazuje kapitał własny (wpłaty minus
									wypłaty), a ciągła bieżącą wartość rynkową aktywów.
								</li>
								<li>
									<strong className="text-emerald-500">
										{isEstimatedReturn
											? "Szacowana stopa (%):"
											: "Stopa zwrotu (TWR %):"}
									</strong>{" "}
									{isEstimatedReturn
										? "Po odfiltrowaniu kategorii wykres estymuje miesięczną stopę ważoną przepływami (zbliżoną do MWR/IRR)."
										: "Mierzy czystą skuteczność portfela niezależnie od wielkości i momentu Twoich dopłat."}
								</li>
								<li>
									<strong className="text-t-text-primary">
										Oś Pełna vs Przycięta:
									</strong>{" "}
									Pełna startuje od 0 i pokazuje prawdziwą skalę kapitału.
									Przycięta powiększa zakres zmian między minimum a maksimum.
								</li>
							</ul>
						)}
					</div>
				)}
			</div>
		</div>
	);

	const footerLegend = (
		<div className="flex flex-wrap items-center justify-between gap-2 w-full">
			<div className="flex flex-wrap items-center gap-4 text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
				{isCashOnly ? (
					<div className="flex items-center gap-1.5">
						<span className="w-2.5 h-2.5 rounded-full bg-[var(--theme-primary)] inline-block" />
						<span>Saldo gotówki</span>
					</div>
				) : effectiveMode === "VALUE" ? (
					<>
						<div className="flex items-center gap-1.5">
							<span className="w-3 h-0.5 border-t-2 border-dashed border-t-text-tertiary inline-block" />
							<span>Wkład netto</span>
						</div>
						<div className="flex items-center gap-1.5">
							<span className="w-2.5 h-2.5 rounded-full bg-[var(--theme-primary)] inline-block" />
							<span>Wycena rynkowa</span>
						</div>
					</>
				) : (
					<div className="flex items-center gap-1.5">
						<span
							className={cn(
								"w-2.5 h-2.5 rounded-full inline-block",
								isTwrPositive ? "bg-emerald-500" : "bg-rose-500",
							)}
						/>
						<span>
							{isEstimatedReturn
								? "Szacowana stopa zwrotu (%)"
								: "Skumulowana stopa TWR (%)"}
						</span>
					</div>
				)}
			</div>
			{isSinglePoint && (
				<span className="text-[10px] text-t-text-tertiary italic">
					1 okres danych — linia trendu pojawi się po kolejnym miesiącu
				</span>
			)}
		</div>
	);

	return (
		<ChartCardLayout
			title={isCashOnly ? "Saldo Gotówki" : "Wzrost Kapitału"}
			subtitle={
				isCashOnly
					? `Historia salda gotówkowego w ${currencySymbol}`
					: effectiveMode === "VALUE"
						? `Skumulowany wkład vs wycena w ${currencySymbol}`
						: isEstimatedReturn
							? "Estymowana stopa zwrotu dla wybranych kategorii (%)"
							: "Skumulowana stopa zwrotu ważona czasem (TWR %)"
			}
			icon={isCashOnly ? Wallet2 : TrendingUp}
			controls={topControls}
			headerExtra={headerBadge}
			expandedHeaderExtra={expandedHeaderExtra}
			footer={footerLegend}
		>
			<div className="w-full flex-1 min-h-[220px] relative h-full">
				<ResponsiveContainer
					width="100%"
					height="100%"
					minWidth={1}
					minHeight={1}
				>
					<AreaChart
						data={chartData}
						margin={{ top: 14, right: 14, left: 0, bottom: 0 }}
					>
						<defs>
							<linearGradient id="colorWycena" x1="0" y1="0" x2="0" y2="1">
								<stop
									offset="5%"
									stopColor="var(--theme-primary)"
									stopOpacity={0.25}
								/>
								<stop
									offset="95%"
									stopColor="var(--theme-primary)"
									stopOpacity={0}
								/>
							</linearGradient>
							<linearGradient id="colorStopa" x1="0" y1="0" x2="0" y2="1">
								<stop offset="5%" stopColor={returnColor} stopOpacity={0.25} />
								<stop offset="95%" stopColor={returnColor} stopOpacity={0} />
							</linearGradient>
						</defs>

						<CartesianGrid
							strokeDasharray="3 3"
							vertical={false}
							stroke="var(--t-border-subtle)"
							opacity={0.5}
						/>

						<XAxis
							dataKey="name"
							fontSize={10}
							tickLine={false}
							axisLine={false}
							tick={{ fill: "var(--t-text-tertiary)" }}
						/>

						<YAxis
							width={60}
							fontSize={10}
							tickLine={false}
							axisLine={false}
							domain={yDomain}
							allowDataOverflow={false}
							tickFormatter={formatYAxisTick}
							tick={{ fill: "var(--t-text-tertiary)" }}
						/>

						{effectiveMode === "RETURN" && (
							<ReferenceLine
								y={0}
								stroke="var(--t-border)"
								strokeDasharray="3 3"
							/>
						)}

						<Tooltip
							wrapperStyle={{ zIndex: 40, outline: "none" }}
							cursor={{
								stroke: "var(--theme-primary)",
								strokeWidth: 1,
								strokeDasharray: "4 4",
							}}
							content={({ active, payload, label }) => {
								if (!active || !payload || payload.length === 0) return null;
								const point = payload[0].payload as AlphaChartPoint;
								const profit = point.wycenaConverted - point.wkładConverted;
								const isPointProfitPos = isNonNegative(profit, 0.5);
								const isPointTwrPos = isNonNegative(point.stopaZwrotu, 0.005);

								return (
									<div className="bg-t-bg-panel/95 backdrop-blur-md border border-t-border rounded-xl p-3 shadow-xl text-xs space-y-1.5">
										<p className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-b border-t-border pb-1">
											Okres: {label}
										</p>
										{isCashOnly ? (
											<div className="flex justify-between gap-4 tabular-nums">
												<span className="text-t-text-secondary">Saldo:</span>
												<span className="font-bold text-[var(--theme-primary)]">
													{formatCurrency(point.wycenaConverted)}{" "}
													{currencySymbol}
												</span>
											</div>
										) : effectiveMode === "VALUE" ? (
											<>
												<div className="flex justify-between gap-4 tabular-nums">
													<span className="text-t-text-secondary">Wkład:</span>
													<span className="font-bold text-t-text-primary">
														{formatCurrency(point.wkładConverted)}{" "}
														{currencySymbol}
													</span>
												</div>
												<div className="flex justify-between gap-4 tabular-nums">
													<span className="text-t-text-secondary">Wycena:</span>
													<span className="font-bold text-[var(--theme-primary)]">
														{formatCurrency(point.wycenaConverted)}{" "}
														{currencySymbol}
													</span>
												</div>
												<div className="flex justify-between gap-4 pt-1 border-t border-t-border-subtle tabular-nums">
													<span className="text-t-text-secondary">
														Wynik ({returnShortLabel}):
													</span>
													<span className="font-bold">
														<span
															className={
																isPointProfitPos
																	? "text-emerald-500"
																	: "text-rose-500"
															}
														>
															{formatSignedCurrency(profit, 0)} {currencySymbol}
														</span>{" "}
														<span
															className={
																isPointTwrPos
																	? "text-emerald-500"
																	: "text-rose-500"
															}
														>
															({formatSignedPercent(point.stopaZwrotu)})
														</span>
													</span>
												</div>
											</>
										) : (
											<>
												<div className="flex justify-between gap-4 tabular-nums">
													<span className="text-t-text-secondary">
														{returnShortLabel}:
													</span>
													<span
														className={cn(
															"font-black",
															isPointTwrPos
																? "text-emerald-500"
																: "text-rose-500",
														)}
													>
														{formatSignedPercent(point.stopaZwrotu)}
													</span>
												</div>
												<div className="flex justify-between gap-4 pt-1 border-t border-t-border-subtle tabular-nums">
													<span className="text-t-text-secondary">
														Zysk / Strata:
													</span>
													<span
														className={cn(
															"font-bold",
															isPointProfitPos
																? "text-emerald-500"
																: "text-rose-500",
														)}
													>
														{formatSignedCurrency(profit, 0)} {currencySymbol}
													</span>
												</div>
											</>
										)}
									</div>
								);
							}}
						/>

						{isCashOnly ? (
							<Area
								type="stepAfter"
								dataKey="wycenaConverted"
								name="Saldo gotówki"
								stroke="var(--theme-primary)"
								fill="url(#colorWycena)"
								strokeWidth={3}
								isAnimationActive={false}
								dot={{ r: 3, fill: "var(--theme-primary)", strokeWidth: 0 }}
							/>
						) : effectiveMode === "VALUE" ? (
							<>
								<Area
									type="monotone"
									dataKey="wkładConverted"
									name="Wkład"
									stroke="var(--t-text-tertiary)"
									fill="transparent"
									strokeWidth={2}
									strokeDasharray="5 5"
									isAnimationActive={false}
									dot={
										isSinglePoint
											? {
													r: 7,
													fill: "transparent",
													stroke: "var(--t-text-tertiary)",
													strokeWidth: 2,
													strokeDasharray: "2 2",
												}
											: false
									}
									activeDot={{
										r: 4,
										fill: "var(--t-text-tertiary)",
										stroke: "var(--t-bg-panel)",
										strokeWidth: 1.5,
									}}
								/>
								<Area
									type="monotone"
									dataKey="wycenaConverted"
									name="Wycena"
									stroke="var(--theme-primary)"
									fill="url(#colorWycena)"
									strokeWidth={3}
									isAnimationActive={false}
									dot={
										isSinglePoint
											? {
													r: 4,
													fill: "var(--theme-primary)",
													stroke: "var(--t-bg-panel)",
													strokeWidth: 1.5,
												}
											: false
									}
									activeDot={{
										r: 5,
										fill: "var(--theme-primary)",
										stroke: "var(--t-bg-panel)",
										strokeWidth: 2,
									}}
								/>
							</>
						) : (
							<Area
								type="monotone"
								dataKey="stopaZwrotu"
								name={returnShortLabel}
								stroke={returnColor}
								fill="url(#colorStopa)"
								strokeWidth={3}
								isAnimationActive={false}
								dot={
									isSinglePoint
										? {
												r: 5,
												fill: returnColor,
												stroke: "var(--t-bg-panel)",
												strokeWidth: 2,
											}
										: false
								}
								activeDot={{
									r: 5,
									fill: returnColor,
									stroke: "var(--t-bg-panel)",
									strokeWidth: 2,
								}}
							/>
						)}
					</AreaChart>
				</ResponsiveContainer>
			</div>
		</ChartCardLayout>
	);
}
