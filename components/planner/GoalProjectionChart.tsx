"use client";

import {
	CartesianGrid,
	ComposedChart,
	Line,
	ReferenceLine,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import React, { useEffect, useMemo, useState } from "react";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";

import AccordionInfo from "../shared/AccordionInfo";
import { ChartContainer } from "../shared/ChartContainer";
import { Input } from "@/components/ui/input";
import { useChartContext } from "../providers/ChartProvider";

export interface PortfolioSim {
	id: string;
	name: string;
	currentValue: number;
	targetValue: number;
	monthlyDeposit: number;
}

interface GoalProjectionChartProps {
	portfolios: PortfolioSim[];
}

interface ProjectionPoint {
	name: string;
	yearIndex: number;
	baselineValue: number;
	baselineCapital: number;
	customValue: number;
	customCapital: number;
}

interface CustomTooltipProps {
	active?: boolean;
	payload?: Array<{
		color?: string;
		name?: string;
		value?: number;
	}>;
	label?: string;
}

// Format years using Polish grammar rules
function formatYearsPl(years: number): string {
	if (Number.isInteger(years)) {
		if (years === 1) return "1 rok";
		const mod10 = years % 10;
		const mod100 = years % 100;
		if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) {
			return `${years} lata`;
		}
		return `${years} lat`;
	}
	return `${years.toFixed(1).replace(".", ",")} roku`;
}

