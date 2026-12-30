"use client";

import { ArrowUpDown, Info } from "lucide-react";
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
import { useEffect, useRef, useState } from "react";

import { BarChartPoint } from "@/lib/chart-helpers";
import { ChartCardLayout } from "../shared/ChartCardLayout";
import { FilterBadge } from "../shared/FilterBadge";
import { cn } from "@/lib/utils";
import { useChartContext } from "../providers/ChartProvider";

// 1. Add optional prop to MonthlyDepositsChartProps
interface MonthlyDepositsChartProps {
	data: BarChartPoint[];
	// Disable header total pills when a parent KPI strip already shows the same values
	showSummaryBadge?: boolean;
	// Optional block (e.g. KpiStrip) rendered in fullscreen and PNG exports
	expandedHeaderExtra?: React.ReactNode;
}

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

// 2. Destructure the prop in component parameters
export function MonthlyDepositsChart({
	data,
	showSummaryBadge = true,
	expandedHeaderExtra,
}: MonthlyDepositsChartProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const [showDeposits, setShowDeposits] = useState(true);
	const [showWithdrawals, setShowWithdrawals] = useState(true);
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

	if (!data || data.length === 0) {
		return (
			<ChartCardLayout
				title="Przepływy"
				subtitle={`Miesięczne przepływy (${currencySymbol})`}
				icon={ArrowUpDown}
				watermarkVariant="none"
			>
				<div className="flex flex-1 h-full min-h-[240px] items-center justify-center text-xs text-t-text-tertiary italic text-center px-4">
					Brak danych do wyświetlenia
				</div>
			</ChartCardLayout>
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

	const totalDeposits = data.reduce((sum, item) => sum + item.deposits, 0);
	const totalWithdrawals = data.reduce(
		(sum, item) => sum + item.withdrawals,
		0,
	);

	const averageAmount = showDeposits
		? totalDeposits / data.length
		: totalWithdrawals / data.length;
	// A monthly average across a single month equals the bar height itself
	const showAverageLine = data.length > 1 && averageAmount > 0;

	const averageLabel = showDeposits
		? `ŚR. WPŁAT: ${formatCurrency(convertPLN(averageAmount), 0)} ${currencySymbol}`
		: `ŚR. WYPŁAT: ${formatCurrency(convertPLN(averageAmount), 0)} ${currencySymbol}`;

	const topControls = (
		<div className="flex items-center gap-1">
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
	);

	const headerBadges = (
		<div
			className={cn(
				"relative flex flex-wrap items-center gap-2",
				showSummaryBadge ? "justify-between" : "justify-end",
			)}
		>
			{showSummaryBadge && (
				<div className="flex flex-wrap items-center gap-1.5">
					{showDeposits && (
						<div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-emerald-500">
							<span className="text-t-text-tertiary font-medium">
								Suma wpłat:
							</span>
							<span>
								{totalDeposits > 0 ? "+" : ""}
								{formatCurrency(convertPLN(totalDeposits), 0)} {currencySymbol}
							</span>
						</div>
					)}
					{showWithdrawals && (
						<div className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/20 bg-rose-500/10 px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-rose-500">
							<span className="text-t-text-tertiary font-medium">
								Suma wypłat:
							</span>
							<span>
								{totalWithdrawals > 0 ? "\u2212" : ""}
								{formatCurrency(convertPLN(totalWithdrawals), 0)}{" "}
								{currencySymbol}
							</span>
						</div>
					)}
				</div>
			)}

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
							Jak czytać wykres przepływów?
						</p>
						<ul className="space-y-1.5 text-[10px] text-t-text-secondary leading-relaxed">
							<li>
								<strong className="text-emerald-500">Nowe wpłaty:</strong>{" "}
								Świeży kapitał dopłacony z zewnątrz. Zakupy ze sprzedaży innego
								waloru lub dywidend w tym samym miesiącu nie zawyżają słupka.
							</li>
							<li>
								<strong className="text-rose-500">Wypłaty:</strong> Środki
								wypłacone z konta lub gotówka ze sprzedaży nierozdysponowana do
								końca miesiąca.
							</li>
							<li>
								<strong className="text-t-text-primary">
									Zakupy aktywów (w dymku):
								</strong>{" "}
								Łączna wartość wszystkich transakcji kupna — różnica względem
								nowych wpłat to kapitał reinwestowany wewnątrz portfela.
							</li>
							<li className="pt-1 border-t border-t-border-subtle text-t-text-tertiary">
								<strong className="text-t-text-secondary">
									Suma wpłat vs wycena:
								</strong>{" "}
								Suma zlicza wszystkie wpłaty brutto w historii (bez odejmowania
								wypłat i rotacji między miesiącami), dlatego może być wyższa niż
								obecna wartość portfela.
							</li>
						</ul>
					</div>
				)}
			</div>
		</div>
	);

	const footerLegend = (
		<div className="flex flex-wrap items-center gap-4 text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
			{showDeposits && (
				<div className="flex items-center gap-1.5">
					<span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" />
					<span>Wpłaty</span>
				</div>
			)}
			{showWithdrawals && (
				<div className="flex items-center gap-1.5">
					<span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" />
					<span>Wypłaty</span>
				</div>
			)}
		</div>
	);

	// 3. Forward it to ChartCardLayout
	return (
		<ChartCardLayout
			title="Przepływy"
			subtitle={`Miesięczne wpłaty i wypłaty (${currencySymbol})`}
			icon={ArrowUpDown}
			controls={topControls}
			headerExtra={headerBadges}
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
					<BarChart
						data={data}
						margin={{ top: 24, right: 10, left: 0, bottom: 0 }}
						barCategoryGap="15%"
						barGap={4}
					>
						<CartesianGrid
							strokeDasharray="3 3"
							vertical={false}
							stroke="var(--t-border-subtle)"
							strokeOpacity={0.6}
						/>
						<XAxis
							dataKey="month"
							fontSize={10}
							tickLine={false}
							axisLine={false}
							tick={{ fill: "var(--t-text-tertiary)" }}
						/>
						<YAxis
							width={52}
							fontSize={10}
							tickLine={false}
							axisLine={false}
							domain={[
								0,
								(dataMax: number) =>
									dataMax > 0 ? Math.ceil(dataMax * 1.2) : 100,
							]}
							tick={{ fill: "var(--t-text-tertiary)" }}
							tickFormatter={(v: number) =>
								formatCompactAxisTick(convertPLN(v))
							}
						/>
						<Tooltip
							cursor={{ fill: "var(--t-hover)" }}
							content={({ active, payload, label }) => {
								if (!active || !payload || payload.length === 0) return null;
								const row = payload[0].payload as BarChartPoint;

								return (
									<div className="bg-t-bg-panel/95 backdrop-blur-md border border-t-border rounded-xl p-3 shadow-xl text-xs space-y-1.5">
										<p className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-b border-t-border pb-1">
											{label}
										</p>
										{showDeposits && (
											<div className="flex justify-between gap-4 tabular-nums">
												<span className="text-t-text-secondary">
													Nowe wpłaty:
												</span>
												<span className="font-bold text-emerald-500">
													{row.deposits > 0 ? "+" : ""}
													{formatCurrency(convertPLN(row.deposits))}{" "}
													{currencySymbol}
												</span>
											</div>
										)}
										{showWithdrawals && (
											<div className="flex justify-between gap-4 tabular-nums">
												<span className="text-t-text-secondary">Wypłaty:</span>
												<span className="font-bold text-rose-500">
													{row.withdrawals > 0 ? "\u2212" : ""}
													{formatCurrency(convertPLN(row.withdrawals))}{" "}
													{currencySymbol}
												</span>
											</div>
										)}
										{row.purchases > 0 && (
											<div className="flex justify-between gap-4 pt-1 border-t border-t-border-subtle text-[11px] tabular-nums">
												<span className="text-t-text-tertiary">
													Zakupy aktywów:
												</span>
												<span className="font-semibold text-t-text-primary">
													{formatCurrency(convertPLN(row.purchases))}{" "}
													{currencySymbol}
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

						{showAverageLine && (
							<ReferenceLine
								y={averageAmount}
								stroke="var(--t-text-tertiary)"
								strokeDasharray="4 4"
								strokeOpacity={0.8}
								label={{
									position: "insideBottomLeft",
									dy: -4,
									value: averageLabel,
									fill: "var(--t-text-primary)",
									fontSize: 10,
									fontWeight: "bold",
								}}
							/>
						)}
					</BarChart>
				</ResponsiveContainer>
			</div>
		</ChartCardLayout>
	);
}
