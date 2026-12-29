"use client";

import { ArrowDownAZ, Search } from "lucide-react";
import React, { useMemo, useState } from "react";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";

import { BoosterActionsClient } from "./alpha/BoosterActionsClient";
import { CATEGORY_LABELS } from "@/lib/constants";
import { Progress } from "./ui/progress";
import { cn } from "@/lib/utils";
import { useChartContext } from "./providers/ChartProvider";

interface AlphaLedgerTableProps {
	activeBoosterAssets: any[];
}

function formatPct(value: number, digits = 1): string {
	const safe = Math.abs(value) < Math.pow(10, -digits) / 2 ? 0 : value;
	return safe.toFixed(digits).replace(".", ",");
}

function getRiskMeta(riskLevel?: string | null): {
	label: string;
	dotClass: string;
} {
	const normalized = (riskLevel || "").trim().toUpperCase();
	if (normalized === "LOW" || normalized === "NISKIE") {
		return { label: "Niskie", dotClass: "bg-emerald-500" };
	}
	if (
		normalized === "MEDIUM" ||
		normalized === "MODERATE" ||
		normalized === "ŚREDNIE"
	) {
		return { label: "Średnie", dotClass: "bg-amber-500" };
	}
	if (
		normalized === "HIGH" ||
		normalized === "VERY_HIGH" ||
		normalized === "WYSOKIE" ||
		normalized === "BARDZO WYSOKIE"
	) {
		return {
			label:
				normalized === "VERY_HIGH" || normalized === "BARDZO WYSOKIE"
					? "Bardzo wysokie"
					: "Wysokie",
			dotClass: "bg-rose-500",
		};
	}
	return { label: "Brak danych", dotClass: "bg-slate-400" };
}

