"use client";

import {
	Briefcase,
	Filter,
	PieChart,
	Plus,
	Rocket,
	Target,
	TrendingUp,
	Trophy,
} from "lucide-react";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useMemo, useState } from "react";

import { AppHeaderLayout } from "./shared/AppHeaderLayout";
import { FilterBadge } from "./shared/FilterBadge";
import Link from "next/link";
import { ValueCard } from "./shared/ValueCard";
import { cn } from "@/lib/utils";
import { useChartContext } from "./providers/ChartProvider";

interface AlphaHeaderProps {
	assets: any[];
	globalTotalValue: number;
	portfolioId?: string;
}

function formatPct(value: number, digits = 1): string {
	const safe = Math.abs(value) < Math.pow(10, -digits) / 2 ? 0 : value;
	return safe.toFixed(digits).replace(".", ",");
}

export function AlphaHeader({
	assets = [],
	globalTotalValue = 0,
	portfolioId,
}: AlphaHeaderProps) {
	const { currency, convertPLN, selectedIds } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const [filterMode, setFilterMode] = useState<"ALL" | "STOCKS" | "CRYPTO">(
		"ALL",
	);

	const isCrypto = (a: any) => a.category === "CRYPTO";
	const isBooster = (a: any) => a.category === "BOOSTER";

	const allActiveAssets = useMemo(
		() => assets.filter((a) => a.quantity > 0),
		[assets],
	);

	const hasCrypto = allActiveAssets.some(isCrypto);
	const hasStocks = allActiveAssets.some(isBooster);
	const showPills = hasCrypto && hasStocks;
	const effectiveFilterMode = showPills ? filterMode : "ALL";

	const activeAssets = useMemo(() => {
		if (effectiveFilterMode === "CRYPTO")
			return allActiveAssets.filter(isCrypto);
		if (effectiveFilterMode === "STOCKS")
			return allActiveAssets.filter(isBooster);
		return allActiveAssets;
	}, [allActiveAssets, effectiveFilterMode]);

	const alphaTotalValue = activeAssets.reduce(
		(sum, a) => sum + a.currentValue,
		0,
	);
	const alphaTotalInvested = activeAssets.reduce(
		(sum, a) => sum + a.investedCapital,
		0,
	);
	const realAlphaShare =
		globalTotalValue > 0 ? (alphaTotalValue / globalTotalValue) * 100 : 0;
	const alphaRoi =
		alphaTotalInvested > 0
			? ((alphaTotalValue - alphaTotalInvested) / alphaTotalInvested) * 100
			: 0;

	const winRate =
		activeAssets.length > 0
			? (activeAssets.filter((a) => a.currentValue > a.investedCapital).length /
					activeAssets.length) *
				100
			: 0;

	const topPerformer = useMemo(() => {
		if (activeAssets.length === 0) return undefined;
		return [...activeAssets].sort((a, b) => {
			const roiA =
				a.investedCapital > 0
					? (a.currentValue - a.investedCapital) / a.investedCapital
					: 0;
			const roiB =
				b.investedCapital > 0
					? (b.currentValue - b.investedCapital) / b.investedCapital
					: 0;
			return roiB - roiA;
		})[0];
	}, [activeAssets]);

	const topPerformerRoi =
		topPerformer && topPerformer.investedCapital > 0
			? ((topPerformer.currentValue - topPerformer.investedCapital) /
					topPerformer.investedCapital) *
				100
			: 0;

	const shareColor =
		realAlphaShare === 0
			? "text-slate-400"
			: realAlphaShare <= 15
				? "text-emerald-400"
				: realAlphaShare <= 25
					? "text-amber-400"
					: "text-rose-400";

	const activePortfolioId = selectedIds?.find((id) => id !== "ALL");
	const targetPortfolioId =
		portfolioId || activePortfolioId || assets[0]?.portfolioId;

	return (
		<AppHeaderLayout
			breadcrumbs={
				<nav className="text-[10px] sm:text-xs md:text-sm text-slate-400 italic flex items-center gap-1.5">
					Strategia Aktywna /{" "}
					<span className="text-theme-primary font-medium lowercase">
						Alpha
					</span>
				</nav>
			}
			title="Selekcja Alpha"
			description="Skoncentrowane analizy dla kapitału o podwyższonym profilu ryzyka."
			filters={
				(showPills || targetPortfolioId) && (
					<>
						{showPills ? (
							<>
								<span className="sticky left-0 w-max flex items-center gap-1.5 text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-widest shrink-0">
									<Filter className="w-3 h-3 text-theme-primary" /> Podgląd
									wskaźników:
								</span>

								<div className="header-filter-pills">
									<FilterBadge
										id="ALL"
										label="Cały Booster"
										isSelected={effectiveFilterMode === "ALL"}
										onToggle={() => setFilterMode("ALL")}
										className={cn(
											"py-1 px-2.5 text-[9px] sm:text-[10px] font-bold tracking-widest rounded-lg transition-all shrink-0 border",
											effectiveFilterMode === "ALL"
												? "bg-theme-primary text-white border-transparent shadow-sm"
												: "bg-transparent text-slate-300 border-white/20 hover:bg-white/10",
										)}
									/>
									<FilterBadge
										id="STOCKS"
										label="Tylko Akcje"
										isSelected={effectiveFilterMode === "STOCKS"}
										onToggle={() => setFilterMode("STOCKS")}
										className={cn(
											"py-1 px-2.5 text-[9px] sm:text-[10px] font-bold tracking-widest rounded-lg transition-all shrink-0 border",
											effectiveFilterMode === "STOCKS"
												? "bg-theme-primary text-white border-transparent shadow-sm"
												: "bg-transparent text-slate-300 border-white/20 hover:bg-white/10",
										)}
									/>
									<FilterBadge
										id="CRYPTO"
										label="Kryptowaluty"
										isSelected={effectiveFilterMode === "CRYPTO"}
										onToggle={() => setFilterMode("CRYPTO")}
										className={cn(
											"py-1 px-2.5 text-[9px] sm:text-[10px] font-bold tracking-widest rounded-lg transition-all shrink-0 border",
											effectiveFilterMode === "CRYPTO"
												? "bg-theme-primary text-white border-transparent shadow-sm"
												: "bg-transparent text-slate-300 border-white/20 hover:bg-white/10",
										)}
									/>
								</div>
							</>
						) : (
							<span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
								Portfel podwyższonego ryzyka — dodaj nową pozycję Alpha
							</span>
						)}

						{targetPortfolioId && (
							<Link
								href={`/dashboard/${targetPortfolioId}/add-asset?source=alpha`}
								className="inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg border border-dashed border-white/30 bg-white/10 hover:bg-theme-primary hover:text-white hover:border-transparent text-white text-[9px] sm:text-[10px] font-bold uppercase tracking-widest transition-all shrink-0 sm:ml-auto cursor-pointer shadow-xs"
							>
								<Plus className="w-3.5 h-3.5" />
								<span>Nowa teza</span>
							</Link>
						)}
					</>
				)
			}
			mainStatLabel={
				<>
					<Rocket className="w-3.5 h-3.5" />
					<span>
						Wycena (
						{effectiveFilterMode === "ALL"
							? "Całość"
							: effectiveFilterMode === "STOCKS"
								? "Akcje"
								: "Krypto"}
						)
					</span>
				</>
			}
			mainStatValue={formatCurrency(convertPLN(alphaTotalValue))}
			mainStatSuffix={currencySymbol}
			secondaryStats={
				<>
					<ValueCard
						label="Cały Portfel"
						icon={Briefcase}
						className="text-white"
					>
						<div className="flex items-baseline gap-1.5 font-mono tabular-nums">
							<span className="text-xl sm:text-2xl font-bold tracking-tight text-slate-200">
								{formatCurrency(convertPLN(globalTotalValue), 0)}
							</span>
							<span className="text-[10px] sm:text-xs font-bold text-slate-500 uppercase tracking-widest">
								{currencySymbol}
							</span>
						</div>
					</ValueCard>

					<ValueCard
						label="Udział w całości"
						icon={PieChart}
						className="text-white"
					>
						<div className="flex items-baseline gap-1 font-mono tabular-nums">
							<span
								className={cn(
									"text-xl sm:text-2xl font-bold tracking-tight",
									shareColor,
								)}
							>
								{formatPct(realAlphaShare, 2)}
							</span>
							<span className="text-[9px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-widest">
								%
							</span>
						</div>
					</ValueCard>

					<ValueCard
						label="Wynik Alpha (ROI)"
						icon={TrendingUp}
						className="text-white"
					>
						<div className="flex items-baseline gap-1 font-mono tabular-nums">
							<span
								className={cn(
									"text-xl sm:text-2xl font-bold tracking-tight",
									alphaRoi > 0
										? "text-emerald-400"
										: alphaRoi < 0
											? "text-rose-400"
											: "text-slate-300",
								)}
							>
								{alphaRoi > 0 ? "+" : ""}
								{formatPct(alphaRoi, 2)}
							</span>
							<span className="text-[9px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-widest">
								%
							</span>
						</div>
					</ValueCard>

					<ValueCard label="Win Rate" icon={Target} className="text-white">
						<div className="flex items-baseline gap-1 font-mono tabular-nums">
							<span
								className={cn(
									"text-xl sm:text-2xl font-bold tracking-tight",
									activeAssets.length === 0
										? "text-slate-400"
										: winRate >= 50
											? "text-emerald-400"
											: "text-amber-400",
								)}
							>
								{formatPct(winRate, 1)}
							</span>
							<span className="text-[9px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-widest">
								%
							</span>
						</div>
					</ValueCard>

					<ValueCard label="Top Performer" icon={Trophy} className="text-white">
						<div className="flex flex-col items-start justify-center h-full min-w-0">
							<span className="text-[11px] sm:text-sm font-bold tracking-tight text-white uppercase truncate max-w-[110px] sm:max-w-[130px]">
								{topPerformer?.name || "Brak"}
							</span>
							{topPerformer ? (
								<span
									className={cn(
										"text-[9px] sm:text-[10px] font-mono font-bold tabular-nums",
										topPerformerRoi > 0
											? "text-emerald-400"
											: topPerformerRoi < 0
												? "text-rose-400"
												: "text-slate-400",
									)}
								>
									{topPerformerRoi > 0 ? "+" : ""}
									{formatPct(topPerformerRoi, 1)}%
								</span>
							) : (
								<span className="text-[9px] sm:text-[10px] font-mono font-bold text-slate-500">
									—
								</span>
							)}
						</div>
					</ValueCard>
				</>
			}
		/>
	);
}
