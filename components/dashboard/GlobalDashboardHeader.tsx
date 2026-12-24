"use client";

import { Container, Plus, Wallet2 } from "lucide-react";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useState, useSyncExternalStore } from "react";

import { AnimatedStat } from "../shared/AnimatedStat";
import { AppHeaderLayout } from "../shared/AppHeaderLayout";
import Cookies from "js-cookie";
import { FilterBadge } from "../shared/FilterBadge";
import { HeroSparkline } from "../shared/HeroSparkline";
import Link from "next/link";
import { ValueCard } from "../shared/ValueCard";
import { cn } from "@/lib/utils";
import { useChartContext } from "../providers/ChartProvider";

type MinimalPortfolio = {
	id: string;
	name: string;
	colorTheme?: string;
};

interface GlobalDashboardHeaderProps {
	portfolios: MinimalPortfolio[];
	selectedIds: string[];
	togglePortfolio: (id: string) => void;
	totalCurrent: number;
	totalInvested: number;
	totalPnL: number;
	totalPnLPct: number;
	sparklineData?: number[];
}

const emptySubscribe = () => () => {};

export function GlobalDashboardHeader({
	portfolios,
	selectedIds,
	togglePortfolio,
	totalCurrent,
	totalInvested,
	totalPnL,
	totalPnLPct,
	sparklineData,
}: GlobalDashboardHeaderProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const [selectedCookieId, setSelectedCookieId] = useState<string | null>(null);

	// Read persisted portfolio cookie safely across SSR and client hydration without useEffect
	const persistedCookieId = useSyncExternalStore(
		emptySubscribe,
		() => Cookies.get("selectedPortfolioId") || null,
		() => null,
	);

	const activeCookieId = selectedCookieId ?? persistedCookieId;

	// Sync cookie whenever user selects a specific portfolio pill in the overview header
	const handleToggleWithCookie = (id: string) => {
		if (id !== "ALL") {
			Cookies.set("selectedPortfolioId", id, { expires: 30, path: "/" });
			setSelectedCookieId(id);
		}
		togglePortfolio(id);
	};

	// Resolve active scope label for breadcrumbs
	const activeScopeLabel = selectedIds.includes("ALL")
		? "wszystkie portfele"
		: selectedIds.length === 1
			? portfolios.find((p) => p.id === selectedIds[0])?.name ||
				"wybrany portfel"
			: `wybrane (${selectedIds.length})`;

	// Prioritize the most recently clicked pill, then the persisted cookie portfolio, then fallback
	const nonAllSelected = selectedIds.filter((id) => id !== "ALL");
	const validCookieId = portfolios.some((p) => p.id === activeCookieId)
		? activeCookieId
		: null;

	const targetPortfolioId =
		nonAllSelected[nonAllSelected.length - 1] ||
		validCookieId ||
		portfolios[0]?.id;

	// Pre-build single strings so AnimatedStat can parse and animate them cleanly
	const formattedPnL = `${totalPnL > 0 ? "+" : ""}${formatCurrency(convertPLN(totalPnL))}`;
	const formattedPnLPct = `${totalPnLPct > 0 ? "+" : ""}${totalPnLPct.toFixed(2)}%`;

	return (
		<AppHeaderLayout
			breadcrumbs={
				<nav className="text-[10px] sm:text-xs md:text-sm text-slate-400 italic flex items-center gap-1.5">
					Przegląd Inwestycji /{" "}
					<span className="text-theme-primary font-medium lowercase">
						{activeScopeLabel}
					</span>
				</nav>
			}
			title="Przegląd Inwestycji"
			description="Holistyczne spojrzenie na wszystkie Twoje strategie."
			// actions={
			// 	targetPortfolioId && (
			// 		<Link
			// 			href={`/dashboard/${targetPortfolioId}/settings?from=overview`}
			// 			className="group flex items-center gap-2 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl transition-all duration-300 shadow-sm border bg-white/5 hover:bg-white/10 border-white/15 text-slate-300 hover:text-white"
			// 		>
			// 			<Wrench className="w-4 h-4 text-slate-400 group-hover:text-white transition-colors" />
			// 			<span className="hidden sm:inline text-[10px] sm:text-xs font-bold uppercase tracking-widest">
			// 				Zarządzanie
			// 			</span>
			// 		</Link>
			// 	)
			// }
			// actions={
			// 	sparklineData && sparklineData.length >= 2 ? (
			// 		<HeroSparkline
			// 			data={sparklineData}
			// 			positive={totalPnL >= 0}
			// 			className="hidden md:block"
			// 		/>
			// 	) : undefined
			// }
			// actions={
			// 	sparklineData && sparklineData.length >= 2 ? (
			// 		<div className="hidden md:flex items-center px-3 py-2 rounded-xl border border-white/15 backdrop-blur-sm shadow-sm">
			// 			<HeroSparkline
			// 				data={sparklineData}
			// 				className="h-12 w-48 lg:h-14 lg:w-56"
			// 			/>
			// 		</div>
			// 	) : undefined
			// }
			actions={
				sparklineData && sparklineData.length >= 2 ? (
					<div className="hidden md:flex flex-col gap-1 px-3 py-2 rounded-xl backdrop-blur-xs  border border-white/15 ">
						{/* <span className="text-[9px] font-bold uppercase tracking-widest text-slate-400">
							Trend
						</span> */}
						<HeroSparkline
							data={sparklineData}
							className="h-10 w-40 lg:h-16 lg:w-64"
						/>
					</div>
				) : undefined
			}
			filters={
				portfolios.length > 0 && (
					<>
						<span className="sticky left-0 w-max flex items-center gap-1.5 text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-widest shrink-0">
							<Wallet2 className="w-3 h-3 text-theme-primary" /> Analiza dla:
						</span>

						<div className="flex gap-1.5 sm:gap-2 flex-nowrap sm:flex-wrap pb-1 sm:pb-0 w-max sm:flex-1 min-w-0">
							<FilterBadge
								id="ALL"
								label="Wszystkie Portfele"
								isSelected={selectedIds.includes("ALL")}
								onToggle={handleToggleWithCookie}
								className={cn(
									"py-1 px-2.5 text-[9px] sm:text-[10px] font-bold tracking-widest rounded-lg transition-all shrink-0 border",
									selectedIds.includes("ALL")
										? "bg-theme-primary text-white border-transparent shadow-sm"
										: "bg-transparent text-slate-300 border-white/20 hover:bg-white/10",
								)}
							/>
							{portfolios.map((p) => {
								const isSelected = selectedIds.includes(p.id);
								return (
									<FilterBadge
										key={p.id}
										id={p.id}
										label={p.name}
										isSelected={isSelected}
										onToggle={handleToggleWithCookie}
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

						{/* Primary creation CTA aligned to the right edge of the filter bar */}
						{targetPortfolioId && (
							<Link
								href={`/dashboard/${targetPortfolioId}/add-asset?source=overview`}
								className="inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg border border-dashed border-theme-border bg-theme-soft/70 hover:bg-theme-primary hover:text-white hover:border-transparent text-theme-primary text-[9px] sm:text-[10px] font-bold uppercase tracking-widest transition-all shrink-0 sm:ml-auto cursor-pointer shadow-xs"
							>
								<Plus className="w-3.5 h-3.5" />
								<span>Nowe aktywo</span>
							</Link>
						)}
					</>
				)
			}
			mainStatLabel={
				<>
					<Wallet2 className="w-3.5 h-3.5" />
					<span>
						{selectedIds.includes("ALL")
							? "Wartość Całkowita"
							: "Wartość Zaznaczonych"}
					</span>
				</>
			}
			mainStatValue={formatCurrency(convertPLN(totalCurrent))}
			mainStatSuffix={currencySymbol}
			secondaryStats={
				<>
					{/* Card 1: Invested capital (ValueCard converts PLN and swaps suffix to symbol) */}
					<ValueCard
						label="Zainwestowany kapitał"
						icon={Container}
						value={totalInvested}
						formatString
						suffix="PLN"
						sensitive
						animationKey="app-header-invested"
						maskText="••• •••,••"
					/>

					{/* Card 2: Total P&L */}
					<ValueCard label="Całkowity Wynik (P&L)">
						<div className="flex items-center gap-2 font-mono num">
							<span
								data-sensitive-tone="text"
								className={cn(
									"text-lg sm:text-xl font-bold tracking-tight transition-colors",
									totalPnL > 0
										? "text-emerald-400 drop-shadow-[0_0_8px_rgba(52,211,153,0.3)]"
										: totalPnL < 0
											? "text-rose-500 drop-shadow-[0_0_8px_rgba(244,63,94,0.3)]"
											: "text-slate-400",
								)}
							>
								<AnimatedStat
									animationKey="app-header-pnl"
									unitKey={currencySymbol}
									maskText="••• •••,••"
								>
									{formattedPnL}
								</AnimatedStat>
							</span>
							<span
								data-sensitive-tone="badge"
								className={cn(
									"flex items-center text-[10px] sm:text-xs font-bold px-1.5 sm:px-2 py-0.5 rounded-sm border border-transparent transition-colors",
									totalPnLPct > 0
										? "bg-emerald-500/10 text-emerald-400"
										: totalPnLPct < 0
											? "bg-rose-500/10 text-rose-500"
											: "bg-white/10 text-slate-300",
								)}
							>
								<AnimatedStat
									animationKey="app-header-pnl-pct"
									maskText="••,••%"
								>
									{formattedPnLPct}
								</AnimatedStat>
							</span>
						</div>
					</ValueCard>
				</>
			}
		/>
	);
}