export default function AlphaLedgerTable({
	activeBoosterAssets = [],
}: AlphaLedgerTableProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const [search, setSearch] = useState("");
	const [sortBy, setSortBy] = useState("value_desc");
	const [categoryFilter, setCategoryFilter] = useState("ALL");

	const activeAssets = useMemo(
		() => activeBoosterAssets.filter((a) => a.quantity > 0),
		[activeBoosterAssets],
	);

	const availableCategories = useMemo(
		() =>
			Array.from(
				new Set(activeAssets.map((a) => a.category).filter(Boolean)),
			) as string[],
		[activeAssets],
	);

	const effectiveCategory =
		categoryFilter === "ALL" || availableCategories.includes(categoryFilter)
			? categoryFilter
			: "ALL";

	const totalPortfolioValue = useMemo(
		() => activeAssets.reduce((sum, a) => sum + a.currentValue, 0),
		[activeAssets],
	);

	const filteredAndSortedAssets = useMemo(() => {
		let result = activeAssets;

		if (effectiveCategory !== "ALL") {
			result = result.filter((a) => a.category === effectiveCategory);
		}

		if (search) {
			const searchLower = search.toLowerCase();
			result = result.filter(
				(a) =>
					a.name.toLowerCase().includes(searchLower) ||
					(a.ticker && a.ticker.toLowerCase().includes(searchLower)),
			);
		}

		return [...result].sort((a, b) => {
			const roiA =
				a.investedCapital > 0
					? (a.currentValue - a.investedCapital) / a.investedCapital
					: 0;
			const roiB =
				b.investedCapital > 0
					? (b.currentValue - b.investedCapital) / b.investedCapital
					: 0;

			if (sortBy === "roi_desc") return roiB - roiA;
			if (sortBy === "roi_asc") return roiA - roiB;
			if (sortBy === "conviction_desc")
				return (b.conviction ?? -1) - (a.conviction ?? -1);
			return b.currentValue - a.currentValue;
		});
	}, [activeAssets, effectiveCategory, search, sortBy]);

	if (activeAssets.length === 0) {
		return (
			<div className="flex flex-col items-center justify-center p-10 bg-t-bg-panel border border-t-border rounded-2xl text-center">
				<span className="font-bold text-t-text-primary text-sm">
					Brak aktywnych pozycji Alpha
				</span>
				<span className="text-xs text-t-text-tertiary mt-1">
					Dodaj nową tezę z kategorii Booster lub Krypto, aby śledzić ją w tym
					miejscu.
				</span>
			</div>
		);
	}

	return (
		<div className="flex flex-col gap-4 w-full">
			{/* PASEK FILTRÓW (układ spójny z ActivityTable — bez podwójnej ramki) */}
			<div className="flex flex-col sm:flex-row justify-between gap-2 sm:gap-3">
				<div className="relative w-full sm:max-w-xs h-10">
					<Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
					<input
						type="text"
						placeholder="Szukaj w portfelu Alpha..."
						value={search}
						onChange={(e) => setSearch(e.target.value)}
						className="w-full h-full bg-black/5 dark:bg-white/5 border border-t-border-subtle rounded-lg pl-10 pr-4 text-[11px] font-bold text-t-text-primary outline-none focus:border-theme-border transition-colors placeholder:text-slate-500"
					/>
				</div>

				<div className="flex flex-row items-center justify-end gap-2 sm:gap-3">
					{availableCategories.length > 1 && (
						<div className="flex flex-1 sm:flex-none sm:w-44 items-center gap-2 bg-black/5 dark:bg-white/5 border border-t-border-subtle rounded-lg px-3 h-10 focus-within:border-t-border transition-colors overflow-hidden">
							<span className="hidden sm:block text-[10px] font-bold text-slate-500 uppercase tracking-widest shrink-0">
								Klasa:
							</span>
							<select
								value={effectiveCategory}
								onChange={(e) => setCategoryFilter(e.target.value)}
								className="w-full h-full bg-transparent text-t-text-secondary text-[10px] font-bold uppercase tracking-widest outline-none cursor-pointer truncate"
							>
								<option value="ALL" className="bg-t-bg-panel">
									Wszystkie
								</option>
								{availableCategories.map((cat) => (
									<option key={cat} value={cat} className="bg-t-bg-panel">
										{CATEGORY_LABELS[cat as keyof typeof CATEGORY_LABELS] ||
											cat}
									</option>
								))}
							</select>
						</div>
					)}

					<div className="flex flex-1 sm:flex-none sm:w-52 items-center gap-2 bg-black/5 dark:bg-white/5 border border-t-border-subtle rounded-lg px-3 h-10 focus-within:border-t-border transition-colors overflow-hidden">
						<ArrowDownAZ className="w-4 h-4 text-slate-400 shrink-0" />
						<select
							value={sortBy}
							onChange={(e) => setSortBy(e.target.value)}
							className="w-full h-full bg-transparent text-t-text-secondary text-[10px] font-bold uppercase tracking-widest outline-none cursor-pointer truncate"
						>
							<option value="value_desc" className="bg-t-bg-panel">
								Największa wartość
							</option>
							<option value="conviction_desc" className="bg-t-bg-panel">
								Najwyższa pewność
							</option>
							<option value="roi_desc" className="bg-t-bg-panel">
								Największy zysk (ROI)
							</option>
							<option value="roi_asc" className="bg-t-bg-panel">
								Największa strata
							</option>
						</select>
					</div>
				</div>
			</div>

			{/* WERSJA DESKTOP */}
			<div className="hidden md:block w-full overflow-x-auto no-scrollbar rounded-2xl border border-t-border bg-t-bg-panel shadow-sm relative">
				<Table className="w-full min-w-[1000px]">
					<TableHeader>
						<TableRow className="border-b border-t-border-subtle hover:bg-transparent">
							<TableHead className="sticky left-0 z-20 bg-t-bg-sticky text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-none py-4 pl-6 shadow-[4px_0_12px_-4px_rgba(0,0,0,0.05)] dark:shadow-[4px_0_12px_-4px_rgba(0,0,0,0.3)]">
								Aktywo
							</TableHead>
							<TableHead className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-none py-4">
								Ryzyko
							</TableHead>
							<TableHead className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-none py-4 w-32">
								Przekonanie
							</TableHead>
							<TableHead className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-none py-4 w-32">
								Waga (Udział)
							</TableHead>
							<TableHead className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-none py-4">
								Teza (Skrót)
							</TableHead>
							<TableHead className="text-right text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-none py-4">
								Wartość
							</TableHead>
							<TableHead className="text-right text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-none py-4">
								Wynik (ROI)
							</TableHead>
							<TableHead className="w-12 border-none py-4 pr-6 text-right"></TableHead>
						</TableRow>
					</TableHeader>

					<TableBody>
						{filteredAndSortedAssets.length === 0 ? (
							<TableRow className="hover:bg-transparent">
								<TableCell colSpan={8} className="h-32 text-center border-none">
									<div className="flex flex-col items-center justify-center space-y-2 text-t-text-tertiary">
										<Search className="h-7 w-7 opacity-50" />
										<span className="font-bold text-t-text-primary text-sm">
											Brak wyników wyszukiwania
										</span>
									</div>
								</TableCell>
							</TableRow>
						) : (
							filteredAndSortedAssets.map((asset, index) => {
								const individualRoi =
									asset.investedCapital > 0
										? ((asset.currentValue - asset.investedCapital) /
												asset.investedCapital) *
											100
										: 0;
								const sharePercent =
									totalPortfolioValue > 0
										? (asset.currentValue / totalPortfolioValue) * 100
										: 0;

								const isEven = index % 2 === 1;
								const risk = getRiskMeta(asset.riskLevel);
								const hasConviction =
									typeof asset.conviction === "number" &&
									!Number.isNaN(asset.conviction);
								const convictionVal = hasConviction ? asset.conviction : 0;
								const convictionBarColor = !hasConviction
									? "bg-slate-400"
									: convictionVal > 70
										? "bg-emerald-500"
										: "bg-amber-500";

								return (
									<TableRow
										key={asset.id}
										className={cn(
											"border-b border-t-border-subtle hover:bg-t-hover transition-colors group",
											isEven && "bg-t-bg-base/50 dark:bg-t-bg-base/30",
										)}
									>
										<TableCell className="sticky left-0 z-10 pl-6 py-4 border-none bg-t-bg-sticky group-hover:bg-t-bg-sticky-hover transition-colors shadow-[4px_0_12px_-4px_rgba(0,0,0,0.05)] dark:shadow-[4px_0_12px_-4px_rgba(0,0,0,0.3)]">
											<div className="font-bold text-sm text-t-text-primary whitespace-nowrap">
												{asset.name}
											</div>
											{asset.ticker && (
												<div className="text-[10px] text-t-text-secondary font-mono bg-black/5 dark:bg-white/5 inline-block px-1.5 py-0.5 rounded border border-t-border mt-1 uppercase">
													{asset.ticker}
												</div>
											)}
										</TableCell>
										<TableCell className="py-4 border-none">
											<div className="flex items-center gap-2">
												<div
													className={cn(
														"h-2 w-2 rounded-full border border-t-border-subtle shrink-0",
														risk.dotClass,
													)}
												/>
												<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary whitespace-nowrap">
													{risk.label}
												</span>
											</div>
										</TableCell>
										<TableCell className="py-4 border-none">
											<div className="space-y-1.5 pr-4">
												<div className="flex justify-between text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary tabular-nums">
													<span>Pewność</span>
													<span className="text-t-text-secondary">
														{hasConviction ? `${convictionVal}%` : "—"}
													</span>
												</div>
												<Progress
													value={convictionVal}
													className="h-1.5 bg-black/5 dark:bg-white/5 border border-t-border-subtle"
													indicatorColor={convictionBarColor}
												/>
											</div>
										</TableCell>
										<TableCell className="py-4 border-none">
											<div className="space-y-1.5 pr-4">
												<div className="flex justify-between text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary tabular-nums">
													<span>Udział</span>
													<span className="text-theme-primary font-black">
														{formatPct(sharePercent, 1)}%
													</span>
												</div>
												<Progress
													value={sharePercent}
													className="h-1.5 bg-black/5 dark:bg-white/5 border border-t-border-subtle"
													indicatorColor="bg-theme-primary"
												/>
											</div>
										</TableCell>
										<TableCell
											title={asset.rationale || undefined}
											className="max-w-40 xl:max-w-52 py-4 border-none"
										>
											<p className="text-xs text-t-text-tertiary italic truncate">
												{asset.rationale
													? `"${asset.rationale}"`
													: "Brak opisanej tezy"}
											</p>
										</TableCell>
										<TableCell className="text-right py-4 border-none">
											<div className="text-sm font-bold font-mono tabular-nums text-t-text-primary whitespace-nowrap">
												{formatCurrency(convertPLN(asset.currentValue))}
												<span className="text-[10px] text-t-text-tertiary ml-1">
													{currencySymbol}
												</span>
											</div>
											<div className="text-[9px] text-t-text-tertiary font-bold uppercase tracking-widest tabular-nums mt-0.5 whitespace-nowrap">
												Wkład:{" "}
												{formatCurrency(convertPLN(asset.investedCapital), 0)}{" "}
												{currencySymbol}
											</div>
										</TableCell>
										<TableCell
											className={cn(
												"text-right font-mono font-bold text-sm tabular-nums py-4 border-none whitespace-nowrap",
												individualRoi > 0
													? "text-emerald-600 dark:text-emerald-400"
													: individualRoi < 0
														? "text-rose-600 dark:text-rose-500"
														: "text-t-text-secondary",
											)}
										>
											{individualRoi > 0 ? "+" : ""}
											{formatPct(individualRoi, 1)}%
										</TableCell>
										<TableCell className="text-right py-4 pr-6 border-none">
											<BoosterActionsClient asset={asset} />
										</TableCell>
									</TableRow>
								);
							})
						)}
					</TableBody>
				</Table>
			</div>

			{/* WERSJA MOBILE (KARTY) */}
			<div className="flex flex-col gap-3 md:hidden">
				{filteredAndSortedAssets.length === 0 ? (
					<div className="flex flex-col items-center justify-center p-8 bg-t-bg-panel border border-t-border rounded-2xl">
						<Search className="h-6 w-6 mb-2 opacity-50 text-t-text-tertiary" />
						<span className="font-bold text-sm text-t-text-primary">
							Brak wyników
						</span>
					</div>
				) : (
					filteredAndSortedAssets.map((asset) => {
						const individualRoi =
							asset.investedCapital > 0
								? ((asset.currentValue - asset.investedCapital) /
										asset.investedCapital) *
									100
								: 0;
						const sharePercent =
							totalPortfolioValue > 0
								? (asset.currentValue / totalPortfolioValue) * 100
								: 0;
						const risk = getRiskMeta(asset.riskLevel);
						const hasConviction =
							typeof asset.conviction === "number" &&
							!Number.isNaN(asset.conviction);
						const convictionVal = hasConviction ? asset.conviction : 0;
						const convictionBarColor = !hasConviction
							? "bg-slate-400"
							: convictionVal > 70
								? "bg-emerald-500"
								: "bg-amber-500";

						return (
							<div
								key={`mobile-${asset.id}`}
								className="flex flex-col bg-t-bg-panel border border-t-border rounded-2xl p-4 shadow-sm relative"
							>
								<div className="absolute top-3.5 right-3.5">
									<BoosterActionsClient asset={asset} />
								</div>
								<div className="mb-3 pr-10">
									<h3 className="font-bold text-sm text-t-text-primary truncate">
										{asset.name}
									</h3>
									<div className="flex flex-wrap items-center gap-1.5 mt-1.5">
										{asset.ticker && (
											<span className="text-[9px] font-mono bg-black/5 dark:bg-white/5 text-t-text-secondary px-1.5 py-0.5 rounded border border-t-border inline-block uppercase">
												{asset.ticker}
											</span>
										)}
										<span className="text-[9px] font-bold text-theme-primary uppercase tracking-widest border border-theme-border bg-theme-soft px-1.5 py-0.5 rounded tabular-nums">
											Waga: {formatPct(sharePercent, 1)}%
										</span>
										<span className="inline-flex items-center gap-1 text-[9px] font-bold text-t-text-secondary uppercase tracking-widest border border-t-border-subtle bg-black/5 dark:bg-white/5 px-1.5 py-0.5 rounded">
											<span
												className={cn(
													"h-1.5 w-1.5 rounded-full shrink-0",
													risk.dotClass,
												)}
											/>
											{risk.label}
										</span>
									</div>
								</div>

								<div className="flex justify-between items-end mb-3 pb-3 border-b border-t-border-subtle">
									<div className="flex flex-col">
										<span className="text-[9px] font-bold text-t-text-tertiary uppercase tracking-widest mb-0.5">
											Wycena / Wkład
										</span>
										<span className="text-sm font-black font-mono tabular-nums text-t-text-primary">
											{formatCurrency(convertPLN(asset.currentValue))}{" "}
											{currencySymbol}
										</span>
										<span className="text-[10px] font-bold text-t-text-tertiary tabular-nums">
											Wkład:{" "}
											{formatCurrency(convertPLN(asset.investedCapital), 0)}{" "}
											{currencySymbol}
										</span>
									</div>
									<div className="flex flex-col items-end">
										<span className="text-[9px] font-bold text-t-text-tertiary uppercase tracking-widest mb-0.5">
											ROI
										</span>
										<span
											className={cn(
												"text-lg font-black font-mono tabular-nums tracking-tight",
												individualRoi > 0
													? "text-emerald-500"
													: individualRoi < 0
														? "text-rose-500"
														: "text-t-text-secondary",
											)}
										>
											{individualRoi > 0 ? "+" : ""}
											{formatPct(individualRoi, 1)}%
										</span>
									</div>
								</div>

								<div className="flex flex-col gap-2">
									<div className="flex flex-col">
										<div className="flex justify-between items-center mb-1">
											<span className="text-[10px] font-bold text-t-text-secondary uppercase tracking-widest tabular-nums">
												Pewność: {hasConviction ? `${convictionVal}%` : "—"}
											</span>
										</div>
										<Progress
											value={convictionVal}
											className="h-1.5 bg-black/5 dark:bg-white/5"
											indicatorColor={convictionBarColor}
										/>
									</div>
									{asset.rationale && (
										<p className="text-[11px] italic text-t-text-tertiary line-clamp-2">
											&quot;{asset.rationale}&quot;
										</p>
									)}
								</div>
							</div>
						);
					})
				)}
			</div>
		</div>
	);
}
