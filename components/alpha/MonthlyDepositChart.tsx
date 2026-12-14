"use client";

import {
	Bar,
	BarChart,
	CartesianGrid,
	ReferenceLine,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";

import { BarChartPoint } from "@/lib/chart-helpers";
import { ChartContainer } from "../shared/ChartContainer";
import { FilterBadge } from "../shared/FilterBadge";
import { useChartContext } from "../providers/ChartProvider";
import { useState } from "react";

export function MonthlyDepositsChart({ data }: { data: BarChartPoint[] }) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const [showDeposits, setShowDeposits] = useState(true);
	const [showWithdrawals, setShowWithdrawals] = useState(true);

	if (!data || data.length === 0) {
		return (
			<div className="flex h-full items-center justify-center text-xs text-muted-foreground italic">
				Brak danych do wyświetlenia
			</div>
		);
	}

	const handleToggleDeposits = () => {
		if (showDeposits && !showWithdrawals) return;
		setShowDeposits((prev) => !prev);
	};

	const handleToggleWithdrawals = () => {
		if (showWithdrawals && !showDeposits) return;
		setShowWithdrawals((prev) => !prev);
	};

	const averageAmount = showDeposits
		? data.reduce((sum, item) => sum + item.deposits, 0) / data.length
		: data.reduce((sum, item) => sum + item.withdrawals, 0) / data.length;

	const averageLabel = showDeposits
		? `ŚREDNIA WPŁAT: ${formatCurrency(convertPLN(averageAmount), 0)} ${currencySymbol}`
		: `ŚREDNIA WYPŁAT: ${formatCurrency(convertPLN(averageAmount), 0)} ${currencySymbol}`;

	return (
		<div className="flex flex-col h-full w-full">
			{/* Filtry Wpłaty / Wypłaty */}
			<div className="flex items-center justify-between gap-2 px-2 pb-2">
				<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
					Przepływy
				</span>
				<div className="flex items-center gap-1.5">
					<FilterBadge
						id="DEPOSITS"
						label="Wpłaty"
						isSelected={showDeposits}
						onToggle={handleToggleDeposits}
					/>
					<FilterBadge
						id="WITHDRAWALS"
						label="Wypłaty"
						isSelected={showWithdrawals}
						onToggle={handleToggleWithdrawals}
					/>
				</div>
			</div>

			<ChartContainer className="flex-1 w-full min-h-0">
				<ResponsiveContainer
					width="100%"
					height="100%"
					minWidth={1}
					minHeight={1}
				>
					<BarChart
						data={data}
						margin={{ top: 20, right: 10, left: -20, bottom: 0 }}
						barCategoryGap="15%"
					>
						<CartesianGrid
							strokeDasharray="3 3"
							vertical={false}
							strokeOpacity={0.1}
						/>
						<XAxis
							dataKey="month"
							fontSize={10}
							tickLine={false}
							axisLine={false}
							tick={{ fill: "#94a3b8" }}
						/>
						<YAxis
							fontSize={10}
							tickLine={false}
							axisLine={false}
							tick={{ fill: "#94a3b8" }}
							tickFormatter={(v: number) => {
								const converted = convertPLN(v);
								return Math.abs(converted) >= 1000
									? `${(converted / 1000).toFixed(0)}k`
									: converted.toFixed(0);
							}}
						/>
						<Tooltip
							cursor={{ fill: "rgba(255,255,255,0.05)" }}
							content={({ active, payload, label }) => {
								if (!active || !payload || payload.length === 0) return null;
								const row = payload[0].payload as BarChartPoint;
								const net = row.deposits - row.withdrawals;

								return (
									<div className="bg-t-bg-panel/95 backdrop-blur-md border border-t-border rounded-xl p-3 shadow-xl text-xs space-y-1.5">
										<p className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-b border-t-border pb-1">
											{label}
										</p>
										{showDeposits && (
											<div className="flex justify-between gap-4">
												<span className="text-t-text-secondary">Wpłaty:</span>
												<span className="font-bold text-emerald-500">
													+{formatCurrency(convertPLN(row.deposits))}{" "}
													{currencySymbol}
												</span>
											</div>
										)}
										{showWithdrawals && (
											<div className="flex justify-between gap-4">
												<span className="text-t-text-secondary">Wypłaty:</span>
												<span className="font-bold text-rose-500">
													-{formatCurrency(convertPLN(row.withdrawals))}{" "}
													{currencySymbol}
												</span>
											</div>
										)}
										{showDeposits && showWithdrawals && (
											<div className="flex justify-between gap-4 pt-1 border-t border-t-border-subtle">
												<span className="text-t-text-secondary">
													Bilans netto:
												</span>
												<span
													className={`font-bold ${net >= 0 ? "text-emerald-500" : "text-rose-500"}`}
												>
													{net > 0 ? "+" : ""}
													{formatCurrency(convertPLN(net))} {currencySymbol}
												</span>
											</div>
										)}
									</div>
								);
							}}
						/>

						{showDeposits && (
							<Bar
								dataKey="deposits"
								name="Wpłaty"
								fill="#10b981"
								radius={[4, 4, 0, 0]}
								maxBarSize={36}
								opacity={0.85}
							/>
						)}

						{showWithdrawals && (
							<Bar
								dataKey="withdrawals"
								name="Wypłaty"
								fill="#f43f5e"
								radius={[4, 4, 0, 0]}
								maxBarSize={36}
								opacity={0.85}
							/>
						)}

						<ReferenceLine
							y={averageAmount}
							stroke="var(--t-text-tertiary)"
							strokeDasharray="4 4"
							strokeOpacity={0.8}
							label={{
								position: "insideTopLeft",
								value: averageLabel,
								fill: "var(--t-text-primary)",
								fontSize: 10,
								fontWeight: "bold",
								opacity: 1,
							}}
						/>
					</BarChart>
				</ResponsiveContainer>
			</ChartContainer>
		</div>
	);
}
