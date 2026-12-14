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
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";

import { AlphaPoint } from "../InteractiveChartSection";
import { ChartContainer } from "../shared/ChartContainer";
import { FilterBadge } from "../shared/FilterBadge";
import { useChartContext } from "../providers/ChartProvider";
import { useState } from "react";

export function AlphaChart({ data }: { data: AlphaPoint[] }) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);
	const [mode, setMode] = useState<"VALUE" | "RETURN">("VALUE");

	const cleanData =
		data && data.length > 1
			? data.filter((point, i, arr) => {
					if (i === arr.length - 1) {
						const prev = arr[i - 1];
						return point.wycena !== prev.wycena || point.wkład !== prev.wkład;
					}
					return true;
				})
			: data;

	if (!cleanData || cleanData.length === 0) return null;

	const chartData = cleanData.map((d) => ({
		...d,
		wkładConverted: convertPLN(d.wkład),
		wycenaConverted: convertPLN(d.wycena),
	}));

	return (
		<div className="flex flex-col h-full w-full">
			{/* Pasek trybu osi Y */}
			<div className="flex items-center justify-between gap-2 px-2 pb-2">
				<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
					{mode === "VALUE"
						? `Wkład vs Wycena (${currencySymbol})`
						: "Skumulowana stopa zwrotu (%)"}
				</span>
				<div className="flex items-center gap-1.5">
					<FilterBadge
						id="VALUE"
						label={`Wartość (${currencySymbol})`}
						isSelected={mode === "VALUE"}
						onToggle={() => setMode("VALUE")}
					/>
					<FilterBadge
						id="RETURN"
						label="Stopa zwrotu (%)"
						isSelected={mode === "RETURN"}
						onToggle={() => setMode("RETURN")}
					/>
				</div>
			</div>

			<ChartContainer className="flex-1 w-full min-h-0">
				<ResponsiveContainer width="100%" height="100%">
					<AreaChart
						data={chartData}
						margin={{ top: 10, right: 10, left: -10, bottom: 0 }}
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
								mode === "RETURN"
									? `${v > 0 ? "+" : ""}${v.toFixed(1)}%`
									: Math.abs(v) >= 1000
										? `${(v / 1000).toFixed(0)}k`
										: v.toFixed(0)
							}
							tick={{ fill: "#94a3b8" }}
						/>

						{mode === "RETURN" && (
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
								const isPositive = profit >= 0;

								return (
									<div className="bg-t-bg-panel/95 backdrop-blur-md border border-t-border rounded-xl p-3 shadow-xl text-xs space-y-1.5">
										<p className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-b border-t-border pb-1">
											Okres: {label}
										</p>
										{mode === "VALUE" ? (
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
													<span className="text-t-text-secondary">Wynik:</span>
													<span
														className={`font-bold ${isPositive ? "text-emerald-500" : "text-rose-500"}`}
													>
														{isPositive ? "+" : ""}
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
														Stopa zwrotu:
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
														className={`font-bold ${isPositive ? "text-emerald-500" : "text-rose-500"}`}
													>
														{isPositive ? "+" : ""}
														{formatCurrency(profit)} {currencySymbol}
													</span>
												</div>
											</>
										)}
									</div>
								);
							}}
						/>

						{mode === "VALUE" ? (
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
								name="Stopa zwrotu"
								stroke="#10b981"
								fill="url(#colorStopa)"
								strokeWidth={3}
								isAnimationActive={false}
								dot={false}
							/>
						)}
					</AreaChart>
				</ResponsiveContainer>
			</ChartContainer>
		</div>
	);
}
