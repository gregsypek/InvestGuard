import { History, Landmark, Plus, ShieldCheck } from "lucide-react";
import { SectionNavTabs, SectionTab } from "@/components/shared/SectionNavTabs";
import { notFound, redirect } from "next/navigation";

import AssetCard from "@/components/ui/assets/RecentActivityCard";
import {
	BondAnalyticsSection,
	type BondDailyPoint,
} from "@/components/bonds/BondAnalyticsSection";
import { BondHeader } from "@/components/BondHeader";
import BondLedgerTable from "@/components/BondLedgerTable";
import { Button } from "@/components/ui/button";
import { InflationShieldClient } from "@/components/bonds/InflationShieldClient";
import Link from "next/link";
import PortfolioEmptyState from "@/components/PortfolioEmptyState";
import { SectionLayout } from "@/components/shared/SectionLayout";
import { computeBondOnlyDailySeries } from "@/lib/portfolio-replay";
import { db } from "@/lib/db";
import { getBondDictionaries } from "@/lib/bond-calculations";
import { getBondsData } from "@/lib/actions/bond-actions";
import { getCachedSession } from "@/app/lib/data/session-cache";
import { getGuardedPortfolio } from "@/components/shared/portfolio-guard";
import { unstable_cache } from "next/cache";

interface Props {
	params: Promise<{ id: string }>;
	searchParams: Promise<{ portfolioId?: string }>;
}

// Sections mapped to the bonds view blocks (daily PnL, growth, and cashflows live inside BondAnalyticsSection)
// const BONDS_SECTIONS: SectionTab[] = [
// 	{ id: "section-bond-history", label: "Historia", iconName: "History" },
// 	{ id: "section-bond-analytics", label: "Analityka", iconName: "ChartArea" },
// 	{ id: "section-bond-inflation", label: "Inflacja", iconName: "ShieldCheck" },
// 	{ id: "section-bond-ledger", label: "Portfel", iconName: "Landmark" },
// ];

const BOND_SYMBOL_REGEX = /\b(EDO|TOS|COI|ROS|ROD|DOR|ROR|OTS)\d*/i;

const isBondTx = (tx: {
	category?: string | null;
	ticker?: string | null;
	assetName?: string | null;
}): boolean =>
	tx.category === "BONDS" ||
	BOND_SYMBOL_REGEX.test(`${tx.ticker ?? ""} ${tx.assetName ?? ""}`);

const getBondPrefix = (item: {
	ticker?: string | null;
	name?: string | null;
	assetName?: string | null;
}): string => {
	const raw = (item.ticker ?? "").split("_")[0].trim().toUpperCase();
	const alphaPrefix = raw.match(/^[A-Z]+/)?.[0];
	if (alphaPrefix && alphaPrefix !== "UNKNOWN") return alphaPrefix;

	const labelMatch = `${item.name ?? ""} ${item.assetName ?? ""}`
		.toUpperCase()
		.match(/\b(EDO|TOS|COI|ROS|ROD|DOR|ROR|OTS)(?=\d|\b)/)?.[1];
	return labelMatch || "INNE";
};

// Cache monthly GUS inflation readings for 24 hours
const getCachedInflationHistory = unstable_cache(
	async () => {
		return db.inflationRate.findMany({
			orderBy: { yearMonth: "asc" },
		});
	},
	["gus-inflation-history"],
	{
		revalidate: 86400, // Cache for 24 hours
		tags: ["inflation"],
	},
);