// Projection generator supporting both database goal and custom sandbox milestone
function generateComparisonProjection(
	portfolios: PortfolioSim[],
	annualRate: number,
	extraMonthlyDeposit: number,
	customTargetValue: number,
) {
	const monthlyRate = annualRate / 12;
	const realDatabaseTarget = portfolios.reduce(
		(sum, p) => sum + p.targetValue,
		0,
	);
	const effectiveCustomTarget =
		customTargetValue > 0 ? customTargetValue : realDatabaseTarget;
	const initialBalance = portfolios.reduce((sum, p) => sum + p.currentValue, 0);

	if (
		initialBalance >= realDatabaseTarget &&
		initialBalance >= effectiveCustomTarget
	) {
		return {
			data: [
				{
					name: "Start",
					yearIndex: 0,
					baselineValue: Math.round(initialBalance),
					baselineCapital: Math.round(initialBalance),
					customValue: Math.round(initialBalance),
					customCapital: Math.round(initialBalance),
				},
				{
					name: "CEL",
					yearIndex: 1,
					baselineValue: Math.round(initialBalance),
					baselineCapital: Math.round(initialBalance),
					customValue: Math.round(initialBalance),
					customCapital: Math.round(initialBalance),
				},
			],
			baseline: {
				years: 0,
				totalValue: initialBalance,
				totalCapital: initialBalance,
				isUnreachable: false,
			},
			custom: {
				years: 0,
				totalValue: initialBalance,
				totalCapital: initialBalance,
				isUnreachable: false,
			},
			realDatabaseTarget,
			effectiveCustomTarget,
		};
	}

	// 1. Baseline simulation up to real database target
	const baseState = portfolios.map((p) => ({
		balance: p.currentValue,
		capital: p.currentValue,
		deposit: p.monthlyDeposit,
	}));
	let baseMonths = 0;
	let baseBalance = initialBalance;
	while (baseBalance < realDatabaseTarget && baseMonths < 360) {
		baseBalance = 0;
		baseState.forEach((s) => {
			s.balance = s.balance * (1 + monthlyRate) + s.deposit;
			s.capital += s.deposit;
			baseBalance += s.balance;
		});
		baseMonths++;
	}
	const baselineYears = Number((baseMonths / 12).toFixed(1));
	const baseFinalVal = baseState.reduce((sum, s) => sum + s.balance, 0);
	const baseFinalCap = baseState.reduce((sum, s) => sum + s.capital, 0);

	// 2. Optimized simulation with extra deposit up to custom target
	const customState = portfolios.map((p) => ({
		balance: p.currentValue,
		capital: p.currentValue,
		deposit:
			p.monthlyDeposit +
			(portfolios.length > 0 ? extraMonthlyDeposit / portfolios.length : 0),
	}));
	let customMonths = 0;
	let customBalance = initialBalance;
	while (customBalance < effectiveCustomTarget && customMonths < 360) {
		customBalance = 0;
		customState.forEach((s) => {
			s.balance = s.balance * (1 + monthlyRate) + s.deposit;
			s.capital += s.deposit;
			customBalance += s.balance;
		});
		customMonths++;
	}
	const customYears = Number((customMonths / 12).toFixed(1));
	const customFinalVal = customState.reduce((sum, s) => sum + s.balance, 0);
	const customFinalCap = customState.reduce((sum, s) => sum + s.capital, 0);

	const targetReachedMonths = Math.max(baseMonths, customMonths);
	const chartMonths = Math.min(360, Math.max(24, targetReachedMonths + 6));

	const baseSimState = portfolios.map((p) => ({
		balance: p.currentValue,
		capital: p.currentValue,
		deposit: p.monthlyDeposit,
	}));
	const customSimState = portfolios.map((p) => ({
		balance: p.currentValue,
		capital: p.currentValue,
		deposit:
			p.monthlyDeposit +
			(portfolios.length > 0 ? extraMonthlyDeposit / portfolios.length : 0),
	}));

	const pointsMap: Record<number, ProjectionPoint> = {
		0: {
			name: "Start",
			yearIndex: 0,
			baselineValue: Math.round(initialBalance),
			baselineCapital: Math.round(initialBalance),
			customValue: Math.round(initialBalance),
			customCapital: Math.round(initialBalance),
		},
	};

	// Track portfolio-wide completion flags outside per-portfolio iteration
	let baseReached = initialBalance >= realDatabaseTarget;
	let customReached = initialBalance >= effectiveCustomTarget;

	for (let m = 1; m <= chartMonths; m++) {
		let bVal = 0;
		let bCap = 0;
		baseSimState.forEach((s) => {
			if (!baseReached) {
				s.balance = s.balance * (1 + monthlyRate) + s.deposit;
				s.capital += s.deposit;
			}
			bVal += s.balance;
			bCap += s.capital;
		});
		if (bVal >= realDatabaseTarget) baseReached = true;

		let cVal = 0;
		let cCap = 0;
		customSimState.forEach((s) => {
			if (!customReached) {
				s.balance = s.balance * (1 + monthlyRate) + s.deposit;
				s.capital += s.deposit;
			}
			cVal += s.balance;
			cCap += s.capital;
		});
		if (cVal >= effectiveCustomTarget) customReached = true;

		if (m % 12 === 0 || m === chartMonths) {
			const yearIdx = Number((m / 12).toFixed(1));
			const isFinal = m === chartMonths;
			pointsMap[yearIdx] = {
				name: isFinal ? "CEL" : `Rok ${Math.ceil(yearIdx)}`,
				yearIndex: yearIdx,
				baselineValue: Math.round(bVal),
				baselineCapital: Math.round(bCap),
				customValue: Math.round(cVal),
				customCapital: Math.round(cCap),
			};
		}
	}

	const sortedData = Object.values(pointsMap).sort(
		(a, b) => a.yearIndex - b.yearIndex,
	);

	return {
		data: sortedData,
		baseline: {
			years: baselineYears,
			totalValue: baseFinalVal,
			totalCapital: baseFinalCap,
			isUnreachable: baseMonths >= 360,
		},
		custom: {
			years: customYears,
			totalValue: customFinalVal,
			totalCapital: customFinalCap,
			isUnreachable: customMonths >= 360,
		},
		realDatabaseTarget,
		effectiveCustomTarget,
	};
}

