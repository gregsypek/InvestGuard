"use client";

import { History, Plus, Wallet2 } from "lucide-react";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { AppHeaderLayout } from "./shared/AppHeaderLayout";
import { FilterBadge } from "./shared/FilterBadge";
import Link from "next/link";
import { PortfolioWithAssets } from "@/lib/types";
import { ValueCard } from "./shared/ValueCard";
import { cn } from "@/lib/utils";
import { useChartContext } from "./providers/ChartProvider";

interface ActivityHeaderProps {
	totalTransactions?: number;
	hasActiveFilters?: boolean;
	defaultPortfolioId?: string;
	portfolios: PortfolioWithAssets[];
}

export function ActivityHeader({
	defaultPortfolioId,
	portfolios,
}: ActivityHeaderProps) {
	const { selectedIds, setSelectedIds, currency, convertPLN } =
		useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const router = useRouter();
	const pathname = usePathname();
	const searchParams = useSearchParams();
	const lastSyncedRef = useRef<string | null>(null);

	// Resolve server-provided filter (falling back safely if ID no longer exists)
	const resolvedDefaultId =
		defaultPortfolioId &&
		(defaultPortfolioId === "ALL" ||
			portfolios.some((p) => p.id === defaultPortfolioId))
			? defaultPortfolioId
			: "ALL";

	// Sync ChartContext when route/URL/cookie default changes without overriding manual chart toggles
	useEffect(() => {
		if (lastSyncedRef.current !== resolvedDefaultId) {
			lastSyncedRef.current = resolvedDefaultId;
			setSelectedIds([resolvedDefaultId]);
		}
	}, [resolvedDefaultId, setSelectedIds]);

	const handleSelectPortfolio = (id: string) => {
		lastSyncedRef.current = id;
		setSelectedIds([id]);

		const params = new URLSearchParams(searchParams.toString());
		// Always write portfolioId explicitly (including "ALL") so page.tsx does not snap back to cookie
		params.delete("portfolio");
		params.set("portfolioId", id);
		params.delete("page");

		router.push(`${pathname}?${params.toString()}`, { scroll: false });
	};

	const dynamicName = selectedIds.includes("ALL")
		? "Wszystkie Portfele"
		: selectedIds.length === 1
			? portfolios.find((p) => p.id === selectedIds[0])?.name ||
				"Nieznany Portfel"
			: "Wiele Portfeli";

	const activePortfolios = portfolios.filter(
		(p) => selectedIds.includes("ALL") || selectedIds.includes(p.id),
	);

	const dynamicTotalValue = activePortfolios.reduce(
		(sum, p) =>
			sum +
			p.assets.reduce(
				(assetSum: number, a) => assetSum + Number(a.currentValue),
				0,
			),
		0,
	);

	const dynamicTotalTransactions = activePortfolios.reduce(
		(sum, p) => sum + (p.transactionHistories?.length || 0),
		0,
	);

	const targetPortfolioId =
		selectedIds.find((id) => id !== "ALL") || portfolios[0]?.id;

	return (
		<AppHeaderLayout
			breadcrumbs={
				<nav className="text-[10px] sm:text-xs md:text-sm text-slate-400 italic flex items-center gap-1.5">
					Historia Aktywności /{" "}
					<span className="text-theme-primary font-medium lowercase">
						{dynamicName}
					</span>
				</nav>
			}
			title="Historia Aktywności"
			description="Pełny rejestr zrealizowanych transakcji oraz historii kapitału."
			filters={
				portfolios.length > 0 && (
					<>
						<span className="sticky left-0 w-max flex items-center gap-1.5 text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-widest shrink-0">
							<Wallet2 className="w-3 h-3 text-theme-primary" /> Wybierz
							portfel:
						</span>

						<div className="header-filter-pills">
							<FilterBadge
								id="ALL"
								label="Wszystkie Portfele"
								isSelected={selectedIds.includes("ALL")}
								onToggle={() => handleSelectPortfolio("ALL")}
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
									<div key={p.id} data-theme={p.colorTheme || "blue"}>
										<FilterBadge
											id={p.id}
											label={p.name}
											isSelected={isSelected}
											onToggle={() => handleSelectPortfolio(p.id)}
											className={cn(
												"py-1 px-2.5 text-[9px] sm:text-[10px] font-bold tracking-widest rounded-lg transition-all shrink-0 border",
												isSelected
													? "bg-theme-soft text-theme-primary border-theme-border shadow-sm"
													: "bg-transparent text-slate-300 border-white/20 hover:bg-white/10",
											)}
										/>
									</div>
								);
							})}
						</div>

						{targetPortfolioId && (
							<Link
								href={`/dashboard/${targetPortfolioId}/add-asset?source=activity`}
								className="inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg border border-dashed border-white/30 bg-white/10 hover:bg-theme-primary hover:text-white hover:border-transparent text-white text-[9px] sm:text-[10px] font-bold uppercase tracking-widest transition-all shrink-0 sm:ml-auto cursor-pointer shadow-xs"
							>
								<Plus className="w-3.5 h-3.5" />
								<span>Nowa operacja</span>
							</Link>
						)}
					</>
				)
			}
			mainStatLabel={
				<>
					<Wallet2 className="w-3.5 h-3.5 text-slate-300" />
					<span>Bieżąca Wycena</span>
				</>
			}
			mainStatValue={formatCurrency(convertPLN(dynamicTotalValue))}
			mainStatSuffix={currencySymbol}
			secondaryStats={
				<ValueCard
					label="Wszystkie Zarejestrowane"
					icon={History}
					className="text-white"
				>
					<div className="flex items-baseline gap-1.5 font-mono tabular-nums">
						<span className="text-xl sm:text-2xl font-bold tracking-tight text-theme-primary drop-shadow-[0_0_8px_rgba(59,130,246,0.4)]">
							{dynamicTotalTransactions}
						</span>
						<span className="text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-widest">
							szt.
						</span>
					</div>
				</ValueCard>
			}
		/>
	);
}
