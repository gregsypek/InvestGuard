import { Activity, ListOrdered } from "lucide-react";
import { SectionNavTabs, SectionTab } from "@/components/shared/SectionNavTabs";

import { AlphaAnalyticsSection } from "@/components/alpha/AlphaAnalyticsSection";
import { AlphaHeader } from "@/components/AlphaHeader";
import AlphaLedgerTable from "@/components/AlphaLedgerTable";
import { AlphaStressTest } from "@/components/alpha/AlphaStressTest";
import { SectionLayout } from "@/components/shared/SectionLayout";
import { db } from "@/lib/db";
import { getActivePortfolioId } from "@/lib/session";
import { getCachedSession } from "@/app/lib/data/session-cache";
import { getGuardedPortfolio } from "@/components/shared/portfolio-guard";
import { redirect } from "next/navigation";
import { unstable_cache } from "next/cache";

const ALPHA_SECTIONS: SectionTab[] = [
	{ id: "section-alpha-analytics", label: "Analityka", iconName: "ChartArea" },
	{
		id: "section-alpha-stress-test",
		label: "Stress Test",
		iconName: "Activity",
	},
	{ id: "section-alpha-ledger", label: "Pozycje", iconName: "ListOrdered" },
];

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
				globalChangePLN: index === 0 ? 0 : exactChangePLN,
				globalTotalValue: currentTotal,
			};
		});
	},
	["alpha-portfolio-snapshots"],
	{
		revalidate: 300,
		tags: ["snapshots"],
	},
);

export default async function AlphaSelectionPage({
	searchParams,
}: {
	searchParams: Promise<{ portfolioId?: string }>;
}) {
	const [session, preResolvedPortfolioId] = await Promise.all([
		getCachedSession(),
		getActivePortfolioId(searchParams),
	]);

	if (!session?.user?.id) redirect("/sign-in");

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

	const absoluteChartData =
		preFetchedSnapshots ?? (await getCachedAlphaSnapshots(portfolioId));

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

	const globalTotalValue = formattedAssets.reduce(
		(sum, a) => sum + a.currentValue,
		0,
	);

	const alphaCategories = ["BOOSTER", "CRYPTO"];
	const alphaAssets = formattedAssets.filter((a) =>
		alphaCategories.includes(a.category),
	);

	return (
		<div>
			<AlphaHeader
				assets={alphaAssets}
				globalTotalValue={globalTotalValue}
				portfolioId={portfolioId}
			/>

			<SectionNavTabs sections={ALPHA_SECTIONS} />

			{/* MAIN SECTION: Unified Alpha Analytics (Daily PnL, Growth, Cashflows) */}
			<div id="section-alpha-analytics" className="scroll-mt-20">
				<AlphaAnalyticsSection
					snapshotsData={absoluteChartData}
					transactions={alphaTransactions}
					assets={alphaAssets}
					globalTotalValue={globalTotalValue}
				/>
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
					<AlphaLedgerTable activeBoosterAssets={alphaAssets} />
				</SectionLayout>
			</div>
		</div>
	);
}
