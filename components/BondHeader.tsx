"use client";

import {
	Banknote,
	ChevronLeft,
	Filter,
	History,
	Plus,
	ShieldCheck,
	TrendingDown,
	TrendingUp,
} from "lucide-react";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useCallback, useMemo, useState } from "react";

import { AppHeaderLayout } from "./shared/AppHeaderLayout";
import { FilterBadge } from "./shared/FilterBadge";
import Link from "next/link";
import { ValueCard } from "./shared/ValueCard";
import { cn } from "@/lib/utils";
import { useChartContext } from "./providers/ChartProvider";
import { useParams } from "next/navigation";

export interface BondHeaderBond {
	id?: string;
	ticker?: string | null;
	portfolioId?: string;
	currentValue?: number | null;
	investedCapital?: number | null;
	quantity?: number | null;
}

interface BondHeaderProps {
	title: string;
	portfolioId?: string;
	portfolioName?: string;
	customBreadcrumbs?: React.ReactNode;
	backHref?: string;
	bonds?: BondHeaderBond[];
}

// Helper to extract base bond prefix (e.g., EDO0635_2025-06-01 -> EDO)
const getBaseTicker = (ticker?: string | null): string => {
	if (!ticker) return "INNE";
	const clean = ticker.split("_")[0].trim().toUpperCase();
	return clean.match(/^[A-Z]+/)?.[0] || "INNE";
};

const getSeriesCode = (ticker?: string | null, fallbackId?: string): string => {
	const clean = (ticker ?? "").split("_")[0].trim().toUpperCase();
	return clean || fallbackId || "INNE";
};

const getSeriesUnitLabel = (count: number): string => {
	if (count === 1) return "seria";
	const mod10 = count % 10;
	const mod100 = count % 100;
	if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) {
		return "serie";
	}
	return "serii";
};