export default async function BondReportsPage({ params, searchParams }: Props) {
	// Resolve deduplicated session alongside route params and searchParams in parallel
	const [session, { id }, resolvedParams] = await Promise.all([
		getCachedSession(),
		params,
		searchParams,
	]);

	if (!session?.user?.id) redirect("/sign-in");

	const userId = session.user.id;

	// Execute portfolio guard and all independent bond data queries in a single parallel batch
	const [
		guardedResult,
		allPortfoliosWithCash,
		data,
		inflationHistory,
		dictionaries,
	] = await Promise.all([
		getGuardedPortfolio({
			searchParams: Promise.resolve({ portfolioId: id }),
			userId,
			transactionCategories: ["BONDS"],
		}),
		db.portfolio.findMany({
			where: {
				userId,
				targetCash: { gt: 0 },
			},
			select: { id: true, name: true },
		}),
		getBondsData(id),
		getCachedInflationHistory(),
		getBondDictionaries(),
	]);

	const { portfolio, errorComponent } = guardedResult;

	// Return error component if user attempts to access another user's portfolio ID
	if (errorComponent || !portfolio) return errorComponent;
	if (!data) return notFound();

	const highlightedId = resolvedParams?.portfolioId || null;
	const { bonds, portfolioName } = data;
	const recentBonds = [...bonds].slice(0, 6);
	const isEmpty = bonds.length === 0;

	// Sum physical quantity across all bond series
	const totalBondsQuantity = bonds.reduce(
		(sum, b) => sum + (b.quantity || 0),
		0,
	);

	// Align analytics assets with live-calculated bond values from getBondsData while preserving Prisma asset fields
	const liveBondValueById = new Map(
		bonds.map((b) => [b.id, Number(b.currentValue || 0)]),
	);
	const bondAssetsForAnalytics = portfolio.assets
		.filter((a) => a.category === "BONDS")
		.map((asset) => ({
			...asset,
			currentValue:
				liveBondValueById.get(asset.id) ?? Number(asset.currentValue || 0),
		}));

	const nonBondTotalValue = portfolio.assets
		.filter((a) => a.category !== "BONDS")
		.reduce((sum, a) => sum + Number(a.currentValue || 0), 0);
	const liveBondsTotalValue = bondAssetsForAnalytics.reduce(
		(sum, a) => sum + Number(a.currentValue || 0),
		0,
	);
	const globalTotalValue = nonBondTotalValue + liveBondsTotalValue;

	const bondTransactions = (portfolio.transactionHistories || []).filter(
		isBondTx,
	);
	const bondAssetInputs = bonds.map((b) => ({
		ticker: b.ticker,
		category: "BONDS",
		interestRate: b.interestRate,
	}));

	const uniquePrefixes = Array.from(
		new Set([
			...bonds.map((b) => getBondPrefix({ ticker: b.ticker, name: b.name })),
			...bondTransactions.map((t) => getBondPrefix(t)),
		]),
	);

	const seriesByFilter: Record<string, BondDailyPoint[]> = {
		ALL: computeBondOnlyDailySeries(
			bondTransactions,
			bondAssetInputs,
			dictionaries,
		),
	};

	for (const prefix of uniquePrefixes) {
		const prefixTxs = bondTransactions.filter(
			(t) => getBondPrefix(t) === prefix,
		);
		const prefixAssets = bondAssetInputs.filter(
			(a) => getBondPrefix(a) === prefix,
		);
		seriesByFilter[prefix] = computeBondOnlyDailySeries(
			prefixTxs,
			prefixAssets,
			dictionaries,
		);
	}

	return (
		<div>
			{/* MAIN HEADER (Interactive with smart ticker filtering) */}
			<BondHeader
				title="Moje Obligacje"
				portfolioId={id}
				portfolioName={portfolioName}
				bonds={bonds}
			/>

			{/* <SectionNavTabs sections={BONDS_SECTIONS} /> */}

			<div id="section-bond-history" className="scroll-mt-20">
				<SectionLayout
					title="Historia Aktywności"
					titleIcon={History}
					subtitle="Ostatnio dodane serie"
					description="Lista ostatnio zakupionych transz obligacji z możliwością szybkiego podglądu."
				>
					<div className="flex flex-wrap gap-4">
						{recentBonds.length === 0 ? (
							<div className="flex flex-col items-center justify-center p-8 border border-t-border-subtle rounded-2xl bg-t-bg-base/30 text-center w-full shadow-sm">
								<p className="text-sm font-bold text-t-text-primary">
									Brak aktywności
								</p>
								<p className="text-xs text-t-text-tertiary mt-2 max-w-md">
									Twój portfel obligacji jest obecnie pusty. Kliknij &quot;Dodaj
									Serię&quot;, aby zarejestrować pierwszą inwestycję.
								</p>
							</div>
						) : (
							recentBonds.map((bond) => {
								const assetFromBond: any = {
									...bond,
									category: "BONDS",
									targetPercentage: 55,
									dailyChange: 0,
									nominalValue: bond.currentValue ?? null,
									rationale: null,
									timeHorizon: null,
									expectedRoi: null,
									conviction: null,
									riskLevel: null,
									rateType: null,
								};

								return (
									<AssetCard
										asset={assetFromBond}
										isHighlighted={bond.id === highlightedId}
										key={bond.id}
									/>
								);
							})
						)}
					</div>
				</SectionLayout>
			</div>

			<div id="section-bond-analytics" className="scroll-mt-20">
				<BondAnalyticsSection
					seriesByFilter={seriesByFilter}
					transactions={bondTransactions}
					assets={bondAssetsForAnalytics}
					globalTotalValue={globalTotalValue}
				/>
			</div>

			<div id="section-bond-inflation" className="scroll-mt-20">
				<SectionLayout
					title="Tarcza Antyinflacyjna"
					titleIcon={ShieldCheck}
					subtitle="Ochrona siły nabywczej"
					description="Porównanie uśrednionego oprocentowania Twojego portfela obligacji z oficjalnymi odczytami inflacji GUS. Sprawdź, czy generujesz realny zysk."
				>
					<InflationShieldClient
						inflationData={inflationHistory}
						bonds={bonds}
					/>
				</SectionLayout>
			</div>

			{/* MAIN SECTION (Ledger table and action button) */}
			<div id="section-bond-ledger" className="scroll-mt-20">
				<SectionLayout
					title="Portfel Obligacji"
					titleIcon={Landmark}
					subtitle="Analiza bezpiecznych aktywów"
					description="Tabela przedstawia wszystkie obligacje skarbowe z Twojego portfela, posegregowane rodzajami i aktualizowane z uwzględnieniem narosłych odsetek."
					action={
						<Button
							asChild
							className="bg-[color-mix(in_srgb,var(--theme-primary),black_10%)] text-white hover:bg-[color-mix(in_srgb,var(--theme-primary),black_10%)] hover:opacity-90 hover:shadow-[0_4px_20px_var(--theme-soft)] cursor-pointer font-bold rounded-xl shadow-sm transition-all h-10 px-5"
						>
							<Link
								href={`/dashboard/${id}/add-asset?cat=BONDS&source=bonds`}
								className="flex items-center gap-2"
							>
								<Plus className="w-4 h-4" />
								Dodaj Serię
							</Link>
						</Button>
					}
				>
					{isEmpty ? (
						<PortfolioEmptyState variant="BONDS" portfolioId={id} />
					) : (
						<div className="w-full overflow-x-auto no-scrollbar rounded-2xl border border-t-border bg-t-bg-panel shadow-sm p-1 md:p-0">
							<BondLedgerTable
								initialBonds={bonds}
								portfolioId={id}
								allPortfolios={allPortfoliosWithCash}
							/>
						</div>
					)}
				</SectionLayout>
			</div>
		</div>
	);
}
