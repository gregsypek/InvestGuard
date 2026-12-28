"use client";

import {
	Bar,
	BarChart,
	Cell,
	Pie,
	PieChart,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import { BarChart3, List, PieChart as PieChartIcon, X } from "lucide-react";
import { CATEGORY_LABELS, COLORS } from "@/lib/constants";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useEffect, useMemo, useRef, useState } from "react";

import { Asset } from "@prisma/client";
import { ChartCardLayout } from "../shared/ChartCardLayout";
import { ChartContainer } from "../shared/ChartContainer";
import { useChartContext } from "../providers/ChartProvider";

interface GlobalAnalyticsChartsProps {
	assets: Asset[];
	totalValue: number;
	hideClosed: boolean;
	filterCategory: string;
	sortBy: string;
}

interface BarChartItem {
	name: string;
	fullName: string;
	value: number;
	profitPLN: number;
	profitPct: number;
	percentage: number;
	fill: string;
	categoryLabel: string;
	isOthers?: boolean;
}

interface RechartsLabelProps {
	x?: number | string;
	y?: number | string;
	width?: number | string;
	height?: number | string;
	index?: number;
}

interface PieLabelProps {
	cx?: number;
	cy?: number;
	midAngle?: number;
	innerRadius?: number;
	outerRadius?: number;
	percent?: number;
}

function formatSigned(val: number, decimals = 0): string {
	const threshold = decimals > 0 ? 0.5 / Math.pow(10, decimals) : 0.5;
	const normalized = Math.abs(val) < threshold ? 0 : val;
	const sign = normalized > 0 ? "+" : normalized < 0 ? "\u2212" : "";
	return `${sign}${formatCurrency(Math.abs(normalized), decimals)}`;
}

