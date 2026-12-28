"use client";

import {
	ArrowUpRight,
	BriefcaseBusiness,
	Lock,
	Pencil,
	Star,
	Wallet2,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import React, { useEffect, useState, useTransition } from "react";
import {
	deletePortfolio,
	setDefaultPortfolio,
} from "@/lib/actions/portfolio.actions";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";

import { Asset } from "@prisma/client";
import { Button } from "./ui/button";
import Cookies from "js-cookie";
import { DeleteButton } from "./DeleteButton";
import Link from "next/link";
import { PortfolioWithAssets } from "@/lib/types";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useChartContext } from "./providers/ChartProvider";

interface PortfolioCardProps {
	portfolio: PortfolioWithAssets & { colorTheme?: string };
	isDemo?: boolean;
	defaultPortfolioId?: string | null;
	// Optional total across all user portfolios to display share %
	totalAllPortfoliosValue?: number;
	// Visually soften cards excluded from the active hero filter without hiding them
	isDimmed?: boolean;
}

function formatAssetCountLabel(count: number): string {
	if (count === 1) return "1 składnik";
	const mod10 = count % 10;
	const mod100 = count % 100;
	if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) {
		return `${count} składniki`;
	}
	return `${count} składników`;
}

function formatSignedCurrency(amount: number, decimals = 0): string {
	const threshold = decimals > 0 ? 0.5 / Math.pow(10, decimals) : 0.5;
	const normalized = Math.abs(amount) < threshold ? 0 : amount;
	const sign = normalized > 0 ? "+" : normalized < 0 ? "\u2212" : "";
	return `${sign}${formatCurrency(Math.abs(normalized), decimals)}`;
}

function formatSignedPercent(value: number): string {
	const normalized = Math.abs(value) < 0.005 ? 0 : value;
	const sign = normalized > 0 ? "+" : normalized < 0 ? "\u2212" : "";
	return `${sign}${Math.abs(normalized).toFixed(2)}%`;
}

