import { Activity, Banknote, ChartArea, ListOrdered } from "lucide-react";
import { SectionNavTabs, SectionTab } from "@/components/shared/SectionNavTabs";

import { AlphaHeader } from "@/components/AlphaHeader";
import AlphaLedgerTable from "@/components/AlphaLedgerTable";
import { AlphaPnLClient } from "@/components/alpha/AlphaPnLClient";
import { AlphaStressTest } from "@/components/alpha/AlphaStressTest";
import { InteractiveChartSection } from "@/components/InteractiveChartSection";
import { SectionLayout } from "@/components/shared/SectionLayout";
import { db } from "@/lib/db";
import { getActivePortfolioId } from "@/lib/session";
import { getCachedSession } from "@/app/lib/data/session-cache";
// import { getCachedSession } from "@/lib/data/session-cache";
import { getGuardedPortfolio } from "@/components/shared/portfolio-guard";
import { redirect } from "next/navigation";
import { unstable_cache } from "next/cache";

// Sections mapped to the Alpha view blocks
const ALPHA_SECTIONS: SectionTab[] = [
	{ id: "section-alpha-analytics", label: "Analityka", iconName: "ChartArea" },
	{ id: "section-alpha-daily-pnl", label: "Wynik", iconName: "Banknote" },
	{
		id: "section-alpha-stress-test",
		label: "Stress Test",
		iconName: "Activity",
	},
	{ id: "section-alpha-ledger", label: "Pozycje", iconName: "ListOrdered" },
];

// Cached snapshot query selecting only required numeric fields to minimize database egress
const getCachedAlphaSnapshots = unstable_cache(
	async (portfolioId: string) => {
		const rawSnapshots = await db.portfolioSnapshot.findMany({
			where: { portfolioId },
			orderBy: { date: "asc" },
			select: {
				date: true,
				totalValue: true,
				investedValue: true,
			},
		});

		let prevTotal = 0;
		let prevInvested = 0;

		return rawSnapshots.map((snap, index) => {
			const currentTotal = Number(snap.totalValue);
			const currentInvested = Number(snap.investedValue);
			const netCashFlow = currentInvested - prevInvested;
			const exactChangePLN = currentTotal - prevTotal - netCashFlow;

			prevTotal = currentTotal;
			prevInvested = currentInvested;

			return {
				date: snap.date.toISOString(),
				globalChangePLN: index === 0 ? 0 : exactChangePLN, // Volatility curve derived from the entire portfolio
				globalTotalValue: currentTotal,
			};
		});
	},
	["alpha-portfolio-snapshots"],
	{
		revalidate: 300, // Cache for 5 minutes
		tags: ["snapshots"],
	},
);

export default async function AlphaSelectionPage({
	searchParams,
}: {
	searchParams: Promise<{ portfolioId?: string }>;
}) {
	// Resolve deduplicated session and active portfolioId (from URL or cookie) in parallel
	const [session, preResolvedPortfolioId] = await Promise.all([
		getCachedSession(),
		getActivePortfolioId(searchParams),
	]);

	if (!session?.user?.id) redirect("/sign-in");

	// Fetch guarded portfolio concurrently with cached snapshots when portfolioId is already known
	const [guardedResult, preFetchedSnapshots] = await Promise.all([
		getGuardedPortfolio({
			searchParams,
			userId: session.user.id,
			transactionCategories: ["BOOSTER", "CRYPTO"],
		}),
		preResolvedPortfolioId
			? getCachedAlphaSnapshots(preResolvedPortfolioId)
			: Promise.resolve(null),
	]);

	const { portfolio, portfolioId, errorComponent } = guardedResult;

	if (errorComponent || !portfolio || !portfolioId) {
		return errorComponent;
	}

	// Fallback if portfolioId was auto-selected inside getGuardedPortfolio (single-portfolio user without cookie)
	const absoluteChartData =
		preFetchedSnapshots ?? (await getCachedAlphaSnapshots(portfolioId));

	// Prepare numeric fields for client components
	const formattedAssets = portfolio.assets.map((asset) => ({
		...asset,
		investedCapital: Number(asset.investedCapital),
		currentValue: Number(asset.currentValue),
		ticker: asset.ticker || null,
	}));

	const alphaTransactions = portfolio.transactionHistories.map((tx) => ({
		...tx,
		type: tx.type,
		executedValue: Number(tx.executedValue),
		ticker: tx.ticker || null,
	}));

	const globalTotalValue =
		formattedAssets.reduce((sum, a) => sum + a.currentValue, 0) || 1;

	// Extract only categories relevant to the Alpha section
	const alphaCategories = ["BOOSTER", "CRYPTO"];
	const alphaAssets = formattedAssets.filter((a) =>
		alphaCategories.includes(a.category),
	);

	return (
		<div>
			<AlphaHeader assets={alphaAssets} globalTotalValue={globalTotalValue} />

			<SectionNavTabs sections={ALPHA_SECTIONS} />

			{/* MAIN SECTION: Analytics and Interactive Chart */}
			<div id="section-alpha-analytics" className="scroll-mt-20">
				<SectionLayout
					title="Analityka Wyników Alpha"
					titleIcon={ChartArea}
					subtitle="Wydajność strategii"
					description="Wizualizacja trendu wartości oraz historia wpłat dla kapitału podwyższonego ryzyka (Booster i Krypto)."
				>
					<div className="w-full bg-t-bg-panel border border-t-border rounded-2xl p-4 sm:p-6 lg:p-8 shadow-sm">
						<InteractiveChartSection
							transactions={alphaTransactions}
							assets={alphaAssets}
						/>
					</div>
				</SectionLayout>
			</div>

			{/* SECTION: Nominal Daily PnL with hybrid calculation */}
			<div id="section-alpha-daily-pnl" className="scroll-mt-20">
				<SectionLayout
					title="Nominalny Wynik Dzienny"
					titleIcon={Banknote}
					subtitle="Faktyczna kwota wypracowana na rynku"
					description="Wykres przedstawia dokładną kwotę w PLN, o jaką zmieniła się wartość Twoich aktywów danego dnia. Obliczenia ignorują wpłaty i wypłaty z tego dnia."
				>
					<AlphaPnLClient
						snapshotsData={absoluteChartData}
						transactions={alphaTransactions}
						assets={alphaAssets}
					/>
				</SectionLayout>
			</div>

			{/* SECTION: Market Shock Simulator (Stress Test) */}
			<div id="section-alpha-stress-test" className="scroll-mt-20">
				<SectionLayout
					title="Symulacja Szoków Rynkowych"
					titleIcon={Activity}
					subtitle="Stress-test portfela Alpha"
					description="Sprawdź, jak potencjalne tąpnięcia lub rajdy w wybranych sektorach wpłyną na Twoją ogólną wycenę i ROI."
				>
					<AlphaStressTest assets={alphaAssets} />
				</SectionLayout>
			</div>

			{/* SECTION: Ledger Table */}
			<div id="section-alpha-ledger" className="scroll-mt-20">
				<SectionLayout
					title="Szczegółowe Pozycje Alpha"
					titleIcon={ListOrdered}
					subtitle="Twoje aktywa Booster i Krypto"
					description="Lista wszystkich aktywów o podwyższonym ryzyku wraz z kluczowymi informacjami, zyskami i możliwością szybkiej edycji pozycji."
				>
					<div className="w-full overflow-x-auto no-scrollbar rounded-2xl border border-t-border bg-t-bg-panel shadow-sm p-1 md:p-0">
						<AlphaLedgerTable activeBoosterAssets={alphaAssets} />
					</div>
				</SectionLayout>
			</div>
		</div>
	);
}