const CustomTooltip = ({ active, payload, label }: CustomTooltipProps) => {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	if (active && payload && payload.length) {
		return (
			<div className="bg-t-bg-panel border border-t-border rounded-xl p-3 shadow-xl min-w-[230px]">
				<p className="text-[10px] text-t-text-tertiary font-bold uppercase tracking-widest mb-2 border-b border-t-border-subtle pb-2">
					{label}
				</p>
				<div className="space-y-2">
					{payload.map((entry, index) => (
						<div
							key={index}
							className="flex justify-between items-center gap-4 text-xs font-bold"
						>
							<div className="flex items-center gap-1.5 text-t-text-secondary">
								<div
									className="w-2.5 h-2.5 rounded-full shrink-0"
									style={{ backgroundColor: entry.color }}
								/>
								<span>{entry.name}</span>
							</div>
							<span className="font-mono tabular-nums text-t-text-primary shrink-0">
								{formatCurrency(convertPLN(Number(entry.value || 0)))}{" "}
								{currencySymbol}
							</span>
						</div>
					))}
				</div>
			</div>
		);
	}
	return null;
};

export function GoalProjectionChart({
	portfolios = [],
}: GoalProjectionChartProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const initialDbTarget = useMemo(
		() => portfolios.reduce((sum, p) => sum + p.targetValue, 0),
		[portfolios],
	);

	// Keep sandbox inputs anchored in PLN to avoid currency rounding drift while typing
	const [annualRate, setAnnualRate] = useState<number>(0.07);
	const [extraDeposit, setExtraDeposit] = useState<number>(500);
	const [customTarget, setCustomTarget] = useState<number>(initialDbTarget);

	useEffect(() => {
		setCustomTarget(initialDbTarget);
	}, [initialDbTarget]);

	const { data, baseline, custom, realDatabaseTarget, effectiveCustomTarget } =
		useMemo(
			() =>
				generateComparisonProjection(
					portfolios,
					annualRate,
					extraDeposit,
					customTarget,
				),
			[portfolios, annualRate, extraDeposit, customTarget],
		);

	if (portfolios.length === 0) {
		return (
			<div className="flex items-center justify-center rounded-2xl border border-dashed border-t-border py-16 text-sm text-t-text-tertiary">
				Brak portfeli do symulacji dla wybranego zakresu.
			</div>
		);
	}

	const timeDiff = Number((baseline.years - custom.years).toFixed(1));
	const targetsAreClose =
		Math.max(realDatabaseTarget, effectiveCustomTarget) > 0 &&
		Math.abs(effectiveCustomTarget - realDatabaseTarget) /
			Math.max(realDatabaseTarget, effectiveCustomTarget) <
			0.1;

	const optimizedSeriesName =
		extraDeposit > 0
			? `Zoptymalizowany (+${formatCurrency(convertPLN(extraDeposit), 0)} ${currencySymbol}/msc)`
			: "Zoptymalizowany";

	return (
		<div className="space-y-5 flex flex-col">
			{/* Top sandbox controls */}
			<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 bg-black/5 dark:bg-white/5 p-4 rounded-2xl border border-t-border-subtle">
				{/* Horizon KPI */}
				<div>
					<span className="text-[10px] font-bold text-t-text-tertiary uppercase tracking-wider block mb-1">
						Czas do celu (własny)
					</span>
					<div className="flex items-baseline flex-wrap gap-2">
						<span className="text-2xl font-black text-theme-primary tabular-nums tracking-tight">
							{custom.isUnreachable
								? "30+ lat"
								: custom.years === 0
									? "Osiągnięto!"
									: formatYearsPl(custom.years)}
						</span>
						{!custom.isUnreachable && timeDiff > 0 && (
							<span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md tabular-nums">
								{baseline.isUnreachable ? ">" : "-"} {formatYearsPl(timeDiff)}{" "}
								szybciej
							</span>
						)}
					</div>
					<span className="text-[11px] text-t-text-secondary mt-1 block tabular-nums">
						Cel z bazy:{" "}
						<strong className="text-t-text-primary">
							{baseline.isUnreachable
								? "30+ lat"
								: baseline.years === 0
									? "osiągnięty"
									: formatYearsPl(baseline.years)}
						</strong>{" "}
						({formatCurrency(convertPLN(realDatabaseTarget), 0)}{" "}
						{currencySymbol})
					</span>
				</div>

				{/* Custom target input (PLN base) */}
				<div>
					<span className="text-[10px] font-bold text-t-text-tertiary uppercase tracking-wider block mb-1">
						Własny cel (symulacja)
					</span>
					<div className="relative">
						<Input
							type="number"
							min={0}
							value={customTarget === 0 ? "" : customTarget}
							onChange={(e) =>
								setCustomTarget(Math.max(0, Number(e.target.value) || 0))
							}
							className="h-9 font-mono font-bold text-sm bg-t-bg-base border-t-border-subtle pr-12 tabular-nums"
							placeholder="Wpisz cel"
						/>
						<span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-t-text-tertiary font-bold">
							PLN
						</span>
					</div>
					<span className="text-[10px] text-t-text-secondary mt-1 block tabular-nums">
						{currency !== "PLN" && effectiveCustomTarget > 0
							? `≈ ${formatCurrency(convertPLN(effectiveCustomTarget), 0)} ${currencySymbol}`
							: "Testuj różne kwoty na żywo"}
					</span>
				</div>

				{/* Extra monthly deposit (PLN base) */}
				<div>
					<span className="text-[10px] font-bold text-t-text-tertiary uppercase tracking-wider block mb-1">
						+ Wpłata miesięczna
					</span>
					<div className="relative">
						<Input
							type="number"
							min={0}
							value={extraDeposit === 0 ? "" : extraDeposit}
							onChange={(e) =>
								setExtraDeposit(Math.max(0, Number(e.target.value) || 0))
							}
							className="h-9 font-mono font-bold text-sm bg-t-bg-base border-t-border-subtle pr-12 tabular-nums"
							placeholder="0"
						/>
						<span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-t-text-tertiary font-bold">
							PLN
						</span>
					</div>
					<span className="text-[10px] text-t-text-secondary mt-1 block tabular-nums">
						{currency !== "PLN" && extraDeposit > 0
							? `≈ +${formatCurrency(convertPLN(extraDeposit), 0)} ${currencySymbol}/msc`
							: "Łączy się z planem bazowym"}
					</span>
				</div>

				{/* Annual return rate switcher */}
				<div>
					<span className="text-[10px] font-bold text-t-text-tertiary uppercase tracking-wider block mb-1">
						Stopa zwrotu
					</span>
					<div className="flex items-center gap-1 bg-t-bg-base p-1 rounded-xl border border-t-border-subtle h-9">
						{[0.04, 0.07, 0.1].map((rate) => {
							const isSelected = annualRate === rate;
							return (
								<button
									key={rate}
									type="button"
									aria-pressed={isSelected}
									onClick={() => setAnnualRate(rate)}
									className={`flex-1 h-full rounded-lg text-xs font-bold transition-all cursor-pointer tabular-nums ${
										isSelected
											? "bg-theme-primary text-white shadow-sm"
											: "text-t-text-secondary hover:text-t-text-primary"
									}`}
								>
									{(rate * 100).toFixed(0)}%
								</button>
							);
						})}
					</div>
					<span className="text-[10px] text-t-text-secondary mt-1 block">
						Składnik roczny
					</span>
				</div>
			</div>

			{/* Compact series legend */}
			<div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[10px] font-bold uppercase tracking-widest text-t-text-secondary px-1">
				<span className="inline-flex items-center gap-2">
					<span className="w-4 h-0 border-t-2 border-dashed border-slate-400" />
					Plan bazowy
				</span>
				<span className="inline-flex items-center gap-2">
					<span className="w-4 h-0.5 bg-emerald-500 rounded-full" />
					{optimizedSeriesName}
				</span>
				<span className="inline-flex items-center gap-2">
					<span className="w-4 h-0 border-t-2 border-dotted border-blue-500" />
					Wpłacony kapitał
				</span>
			</div>

			{/* Chart canvas with explicit responsive height */}
			<div className="w-full h-[320px] sm:h-[380px] lg:h-[420px]">
				<ChartContainer className="h-full min-h-0 w-full">
					<ResponsiveContainer width="100%" height="100%">
						<ComposedChart
							data={data}
							margin={{ top: 24, right: 16, left: 8, bottom: 4 }}
						>
							<CartesianGrid
								strokeDasharray="3 3"
								vertical={false}
								stroke="#94a3b8"
								strokeOpacity={0.15}
							/>
							<XAxis
								dataKey="name"
								fontSize={10}
								tickLine={false}
								axisLine={false}
								tick={{ fill: "#64748b", fontWeight: 600 }}
								dy={8}
							/>
							{/* Keep both goal reference lines visible even when 30y horizon stops short */}
							<YAxis
								hide
								domain={[
									0,
									(dataMax: number) =>
										Math.max(
											dataMax,
											realDatabaseTarget,
											effectiveCustomTarget,
										) * 1.12,
								]}
							/>

							<Tooltip
								content={<CustomTooltip />}
								cursor={{
									stroke: "#94a3b8",
									strokeWidth: 1,
									strokeDasharray: "3 3",
									opacity: 0.5,
								}}
							/>

							<ReferenceLine
								y={realDatabaseTarget}
								stroke="#3b82f6"
								strokeDasharray="4 4"
								strokeOpacity={0.8}
								label={{
									position: targetsAreClose
										? "insideBottomRight"
										: "insideTopRight",
									value: `CEL Z BAZY: ${formatCurrency(convertPLN(realDatabaseTarget), 0)} ${currencySymbol}`,
									fill: "#3b82f6",
									fontSize: 10,
									fontWeight: "900",
								}}
							/>

							{effectiveCustomTarget !== realDatabaseTarget && (
								<ReferenceLine
									y={effectiveCustomTarget}
									stroke="#8b5cf6"
									strokeDasharray="3 3"
									strokeOpacity={0.9}
									label={{
										position: "insideTopRight",
										value: `WŁASNY CEL: ${formatCurrency(convertPLN(effectiveCustomTarget), 0)} ${currencySymbol}`,
										fill: "#8b5cf6",
										fontSize: 10,
										fontWeight: "900",
									}}
								/>
							)}

							<Line
								type="monotone"
								dataKey="baselineValue"
								name="Plan bazowy"
								stroke="#94a3b8"
								strokeWidth={2}
								strokeDasharray="4 4"
								dot={false}
							/>

							<Line
								type="monotone"
								dataKey="customValue"
								name={optimizedSeriesName}
								stroke="#10b981"
								strokeWidth={3}
								dot={false}
							/>

							<Line
								type="monotone"
								dataKey="customCapital"
								name="Faktycznie wpłacony kapitał"
								stroke="#3b82f6"
								strokeWidth={1.5}
								strokeDasharray="2 2"
								dot={false}
							/>
						</ComposedChart>
					</ResponsiveContainer>
				</ChartContainer>
			</div>

			<AccordionInfo des="Wizualizacja pozwala na zestawienie oficjalnego celu finansowego pobranego bezpośrednio z bazy danych portfela z Twoimi własnymi, eksperymentalnymi założeniami w trybie piaskownicy (sandbox). Kwoty symulacji podajesz w PLN, a wartości na wykresie i podpowiedziach przeliczają się automatycznie na wybraną walutę globalną." />
		</div>
	);
}