const PortfolioCard = ({
	portfolio: p,
	isDemo,
	defaultPortfolioId,
	totalAllPortfoliosValue,
	isDimmed = false,
}: PortfolioCardProps) => {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const { id, name, goal, assets, colorTheme } = p;
	const theme = isDemo ? "emerald" : colorTheme || "blue";
	const [isPending, startTransition] = useTransition();

	const totalValue = assets.reduce(
		(sum: number, asset: Asset) => sum + (asset.currentValue || 0),
		0,
	);
	const totalInvested = assets.reduce(
		(sum: number, asset: Asset) => sum + (asset.investedCapital || 0),
		0,
	);
	const profitAmount = totalValue - totalInvested;
	const profitPercent =
		totalInvested > 0 ? (profitAmount / totalInvested) * 100 : null;
	const sharePct =
		totalAllPortfoliosValue && totalAllPortfoliosValue > 0
			? (totalValue / totalAllPortfoliosValue) * 100
			: null;
	const hasGoal = Boolean(goal && goal > 0);
	const progress = goal && goal > 0 ? (totalValue / goal) * 100 : 0;

	const getDemoHref = (portfolioId: string) => {
		if (portfolioId === "demo-dalio") return "/demo?s=dalio";
		if (portfolioId === "demo-yale") return "/demo?s=yale";
		return "/demo?s=classic";
	};

	const mainHref = isDemo ? getDemoHref(id) : `/dashboard?portfolioId=${id}`;

	const [isMounted, setIsMounted] = useState(false);

	useEffect(() => {
		const timer = setTimeout(() => {
			setIsMounted(true);
		}, 0);
		return () => clearTimeout(timer);
	}, []);

	const isDefault = defaultPortfolioId === id;
	const isActive = isMounted
		? p.id === Cookies.get("selectedPortfolioId")
		: false;

	const handleSetDefault = () => {
		if (isDemo || isDefault) return;

		startTransition(async () => {
			const result = await setDefaultPortfolio(id);
			if (result.success) {
				toast.success("Ustawiono jako portfel domyślny");
			} else {
				toast.error(result.error);
			}
		});
	};

	return (
		<Card
			key={id}
			data-theme={theme}
			className={cn(
				"relative overflow-hidden transition-all duration-200 flex flex-col h-full w-full group",
				"bg-t-bg-panel border border-t-border dark:border-white/15",
				isActive && "border-l-2 border-l-theme-primary",
				isDimmed && "opacity-55 hover:opacity-100",
				"hover:border-theme-border hover:shadow-[0_8px_24px_var(--theme-soft)]",
			)}
		>
			<div className="absolute -bottom-6 -right-6 opacity-[0.04] dark:opacity-[0.025] pointer-events-none text-theme-primary">
				<Wallet2 className="w-36 h-36" />
			</div>

			<CardHeader className="pb-3 relative z-10">
				<CardTitle className="flex justify-between items-start gap-3">
					<div className="flex items-center gap-2.5 min-w-0 flex-1">
						<span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-theme-soft border border-theme-border/60 shrink-0">
							<BriefcaseBusiness className="w-4 h-4 text-theme-primary" />
						</span>
						<div className="flex flex-col min-w-0 gap-0.5">
							<Link
								href={mainHref}
								title={name}
								className="truncate hover:text-theme-primary font-bold text-base tracking-tight text-t-text-primary transition-colors leading-tight"
							>
								{name}
							</Link>
							<div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-t-text-tertiary">
								<span>{formatAssetCountLabel(assets.length)}</span>
								{isDefault && (
									<>
										<span aria-hidden="true">·</span>
										<span className="text-amber-500">Domyślny</span>
									</>
								)}
								{isActive && !isDefault && (
									<>
										<span aria-hidden="true">·</span>
										<span className="text-theme-primary">Aktywny</span>
									</>
								)}
							</div>
						</div>
					</div>

					<div className="flex items-center gap-0.5 shrink-0">
						{isDemo ? (
							<div className="p-2 text-t-text-tertiary/60">
								<Lock className="h-3.5 w-3.5" />
							</div>
						) : (
							<>
								<Button
									variant="ghost"
									size="icon"
									disabled={isPending}
									aria-label={
										isDefault
											? "To jest Twój domyślny portfel"
											: "Ustaw jako domyślny"
									}
									onClick={(e) => {
										e.stopPropagation();
										handleSetDefault();
									}}
									className={cn(
										"h-8 w-8 rounded-lg transition-colors",
										isDefault
											? "text-amber-500 hover:text-amber-600 hover:bg-amber-500/10"
											: "text-t-text-tertiary hover:bg-t-hover hover:text-amber-500",
									)}
									title={
										isDefault
											? "To jest Twój domyślny portfel"
											: "Ustaw jako domyślny"
									}
								>
									<Star
										className={cn("h-4 w-4", isDefault && "fill-current")}
									/>
								</Button>

								<Button
									variant="ghost"
									size="icon"
									aria-label={`Edytuj portfel ${name}`}
									className="h-8 w-8 rounded-lg text-t-text-tertiary hover:bg-t-hover hover:text-theme-primary"
									asChild
									onClick={(e) => e.stopPropagation()}
								>
									<Link href={`/portfolios/edit/${id}`}>
										<Pencil className="h-3.5 w-3.5" />
									</Link>
								</Button>
								<DeleteButton
									id={id}
									onDelete={deletePortfolio}
									confirmMsg="Czy na pewno chcesz usunąć ten portfel?"
								/>
							</>
						)}
					</div>
				</CardTitle>
			</CardHeader>

			<CardContent className="space-y-4 flex flex-col flex-1 pt-0 relative z-10">
				{/* Primary valuation + portfolio share & P&L */}
				<div className="flex flex-wrap justify-between items-end gap-x-4 gap-y-2 pb-3 border-b border-t-border-subtle">
					<div className="min-w-0">
						<p className="text-[10px] text-t-text-tertiary uppercase tracking-wider font-semibold mb-1">
							Wartość portfela
						</p>
						<p
							className="text-2xl font-black text-t-text-primary tracking-tight tabular-nums leading-none truncate"
							title={`${formatCurrency(convertPLN(totalValue))} ${currencySymbol}`}
						>
							{formatCurrency(convertPLN(totalValue))}
							<span className="text-xs font-semibold text-t-text-tertiary tracking-normal ml-1 uppercase">
								{currencySymbol}
							</span>
						</p>
					</div>

					<div className="flex flex-col items-end gap-1 tabular-nums shrink-0">
						{profitPercent !== null && (
							<span
								className={cn(
									"inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold leading-none",
									profitAmount >= 0
										? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
										: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
								)}
							>
								<span>{formatSignedCurrency(convertPLN(profitAmount), 0)}</span>
								<span className="opacity-80">
									({formatSignedPercent(profitPercent)})
								</span>
							</span>
						)}
						{sharePct !== null && (
							<span className="text-[10px] font-semibold uppercase tracking-wider text-t-text-tertiary">
								Udział: {sharePct.toFixed(1)}%
							</span>
						)}
					</div>
				</div>

				{/* Goal progress & description (description shown regardless of goal) */}
				<div className="space-y-2.5">
					{hasGoal && goal ? (
						<div className="space-y-1.5">
							<div className="flex justify-between items-center text-[10px] uppercase tracking-wider font-semibold tabular-nums">
								<span className="text-t-text-tertiary">
									Cel: {formatCurrency(convertPLN(goal), 0)} {currencySymbol}
								</span>
								<span className="text-theme-primary">
									{progress.toFixed(1)}%
								</span>
							</div>

							<Progress
								value={Math.min(progress, 100)}
								className="h-1.5 bg-black/[0.07] dark:bg-white/[0.08] [&>div]:bg-theme-primary"
							/>

							{progress >= 100 && (
								<p className="text-[10px] font-bold uppercase tracking-wider text-theme-primary">
									Cel osiągnięty
								</p>
							)}
						</div>
					) : (
						<p className="text-[10px] text-t-text-tertiary uppercase tracking-wider font-semibold">
							Brak wyznaczonego celu
						</p>
					)}

					{p.description && (
						<p className="text-xs text-t-text-secondary leading-relaxed line-clamp-2">
							{p.description}
						</p>
					)}
				</div>

				{/* Explicit navigation CTA pinned to the card bottom */}
				<div className="mt-auto pt-3 border-t border-t-border-subtle flex justify-end">
					<Link
						href={mainHref}
						className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-t-text-secondary hover:text-theme-primary transition-colors"
					>
						<span>Otwórz portfel</span>
						<ArrowUpRight className="w-3.5 h-3.5" />
					</Link>
				</div>
			</CardContent>
		</Card>
	);
};

export default PortfolioCard;
