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

import { AlphaPoint } from "../InteractiveChartSection";
import { ChartCardLayout } from "../shared/ChartCardLayout";
import { FilterBadge } from "../shared/FilterBadge";
import { useChartContext } from "../providers/ChartProvider";
import { useState } from "react";

interface AlphaChartProps {
	data: AlphaPoint[];
	isCashOnly?: boolean;
}

export function AlphaChart({ data, isCashOnly = false }: AlphaChartProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);
	const [mode, setMode] = useState<"VALUE" | "RETURN">("VALUE");
	const [isHelpOpen, setIsHelpOpen] = useState(false);

	// Keep all monthly points in cash-only mode so flat balances remain visible
	const cleanData =
		!isCashOnly && data && data.length > 1
			? data.filter((point, i, arr) => {
					if (i === arr.length - 1) {
						const prev = arr[i - 1];
						return (
							point.wycena !== prev.wycena ||
							point.wkład !== prev.wkład ||
							point.stopaZwrotu !== prev.stopaZwrotu
						);
					}
					return true;
				})
			: data;

	if (!cleanData || cleanData.length === 0) return null;

	const effectiveMode = isCashOnly ? "VALUE" : mode;

	const chartData = cleanData.map((d) => ({
		...d,
		wkładConverted: convertPLN(d.wkład),
		wycenaConverted: convertPLN(d.wycena),
	}));

	const latestPoint = chartData[chartData.length - 1];
	const latestBalance = latestPoint?.wycenaConverted ?? 0;
	const latestTwr = latestPoint?.stopaZwrotu ?? 0;
	const latestProfit =
		(latestPoint?.wycenaConverted ?? 0) - (latestPoint?.wkładConverted ?? 0);
	const isPositive = latestTwr >= 0;

	const topControls = isCashOnly ? undefined : (
		<div className="flex items-center gap-1.5">
			<FilterBadge
				id="VALUE"
				label={`Wartość (${currencySymbol})`}
				isSelected={effectiveMode === "VALUE"}
				onToggle={() => setMode("VALUE")}
			/>
			<FilterBadge
				id="RETURN"
				label="Stopa zwrotu (TWR %)"
				isSelected={effectiveMode === "RETURN"}
				onToggle={() => setMode("RETURN")}
			/>
		</div>
	);

	const headerBadge = (
		<div className="relative flex flex-wrap items-center justify-between gap-2">
			{isCashOnly ? (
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
					className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${
						isPositive
							? "bg-emerald-500/10 border-emerald-500/20 text-emerald-500"
							: "bg-rose-500/10 border-rose-500/20 text-rose-500"
					}`}
				>
					<span className="text-t-text-tertiary font-medium">TWR:</span>
					<span>
						{isPositive ? "+" : ""}
						{latestTwr.toFixed(2)}%
					</span>
					<span className="text-[10px] opacity-80">
						({latestProfit >= 0 ? "+" : ""}
						{formatCurrency(latestProfit, 0)} {currencySymbol})
					</span>
				</div>
			)}

			{/* Interactive legend & chart reading guide */}
			<div
				className="relative"
				onMouseEnter={() => setIsHelpOpen(true)}
				onMouseLeave={() => setIsHelpOpen(false)}
			>
				<button
					type="button"
					onClick={() => setIsHelpOpen((prev) => !prev)}
					className="inline-flex items-center gap-1 rounded-full border border-t-border bg-t-bg-base/60 px-2 py-0.5 text-[10px] font-bold text-t-text-tertiary hover:text-t-text-primary hover:border-t-border-subtle transition-colors cursor-pointer"
					aria-label="Jak czytać ten wykres?"
				>
					<Info className="w-3 h-3" />
					<span>Jak czytać?</span>
				</button>

				{isHelpOpen && (
					<div className="absolute right-0 top-full mt-2 w-72 sm:w-80 p-3.5 bg-t-bg-panel/95 backdrop-blur-md border border-t-border rounded-xl shadow-2xl z-[1000] text-left space-y-2">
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
									wypłaty), a ciągła linia bieżącą wartość rynkową aktywów.
								</li>
								<li>
									<strong className="text-emerald-500">
										Stopa zwrotu (TWR %):
									</strong>{" "}
									Mierzy czystą skuteczność portfela niezależnie od wielkości i
									momentu Twoich dopłat (zgodnie ze standardem).
								</li>
							</ul>
						)}
					</div>
				)}
			</div>
		</div>
	);

	const footerLegend = (
		<div className="flex flex-wrap items-center gap-4 text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
			{isCashOnly ? (
				<div className="flex items-center gap-1.5">
					<span className="w-2.5 h-2.5 rounded-full bg-[var(--theme-primary)] inline-block" />
					<span>Saldo gotówki</span>
				</div>
			) : effectiveMode === "VALUE" ? (
				<>
					<div className="flex items-center gap-1.5">
						<span className="w-3 h-0.5 border-t-2 border-dashed border-slate-400 inline-block" />
						<span>Wkład netto</span>
					</div>
					<div className="flex items-center gap-1.5">
						<span className="w-2.5 h-2.5 rounded-full bg-[var(--theme-primary)] inline-block" />
						<span>Wycena rynkowa</span>
					</div>
				</>
			) : (
				<div className="flex items-center gap-1.5">
					<span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
					<span>Skumulowana stopa TWR (%)</span>
				</div>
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
						: "Skumulowana stopa zwrotu ważona czasem (TWR %)"
			}
			icon={isCashOnly ? Wallet2 : TrendingUp}
			controls={topControls}
			headerExtra={headerBadge}
			footer={footerLegend}
		>
			<div className="w-full flex-1 min-h-[240px] relative h-full">
				<ResponsiveContainer width="100%" height="100%">
					<AreaChart
						data={chartData}
						margin={{ top: 10, right: 12, left: -10, bottom: 0 }}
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
								<stop offset="5%" stopColor="#10b981" stopOpacity={0.25} />
								<stop offset="95%" stopColor="#10b981" stopOpacity={0} />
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
							tick={{ fill: "#94a3b8" }}
						/>

						<YAxis
							width={65}
							fontSize={10}
							tickLine={false}
							axisLine={false}
							tickFormatter={(v: number) =>
								effectiveMode === "RETURN"
									? `${v > 0 ? "+" : ""}${v.toFixed(1)}%`
									: Math.abs(v) >= 1000
										? `${(v / 1000).toFixed(0)}k`
										: v.toFixed(0)
							}
							tick={{ fill: "#94a3b8" }}
						/>

						{effectiveMode === "RETURN" && (
							<ReferenceLine
								y={0}
								stroke="var(--t-border)"
								strokeDasharray="3 3"
							/>
						)}

						<Tooltip
							cursor={{
								stroke: "var(--theme-primary)",
								strokeWidth: 1,
								strokeDasharray: "4 4",
							}}
							content={({ active, payload, label }) => {
								if (!active || !payload || payload.length === 0) return null;
								const point = payload[0].payload;
								const profit = point.wycenaConverted - point.wkładConverted;
								const isPointPositive = profit >= 0;

								return (
									<div className="bg-t-bg-panel/95 backdrop-blur-md border border-t-border rounded-xl p-3 shadow-xl text-xs space-y-1.5">
										<p className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-b border-t-border pb-1">
											Okres: {label}
										</p>
										{isCashOnly ? (
											<div className="flex justify-between gap-4">
												<span className="text-t-text-secondary">Saldo:</span>
												<span className="font-bold text-[var(--theme-primary)]">
													{formatCurrency(point.wycenaConverted)}{" "}
													{currencySymbol}
												</span>
											</div>
										) : effectiveMode === "VALUE" ? (
											<>
												<div className="flex justify-between gap-4">
													<span className="text-t-text-secondary">Wkład:</span>
													<span className="font-bold text-t-text-primary">
														{formatCurrency(point.wkładConverted)}{" "}
														{currencySymbol}
													</span>
												</div>
												<div className="flex justify-between gap-4">
													<span className="text-t-text-secondary">Wycena:</span>
													<span className="font-bold text-[var(--theme-primary)]">
														{formatCurrency(point.wycenaConverted)}{" "}
														{currencySymbol}
													</span>
												</div>
												<div className="flex justify-between gap-4 pt-1 border-t border-t-border-subtle">
													<span className="text-t-text-secondary">
														Wynik (TWR):
													</span>
													<span
														className={`font-bold ${isPointPositive ? "text-emerald-500" : "text-rose-500"}`}
													>
														{isPointPositive ? "+" : ""}
														{formatCurrency(profit)} {currencySymbol} (
														{point.stopaZwrotu > 0 ? "+" : ""}
														{point.stopaZwrotu.toFixed(2)}%)
													</span>
												</div>
											</>
										) : (
											<>
												<div className="flex justify-between gap-4">
													<span className="text-t-text-secondary">
														Stopa TWR:
													</span>
													<span
														className={`font-black ${point.stopaZwrotu >= 0 ? "text-emerald-500" : "text-rose-500"}`}
													>
														{point.stopaZwrotu > 0 ? "+" : ""}
														{point.stopaZwrotu.toFixed(2)}%
													</span>
												</div>
												<div className="flex justify-between gap-4 pt-1 border-t border-t-border-subtle">
													<span className="text-t-text-secondary">
														Zysk / Strata:
													</span>
													<span
														className={`font-bold ${isPointPositive ? "text-emerald-500" : "text-rose-500"}`}
													>
														{isPointPositive ? "+" : ""}
														{formatCurrency(profit)} {currencySymbol}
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
									stroke="#94a3b8"
									fill="transparent"
									strokeWidth={2}
									strokeDasharray="5 5"
									isAnimationActive={false}
									dot={false}
								/>
								<Area
									type="monotone"
									dataKey="wycenaConverted"
									name="Wycena"
									stroke="var(--theme-primary)"
									fill="url(#colorWycena)"
									strokeWidth={3}
									isAnimationActive={false}
									dot={false}
								/>
							</>
						) : (
							<Area
								type="monotone"
								dataKey="stopaZwrotu"
								name="Stopa zwrotu TWR"
								stroke="#10b981"
								fill="url(#colorStopa)"
								strokeWidth={3}
								isAnimationActive={false}
								dot={false}
							/>
						)}
					</AreaChart>
				</ResponsiveContainer>
			</div>
		</ChartCardLayout>
	);
}
