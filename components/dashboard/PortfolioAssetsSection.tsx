"use client";

import {
	Banknote,
	ListOrdered,
	Plus,
	TableProperties,
	TrendingUp,
	WalletCards,
} from "lucide-react";
import { KpiStrip, type KpiStripItem } from "../shared/KpiStrip";
import { PortfolioWithAssets, Transaction } from "@/lib/types";

import AccordionInfo from "../shared/AccordionInfo";
import AssetLedger from "../AssetLedgerTable";
import { SafeActionButton } from "../ui/SafeActionButton";
import { SectionLayout } from "../shared/SectionLayout";
import { cn } from "@/lib/utils";
import { getCurrencySymbol } from "@/lib/utils/format-currency";
import { useChartContext } from "../providers/ChartProvider";
import { useMemo } from "react";

interface PortfolioAssetsSectionProps {
	portfolio: PortfolioWithAssets;
	// Kept optional for backwards compatibility with callers like DashboardAnalytics
	transactions?: Transaction[];
	allPortfoliosWithCash: { id: string; name: string }[];
	highlightedId?: string | null;
	isDemo?: boolean;
	className?: string;
}

// Format unsigned integer currency values with consistent thousands grouping
function formatAmount(
	amountPLN: number,
	convertPLN: (value: number) => number,
): string {
	const rounded = Math.round(convertPLN(amountPLN));
	return new Intl.NumberFormat("pl-PL", {
		maximumFractionDigits: 0,
		useGrouping: "always",
	} as Intl.NumberFormatOptions).format(rounded);
}

// Format signed integer currency values with consistent grouping and tight sign spacing
function formatSignedAmount(
	amountPLN: number,
	convertPLN: (value: number) => number,
): string {
	const rounded = Math.round(convertPLN(amountPLN));
	if (rounded === 0) return "0";
	const sign = rounded > 0 ? "+" : "\u2212";
	const grouped = new Intl.NumberFormat("pl-PL", {
		maximumFractionDigits: 0,
		useGrouping: "always",
	} as Intl.NumberFormatOptions).format(Math.abs(rounded));
	return `${sign}${grouped}`;
}

function formatBondSeriesCaption(count: number): string {
	if (count === 1) return "1 seria obligacji";
	const mod10 = count % 10;
	const mod100 = count % 100;
	if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) {
		return `${count} serie obligacji`;
	}
	return `${count} serii obligacji`;
}