export function BondHeader({
	title,
	portfolioId,
	portfolioName,
	customBreadcrumbs,
	backHref,
	bonds = [],
}: BondHeaderProps) {
	const { currency, convertPLN, selectedIds } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);
	const params = useParams();

	const [selectedTypes, setSelectedTypes] = useState<string[]>(["ALL"]);

	const availableTypes = useMemo(() => {
		const types = new Set(
			bonds.map((b) => getBaseTicker(b.ticker)).filter(Boolean),
		);
		return Array.from(types);
	}, [bonds]);

	const toggleType = useCallback((ticker: string) => {
		setSelectedTypes((prev) => {
			if (ticker === "ALL") return ["ALL"];
			const next = prev.filter((c) => c !== "ALL");
			if (next.includes(ticker)) {
				const filtered = next.filter((c) => c !== ticker);
				return filtered.length === 0 ? ["ALL"] : filtered;
			}
			return [...next, ticker];
		});
	}, []);

	// Always calculate dynamically from the clean array
	const dynamicStats = useMemo(() => {
		const filteredBonds = selectedTypes.includes("ALL")
			? bonds
			: bonds.filter((b) => selectedTypes.includes(getBaseTicker(b.ticker)));

		const currentVal = filteredBonds.reduce(
			(sum, b) => sum + Number(b.currentValue || 0),
			0,
		);
		const invested = filteredBonds.reduce(
			(sum, b) => sum + Number(b.investedCapital || 0),
			0,
		);
		const prof = currentVal - invested;
		const seriesCount = new Set(
			filteredBonds.map((b) => getSeriesCode(b.ticker, b.id)),
		).size;
		const unitsCount = filteredBonds.reduce(
			(sum, b) => sum + Number(b.quantity || 0),
			0,
		);

		return {
			currentValue: currentVal,
			totalInvested: invested,
			profit: prof,
			seriesCount,
			unitsCount,
		};
	}, [selectedTypes, bonds]);

	const convertedProfit = convertPLN(dynamicStats.profit);
	const roundedProfit = Math.abs(convertedProfit) < 0.005 ? 0 : convertedProfit;
	const isProfitNegative = roundedProfit < 0;
	const isProfitPositive = roundedProfit > 0;
	const profitSign = isProfitPositive ? "+" : isProfitNegative ? "\u2212" : "";
	const formattedProfit = `${profitSign}${formatCurrency(Math.abs(roundedProfit))}`;

	// Resolve target portfolio ID from props, dynamic route params, bond items, or chart context
	const routePortfolioId =
		typeof params?.id === "string"
			? params.id
			: typeof params?.portfolioId === "string"
				? params.portfolioId
				: undefined;
	const activeContextId = selectedIds?.find((id) => id !== "ALL");
	const targetPortfolioId =
		portfolioId || routePortfolioId || bonds[0]?.portfolioId || activeContextId;

	return (
		<AppHeaderLayout
			breadcrumbs={
				customBreadcrumbs || (
					<nav className="flex items-center gap-1.5 text-[10px] sm:text-xs md:text-sm text-slate-400 italic">
						{backHref && (
							<Link
								href={backHref}
								className="inline-flex items-center transition-opacity text-theme-primary hover:opacity-80 cursor-pointer font-medium mr-1"
							>
								<ChevronLeft className="h-4 w-4" />
								<span>Wróć</span>
							</Link>
						)}
						{!backHref && <span>Analiza Obligacji</span>}
						<span className="text-slate-500">/</span>
						<span className="text-theme-primary font-medium lowercase">
							{portfolioName}
						</span>
					</nav>
				)
			}
			title={title}
			description={
				<span className="flex items-center gap-1.5">
					<ShieldCheck className="h-3.5 w-3.5 text-theme-primary" />
					<span>Bezpieczny kapitał i ochrona przed inflacją.</span>
				</span>
			}
			filters={
				(availableTypes.length > 0 || targetPortfolioId) && (
					<>
						{availableTypes.length > 0 ? (
							<>
								<span className="sticky left-0 w-max flex items-center gap-1.5 text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-widest shrink-0">
									<Filter className="w-3 h-3 text-theme-primary" /> Typ
									Obligacji:
								</span>

								<div className="header-filter-pills">
									<FilterBadge
										id="ALL"
										label="Wszystkie"
										isSelected={selectedTypes.includes("ALL")}
										onToggle={toggleType}
										className={cn(
											"py-1 px-2.5 text-[9px] sm:text-[10px] font-bold tracking-widest rounded-lg transition-all shrink-0 border",
											selectedTypes.includes("ALL")
												? "bg-theme-primary text-white border-transparent shadow-sm"
												: "bg-transparent text-slate-300 border-white/20 hover:bg-white/10",
										)}
									/>
									{availableTypes.map((ticker) => {
										const isSelected = selectedTypes.includes(ticker);
										return (
											<FilterBadge
												key={ticker}
												id={ticker}
												label={ticker}
												isSelected={isSelected}
												onToggle={toggleType}
												className={cn(
													"py-1 px-2.5 text-[9px] sm:text-[10px] font-bold tracking-widest rounded-lg transition-all shrink-0 border",
													isSelected
														? "bg-theme-soft text-theme-primary border-theme-border shadow-sm"
														: "bg-transparent text-slate-300 border-white/20 hover:bg-white/10",
												)}
											/>
										);
									})}
								</div>
							</>
						) : (
							<span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
								Brak aktywnych serii — dodaj lub zaimportuj obligacje
							</span>
						)}

						{/* Primary creation CTA aligned to the right edge of the filter bar */}
						{targetPortfolioId && (
							<Link
								href={`/dashboard/${targetPortfolioId}/add-asset?cat=BONDS&source=bonds`}
								className="inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg border border-dashed border-white/30 bg-white/10 hover:bg-theme-primary hover:text-white hover:border-transparent text-white text-[9px] sm:text-[10px] font-bold uppercase tracking-widest transition-all shrink-0 sm:ml-auto cursor-pointer shadow-xs"
							>
								<Plus className="w-3.5 h-3.5" />
								<span>Nowa seria</span>
							</Link>
						)}
					</>
				)
			}
			mainStatLabel={
				<>
					<Banknote className="w-3.5 h-3.5" />
					<span>
						Wycena (
						{selectedTypes.includes("ALL")
							? "Całość"
							: selectedTypes.join(", ")}
						)
					</span>
				</>
			}
			mainStatValue={formatCurrency(convertPLN(dynamicStats.currentValue))}
			mainStatSuffix={currencySymbol}
			secondaryStats={
				<>
					<ValueCard
						label="Wkład własny"
						icon={ShieldCheck}
						className="text-white"
					>
						<div className="flex items-baseline gap-1.5 font-mono">
							<span className="text-xl sm:text-2xl font-bold tracking-tight text-slate-200">
								{formatCurrency(convertPLN(dynamicStats.totalInvested))}
							</span>
							<span className="text-[9px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-widest">
								{currencySymbol}
							</span>
						</div>
					</ValueCard>

					<ValueCard
						label="Zysk (Odsetki)"
						icon={isProfitNegative ? TrendingDown : TrendingUp}
						className="text-white"
					>
						<div className="flex items-baseline gap-1.5 font-mono">
							<span
								className={cn(
									"text-xl sm:text-2xl font-bold tracking-tight",
									isProfitPositive &&
										"text-emerald-400 drop-shadow-[0_0_8px_rgba(16,185,129,0.4)]",
									isProfitNegative &&
										"text-rose-400 drop-shadow-[0_0_8px_rgba(244,63,94,0.4)]",
									!isProfitPositive && !isProfitNegative && "text-slate-200",
								)}
							>
								{formattedProfit}
							</span>
							<span className="text-[9px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-widest">
								{currencySymbol}
							</span>
						</div>
					</ValueCard>

					<ValueCard
						label="Aktywne serie"
						icon={History}
						className="text-white"
					>
						<div className="flex items-baseline gap-1.5 font-mono">
							<span className="text-xl sm:text-2xl font-bold tracking-tight text-white">
								{dynamicStats.seriesCount}
							</span>
							<span className="text-[9px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-widest">
								{getSeriesUnitLabel(dynamicStats.seriesCount)}
							</span>
							{dynamicStats.unitsCount > 0 && (
								<span className="text-[10px] font-bold text-slate-400 ml-1">
									· {dynamicStats.unitsCount.toLocaleString("pl-PL")} szt.
								</span>
							)}
						</div>
					</ValueCard>
				</>
			}
		/>
	);
}