export default function GlobalAnalyticsCharts({
	assets,
	totalValue,
	hideClosed,
	filterCategory,
	sortBy,
}: GlobalAnalyticsChartsProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const [isAllModalOpen, setIsAllModalOpen] = useState(false);
	const othersSectionRef = useRef<HTMLElement>(null);
	const scrollTargetRef = useRef<"TOP" | "OTHERS">("TOP");

	// Close the full positions modal on Escape
	useEffect(() => {
		if (!isAllModalOpen) return;
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") setIsAllModalOpen(false);
		};
		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [isAllModalOpen]);

	// Jump straight to the "Others" section when opened from the folded bar
	useEffect(() => {
		if (!isAllModalOpen || scrollTargetRef.current !== "OTHERS") return;
		const frameId = window.requestAnimationFrame(() => {
			othersSectionRef.current?.scrollIntoView({
				behavior: "smooth",
				block: "start",
			});
			scrollTargetRef.current = "TOP";
		});
		return () => window.cancelAnimationFrame(frameId);
	}, [isAllModalOpen]);

	const { pieData, barDataTop10, top10BarData, allBarData, restBarData } =
		useMemo(() => {
			let filtered = assets.filter(
				(a) => !(a.category === "CASH" && (a.currentValue || 0) === 0),
			);

			if (hideClosed) {
				filtered = filtered.filter(
					(a) => a.quantity > 0 || a.category === "CASH",
				);
			}
			if (filterCategory !== "ALL") {
				filtered = filtered.filter((a) => a.category === filterCategory);
			}

			const categoryMap = new Map<string, number>();
			filtered.forEach((a) => {
				const cat = a.category || "UNKNOWN";
				categoryMap.set(
					cat,
					(categoryMap.get(cat) || 0) + (a.currentValue || 0),
				);
			});

			const pieData = Array.from(categoryMap.entries())
				.map(([category, value]) => ({
					category,
					labelName:
						CATEGORY_LABELS[category as keyof typeof CATEGORY_LABELS] ||
						category,
					value,
					percentage: totalValue > 0 ? (value / totalValue) * 100 : 0,
					fill: COLORS[category as keyof typeof COLORS] || "#64748b",
				}))
				.sort((a, b) => b.value - a.value);

			const sortedAssets = [...filtered].sort((a, b) => {
				if (sortBy === "PROFIT") {
					const profitA = (a.currentValue || 0) - (a.investedCapital || 0);
					const profitB = (b.currentValue || 0) - (b.investedCapital || 0);
					return profitB - profitA;
				}
				if (sortBy === "PROFIT_PCT") {
					const pctA = a.investedCapital
						? ((a.currentValue || 0) - a.investedCapital) / a.investedCapital
						: 0;
					const pctB = b.investedCapital
						? ((b.currentValue || 0) - b.investedCapital) / b.investedCapital
						: 0;
					return pctB - pctA;
				}
				return (b.currentValue || 0) - (a.currentValue || 0);
			});

			const formatAssetForBar = (a: Asset): BarChartItem => {
				const fallbackName = a.name || "Nieznane";
				const displayLabel = a.ticker
					? a.category === "BONDS"
						? a.ticker.split("_")[0]
						: a.ticker
					: fallbackName.length > 15
						? `${fallbackName.substring(0, 15)}...`
						: fallbackName;

				const profitPLN = (a.currentValue || 0) - (a.investedCapital || 0);
				const profitPct = a.investedCapital
					? (profitPLN / a.investedCapital) * 100
					: 0;

				return {
					name: displayLabel,
					fullName: fallbackName,
					value: a.currentValue || 0,
					profitPLN,
					profitPct,
					percentage:
						totalValue > 0 ? ((a.currentValue || 0) / totalValue) * 100 : 0,
					fill: COLORS[a.category as keyof typeof COLORS] || "#64748b",
					categoryLabel:
						CATEGORY_LABELS[a.category as keyof typeof CATEGORY_LABELS] ||
						a.category,
				};
			};

			const allBarData = sortedAssets.map(formatAssetForBar);
			const top10BarData = allBarData.slice(0, 10);
			const barDataTop10 = [...top10BarData];
			const restBarData = allBarData.slice(10);

			if (restBarData.length > 0) {
				const restValue = restBarData.reduce(
					(sum, item) => sum + item.value,
					0,
				);
				barDataTop10.push({
					name: "Pozostałe",
					fullName: `Pozostałe walory (${restBarData.length})`,
					value: restValue,
					profitPLN: 0,
					profitPct: 0,
					percentage: totalValue > 0 ? (restValue / totalValue) * 100 : 0,
					fill: "var(--t-text-tertiary)",
					categoryLabel: "Inne",
					isOthers: true,
				});
			}

			return { pieData, barDataTop10, top10BarData, allBarData, restBarData };
		}, [assets, totalValue, hideClosed, filterCategory, sortBy]);

	if (pieData.length === 0) return null;

	const openModal = (target: "TOP" | "OTHERS") => {
		scrollTargetRef.current = target;
		setIsAllModalOpen(true);
	};

	const sortLabel =
		sortBy === "PROFIT"
			? `Zysk ${currencySymbol}`
			: sortBy === "PROFIT_PCT"
				? "Zysk %"
				: "Wartość";

	const tooltipStyle = {
		backgroundColor: "var(--t-bg-panel)",
		borderColor: "var(--t-border)",
		borderRadius: "12px",
		fontSize: "12px",
		color: "var(--t-text-primary)",
		boxShadow: "0 10px 24px -6px rgba(0, 0, 0, 0.28)",
	};

	const barTooltipFormatter = (
		value: unknown,
		_name: unknown,
		props: unknown,
	) => {
		const item = (props as { payload?: BarChartItem })?.payload;
		const numValue = Number(value || 0);

		if (!item) {
			return [
				`${formatCurrency(convertPLN(numValue), 0)} ${currencySymbol}`,
				"Wartość",
			];
		}

		if (item.isOthers) {
			return [
				`${formatCurrency(convertPLN(numValue), 0)} ${currencySymbol} (${item.percentage.toFixed(1)}%)`,
				"Kliknij, aby rozwinąć",
			];
		}

		let extra = "";
		if (sortBy === "PROFIT") {
			extra = ` (${formatSigned(convertPLN(item.profitPLN), 0)} ${currencySymbol})`;
		} else if (sortBy === "PROFIT_PCT") {
			extra = ` (${formatSigned(item.profitPct, 2)}%)`;
		}

		return [
			`${formatCurrency(convertPLN(numValue), 0)} ${currencySymbol}${extra}`,
			"Wartość",
		];
	};

	const renderPieLabel = ({
		cx = 0,
		cy = 0,
		midAngle = 0,
		innerRadius = 0,
		outerRadius = 0,
		percent = 0,
	}: PieLabelProps) => {
		if (percent < 0.045) return null;
		const RADIAN = Math.PI / 180;
		const radius = innerRadius + (outerRadius - innerRadius) * 0.5;
		const x = cx + radius * Math.cos(-midAngle * RADIAN);
		const y = cy + radius * Math.sin(-midAngle * RADIAN);

		return (
			<text
				x={x}
				y={y}
				fill="#ffffff"
				textAnchor="middle"
				dominantBaseline="central"
				className="text-[10px] font-black drop-shadow-sm pointer-events-none tabular-nums"
			>
				{(percent * 100).toFixed(0)}%
			</text>
		);
	};

	const renderBarLabel = (
		props: RechartsLabelProps,
		dataArray: BarChartItem[],
	) => {
		const { x = 0, y = 0, width = 0, height = 0, index = 0 } = props;
		const item = dataArray[index];
		if (!item) return null;

		const numX = Number(x);
		const numY = Number(y);
		const numWidth = Number(width);
		const numHeight = Number(height);

		let extraText = "";
		let extraFill = "var(--t-text-tertiary)";

		if (sortBy === "PROFIT" && !item.isOthers) {
			extraText = ` (${formatSigned(convertPLN(item.profitPLN), 0)} ${currencySymbol})`;
			extraFill = item.profitPLN >= 0 ? "var(--gain)" : "var(--loss)";
		} else if (sortBy === "PROFIT_PCT" && !item.isOthers) {
			extraText = ` (${formatSigned(item.profitPct, 1)}%)`;
			extraFill = item.profitPct >= 0 ? "var(--gain)" : "var(--loss)";
		} else if (item.percentage >= 0.1) {
			extraText = ` (${item.percentage.toFixed(1)}%)`;
		}

		return (
			<text
				x={numX + numWidth + 8}
				y={numY + numHeight / 2}
				fill="var(--t-text-secondary)"
				dominantBaseline="central"
				className="text-[10px] font-semibold font-mono tabular-nums"
			>
				{formatCurrency(convertPLN(item.value), 0)} {currencySymbol}
				{extraText && <tspan fill={extraFill}>{extraText}</tspan>}
			</text>
		);
	};

	const donutFooter = (
		<div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-3.5 gap-y-1.5 w-full">
			{pieData.map((entry) => (
				<div key={entry.category} className="flex items-center gap-1.5">
					<span
						className="w-2 h-2 rounded-full shrink-0"
						style={{ backgroundColor: entry.fill }}
					/>
					<span className="text-[10px] font-semibold text-t-text-secondary uppercase tracking-wider">
						{entry.labelName}
					</span>
					<span className="text-[10px] font-medium text-t-text-tertiary tabular-nums">
						{formatCurrency(convertPLN(entry.value), 0)} {currencySymbol} (
						{entry.percentage.toFixed(1)}%)
					</span>
				</div>
			))}
		</div>
	);

	// Show explicit trigger button whenever additional positions are folded into "Pozostałe"
	const barControls =
		restBarData.length > 0 ? (
			<button
				type="button"
				onClick={() => openModal("TOP")}
				className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-t-border bg-transparent text-[10px] font-bold uppercase tracking-wider text-t-text-secondary hover:text-theme-primary hover:border-theme-border hover:bg-theme-soft/50 transition-colors cursor-pointer"
				title="Pokaż wszystkie pozycje w portfelu"
			>
				<List className="w-3.5 h-3.5" />
				<span>Wszystkie ({allBarData.length})</span>
			</button>
		) : undefined;

	return (
		<>
			<div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch w-full">
				{/* Left card: Donut chart with centered logo-only watermark */}
				<div className="h-[420px] sm:h-[440px] w-full flex flex-col">
					<ChartCardLayout
						title="Udział typów walorów"
						subtitle="Struktura aktywnych kategorii"
						icon={PieChartIcon}
						watermarkVariant="logo"
						footer={donutFooter}
					>
						<div className="w-full h-full flex-1 min-h-0">
							<ResponsiveContainer width="100%" height="100%">
								<PieChart>
									<Pie
										data={pieData}
										dataKey="value"
										nameKey="labelName"
										cx="50%"
										cy="50%"
										innerRadius="52%"
										outerRadius="82%"
										paddingAngle={2}
										stroke="var(--t-bg-panel)"
										strokeWidth={2}
										label={(props) => renderPieLabel(props as PieLabelProps)}
										labelLine={false}
									>
										{pieData.map((entry, index) => (
											<Cell key={`cell-${index}`} fill={entry.fill} />
										))}
									</Pie>
									<Tooltip
										formatter={(value: unknown) => [
											`${formatCurrency(convertPLN(Number(value as string | number)), 0)} ${currencySymbol}`,
											"Wartość",
										]}
										contentStyle={tooltipStyle}
										itemStyle={{
											color: "var(--t-text-primary)",
											fontWeight: "bold",
										}}
									/>
								</PieChart>
							</ResponsiveContainer>
						</div>
					</ChartCardLayout>
				</div>

				{/* Right card: Top 10 horizontal bars with expandable "Pozostałe" bar */}
				<div className="h-[420px] sm:h-[440px] w-full flex flex-col">
					<ChartCardLayout
						title="Największe pozycje"
						subtitle={
							restBarData.length > 0
								? `Top 10 · kliknij „Pozostałe” (+${restBarData.length}), aby rozwinąć`
								: `Wszystkie aktywne pozycje (${allBarData.length})`
						}
						icon={BarChart3}
						controls={barControls}
					>
						<div className="w-full h-full flex-1 min-h-0">
							<ResponsiveContainer width="100%" height="100%">
								<BarChart
									layout="vertical"
									data={barDataTop10}
									margin={{ top: 4, right: 124, left: 0, bottom: 4 }}
								>
									<XAxis type="number" hide />
									<YAxis
										dataKey="name"
										type="category"
										width={104}
										axisLine={false}
										tickLine={false}
										tick={{
											fontSize: 10,
											fill: "var(--t-text-secondary)",
											fontWeight: 600,
										}}
									/>
									<Tooltip
										cursor={{ fill: "var(--t-hover)" }}
										formatter={barTooltipFormatter}
										labelFormatter={(label, payload) =>
											payload?.[0]?.payload?.fullName || String(label)
										}
										contentStyle={tooltipStyle}
										itemStyle={{
											color: "var(--t-text-primary)",
											fontWeight: "bold",
										}}
									/>
									<Bar
										dataKey="value"
										radius={[0, 4, 4, 0]}
										barSize={20}
										label={(props) =>
											renderBarLabel(props as RechartsLabelProps, barDataTop10)
										}
										onClick={(_barData, index) => {
											if (
												typeof index === "number" &&
												barDataTop10[index]?.isOthers
											) {
												openModal("OTHERS");
											}
										}}
									>
										{barDataTop10.map((entry, index) => (
											<Cell
												key={`cell-${index}`}
												fill={entry.fill}
												className={
													entry.isOthers ? "cursor-pointer" : undefined
												}
											/>
										))}
									</Bar>
								</BarChart>
							</ResponsiveContainer>
						</div>
					</ChartCardLayout>
				</div>
			</div>

			{/* Single scrollable modal: Top 10 first, then the remaining positions on their own scale */}
			{isAllModalOpen && (
				<div
					role="dialog"
					aria-modal="true"
					aria-label="Wszystkie pozycje w portfelu"
					onClick={() => setIsAllModalOpen(false)}
					className="fixed inset-0 z-[110] bg-t-bg-base/95 backdrop-blur-xl p-4 sm:p-8 flex flex-col animate-in fade-in duration-200"
				>
					<div
						onClick={(e) => e.stopPropagation()}
						className="max-w-5xl w-full mx-auto flex-1 min-h-0 flex flex-col rounded-2xl border border-t-border bg-t-bg-panel overflow-hidden shadow-2xl"
					>
						<div className="flex items-center justify-between gap-3 p-4 sm:p-5 border-b border-t-border-subtle bg-t-bg-sticky shrink-0">
							<div className="min-w-0">
								<h3 className="text-base sm:text-lg font-bold text-t-text-primary tracking-tight">
									Wszystkie pozycje w portfelu ({allBarData.length})
								</h3>
								<p className="text-xs text-t-text-tertiary mt-0.5">
									Sortowanie: {sortLabel}
									{restBarData.length > 0 &&
										` · Top ${top10BarData.length} + Pozostałe (${restBarData.length})`}
								</p>
							</div>

							<button
								type="button"
								aria-label="Zamknij pełną listę pozycji"
								onClick={() => setIsAllModalOpen(false)}
								className="p-2 rounded-lg border border-t-border bg-transparent text-t-text-tertiary hover:text-t-text-primary hover:bg-t-hover transition-colors cursor-pointer shrink-0"
							>
								<X className="w-4 h-4" />
							</button>
						</div>

						{/* Keep scrollbar visible so long portfolios are obviously scrollable */}
						<div className="flex-1 min-h-0 w-full p-4 sm:p-6 overflow-y-auto custom-scrollbar space-y-6">
							<section className="space-y-2.5">
								<h4 className="text-[11px] font-bold uppercase tracking-wider text-t-text-tertiary">
									Największe pozycje ({top10BarData.length})
								</h4>
								<div
									style={{ height: Math.max(top10BarData.length * 36, 220) }}
									className="w-full flex flex-col"
								>
									<ChartContainer className="flex-1 min-h-0 w-full">
										<ResponsiveContainer width="100%" height="100%">
											<BarChart
												layout="vertical"
												data={top10BarData}
												margin={{ top: 4, right: 128, left: 0, bottom: 4 }}
											>
												<XAxis type="number" hide />
												<YAxis
													dataKey="name"
													type="category"
													width={124}
													axisLine={false}
													tickLine={false}
													tick={{
														fontSize: 11,
														fill: "var(--t-text-secondary)",
														fontWeight: 600,
													}}
												/>
												<Tooltip
													cursor={{ fill: "var(--t-hover)" }}
													formatter={barTooltipFormatter}
													labelFormatter={(label, payload) =>
														payload?.[0]?.payload?.fullName || String(label)
													}
													contentStyle={tooltipStyle}
													itemStyle={{
														color: "var(--t-text-primary)",
														fontWeight: "bold",
													}}
												/>
												<Bar
													dataKey="value"
													radius={[0, 4, 4, 0]}
													barSize={22}
													label={(props) =>
														renderBarLabel(
															props as RechartsLabelProps,
															top10BarData,
														)
													}
												>
													{top10BarData.map((entry, index) => (
														<Cell key={`top-cell-${index}`} fill={entry.fill} />
													))}
												</Bar>
											</BarChart>
										</ResponsiveContainer>
									</ChartContainer>
								</div>
							</section>

							{restBarData.length > 0 && (
								<section
									ref={othersSectionRef}
									className="space-y-2.5 pt-5 border-t border-t-border-subtle scroll-mt-4"
								>
									<div>
										<h4 className="text-[11px] font-bold uppercase tracking-wider text-t-text-tertiary">
											Pozostałe pozycje ({restBarData.length})
										</h4>
										<p className="text-[11px] text-t-text-tertiary/80 mt-0.5">
											Osobna skala osi dla lepszej czytelności mniejszych
											pozycji.
										</p>
									</div>
									<div
										style={{ height: Math.max(restBarData.length * 36, 260) }}
										className="w-full flex flex-col"
									>
										<ChartContainer className="flex-1 min-h-0 w-full">
											<ResponsiveContainer width="100%" height="100%">
												<BarChart
													layout="vertical"
													data={restBarData}
													margin={{ top: 4, right: 128, left: 0, bottom: 4 }}
												>
													<XAxis type="number" hide />
													<YAxis
														dataKey="name"
														type="category"
														width={124}
														axisLine={false}
														tickLine={false}
														tick={{
															fontSize: 11,
															fill: "var(--t-text-secondary)",
															fontWeight: 600,
														}}
													/>
													<Tooltip
														cursor={{ fill: "var(--t-hover)" }}
														formatter={barTooltipFormatter}
														labelFormatter={(label, payload) =>
															payload?.[0]?.payload?.fullName || String(label)
														}
														contentStyle={tooltipStyle}
														itemStyle={{
															color: "var(--t-text-primary)",
															fontWeight: "bold",
														}}
													/>
													<Bar
														dataKey="value"
														radius={[0, 4, 4, 0]}
														barSize={22}
														label={(props) =>
															renderBarLabel(
																props as RechartsLabelProps,
																restBarData,
															)
														}
													>
														{restBarData.map((entry, index) => (
															<Cell
																key={`rest-cell-${index}`}
																fill={entry.fill}
															/>
														))}
													</Bar>
												</BarChart>
											</ResponsiveContainer>
										</ChartContainer>
									</div>
								</section>
							)}
						</div>
					</div>
				</div>
			)}
		</>
	);
}