export function PortfolioAssetsSection({
	portfolio,
	allPortfoliosWithCash,
	highlightedId,
	isDemo,
	className,
}: PortfolioAssetsSectionProps) {
	const { assets } = portfolio;
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const summary = useMemo(() => {
		const totalValue = assets.reduce(
			(sum, a) => sum + (a.currentValue || 0),
			0,
		);
		const totalInvested = assets.reduce(
			(sum, a) => sum + (a.investedCapital || 0),
			0,
		);
		const totalPnL = totalValue - totalInvested;
		const roiPct = totalInvested > 0 ? (totalPnL / totalInvested) * 100 : null;

		const bondAssets = assets.filter((a) => a.category === "BONDS");
		const nonBondAssets = assets.filter((a) => a.category !== "BONDS");
		const openNonBondCount = nonBondAssets.filter(
			(a) => a.category === "CASH" || (a.quantity ?? 0) > 0,
		).length;
		const closedCount = nonBondAssets.filter(
			(a) => a.category !== "CASH" && (a.quantity ?? 0) === 0,
		).length;

		// Match ledger row count when closed positions are hidden and bonds are aggregated
		const ledgerRowsCount = openNonBondCount + (bondAssets.length > 0 ? 1 : 0);
		const categoriesCount = new Set(
			assets.map((a) => a.category).filter(Boolean),
		).size;

		return {
			totalValue,
			totalInvested,
			totalPnL,
			roiPct,
			ledgerRowsCount,
			bondSeriesCount: bondAssets.length,
			closedCount,
			categoriesCount,
		};
	}, [assets]);

	const positionsCaptionParts: string[] = [];
	if (summary.bondSeriesCount > 0) {
		positionsCaptionParts.push(
			formatBondSeriesCaption(summary.bondSeriesCount),
		);
	}
	if (summary.closedCount > 0) {
		positionsCaptionParts.push(`${summary.closedCount} zamkn.`);
	}
	if (positionsCaptionParts.length === 0) {
		positionsCaptionParts.push(`Kategorie: ${summary.categoriesCount}`);
	}

	const kpiItems: KpiStripItem[] = [
		{
			key: "value",
			label: "Wartość portfela",
			icon: WalletCards,
			value: formatAmount(summary.totalValue, convertPLN),
			unit: currencySymbol,
			caption: `Bieżąca wycena w ${currencySymbol}`,
			tone: "neutral",
		},
		{
			key: "invested",
			label: "Zainwestowany kapitał",
			icon: Banknote,
			value: formatAmount(summary.totalInvested, convertPLN),
			unit: currencySymbol,
			caption: "Suma wkładu w pozycje",
			tone: "neutral",
		},
		{
			key: "pnl",
			label: "Wynik P&L",
			icon: TrendingUp,
			value: formatSignedAmount(summary.totalPnL, convertPLN),
			unit: currencySymbol,
			caption:
				summary.roiPct !== null
					? `ROI: ${summary.roiPct >= 0 ? "+" : "\u2212"}${Math.abs(summary.roiPct).toFixed(2)}%`
					: "Brak bazy wkładu",
			tone: summary.totalPnL >= 0 ? "positive" : "negative",
		},
		{
			key: "positions",
			label: "Aktywne pozycje",
			icon: ListOrdered,
			value: `${summary.ledgerRowsCount}`,
			caption: positionsCaptionParts.join(" · "),
			tooltip: `Pozycje w rejestrze z zagregowanymi obligacjami (${summary.bondSeriesCount} serii) i bez zamkniętych (${summary.closedCount}).`,
			tone: "neutral",
		},
	];

	return (
		<div id="section-assets" className={cn("scroll-mt-20", className)}>
			<SectionLayout
				title="Pozycje i Rejestr Aktywów"
				titleIcon={ListOrdered}
				subtitle="Stan posiadania, wycena i historia zleceń"
				description="Przeglądaj pozycje w formie tabeli lub kafelków. Kliknij wiersz w tabeli, aby rozwinąć wykres wzrostu, historię zleceń oraz analizę techniczną z punktami wejścia i wyjścia."
				subtitleIcon={TableProperties}
				action={
					<SafeActionButton
						label="Nowe Aktywo"
						icon={Plus}
						isDemo={isDemo}
						variant="outline"
						className="border-t-border bg-t-bg-panel text-t-text-primary hover:text-theme-primary"
						href={`/dashboard/${portfolio.id}/add-asset`}
					/>
				}
			>
				<div className="space-y-4">
					<KpiStrip items={kpiItems} columns={4} />

					<AssetLedger
						portfolio={portfolio}
						allPortfoliosWithCash={allPortfoliosWithCash}
						highlightedId={highlightedId}
						isDemo={isDemo}
					/>

					<AccordionInfo>
						Zestawienie średniej ceny zakupu, liczby jednostek, dziennej zmiany
						oraz wyniku P&amp;L. Obligacje skarbowe są zgrupowane w jednym
						wierszu zbiorczym z przejściem do szczegółowego raportu. Przełącznik{" "}
						<strong>Tabela / Kafelki</strong> zmienia układ listy bez utraty
						filtrów, a kliknięcie wiersza w tabeli rozwija wykres pozycji i
						historię transakcji.
					</AccordionInfo>
				</div>
			</SectionLayout>
		</div>
	);
}
