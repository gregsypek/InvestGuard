// import { getCachedSession, getCachedUser } from "@/lib/data/session-cache";

import { getCachedSession, getCachedUser } from "../lib/data/session-cache";

import GuestOnboarding from "@/components/GuestOnboarding";
import { UserDashboard } from "@/components/UserDashboard";
import { db } from "@/lib/db";
import { getPortfolioSnapshotsHistory } from "../../lib/history-engine";
import { syncBondsWithMarket } from "@/lib/actions/bond-actions";
import { unstable_cache } from "next/cache";

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ [key: string]: string | undefined }>;

// Cache 5-year market index & observed asset history for 1 hour (drastically cuts Neon egress)
const getCachedMarketHistory = unstable_cache(
	async (symbols: string[]) => {
		if (symbols.length === 0) return {};

		const marketHistoryStartDate = new Date();
		marketHistoryStartDate.setFullYear(
			marketHistoryStartDate.getFullYear() - 5,
		);

		const rawIndexHistory = await db.indexHistory.findMany({
			where: {
				symbol: { in: symbols },
				date: { gte: marketHistoryStartDate },
			},
			orderBy: { date: "asc" },
			select: {
				symbol: true,
				date: true,
				closePrice: true,
			},
		});

		const indexQuotesHistory: Record<string, Record<string, number>> = {};
		symbols.forEach((symbol) => {
			indexQuotesHistory[symbol] = {};
		});

		rawIndexHistory.forEach((record) => {
			const dateStr = record.date.toISOString().split("T")[0];
			if (indexQuotesHistory[record.symbol]) {
				indexQuotesHistory[record.symbol][dateStr] = record.closePrice;
			}
		});

		return indexQuotesHistory;
	},
	["dashboard-market-history-5y-v3"],
	{
		revalidate: 3600, // 1 hour
		tags: ["market-history", "indices"],
	},
);

export default async function HomePage(props: { searchParams: SearchParams }) {
	const searchParams = await props.searchParams;
	const session = await getCachedSession();

	if (!session?.user?.id) {
		return <GuestOnboarding />;
	}

	const userId = session.user.id;

	// Fetch portfolios + deduplicated user record in parallel
	const [portfolios, dbUser] = await Promise.all([
		db.portfolio.findMany({
			where: { userId },
			include: {
				assets: true,
				// Limit transaction history payload on dashboard to recent records
				transactionHistories: {
					orderBy: { executedAt: "desc" },
					// take: 150,
				},
			},
		}),
		getCachedUser(userId),
	]);

	// Only sync portfolios that actually hold treasury bonds
	const bondPortfolioIds = portfolios
		.filter((p) => p.assets.some((a) => a.category === "BONDS"))
		.map((p) => p.id);

	const allAssets = portfolios.flatMap((p) => p.assets);
	const userIndices = dbUser?.observedIndices || [];

	const observedAssetTickers = allAssets
		.filter((a) => a.isObserved && a.ticker)
		.map((a) => a.ticker as string);

	const combinedSymbolsForHistory = Array.from(
		new Set([...userIndices, ...observedAssetTickers]),
	).sort();

	// Run bond sync + snapshot history in parallel with market indices & cached 5Y history
	const [snapshotsResult, dbIndices, indexQuotesHistory] = await Promise.all([
		(async () => {
			if (bondPortfolioIds.length > 0) {
				await Promise.all(
					bondPortfolioIds.map((portfolioId) =>
						syncBondsWithMarket(portfolioId),
					),
				);
			}
			return getPortfolioSnapshotsHistory(portfolios, searchParams, userId);
		})(),
		userIndices.length > 0
			? db.marketIndex.findMany({
					where: { symbol: { in: userIndices } },
					select: {
						symbol: true,
						dailyChange: true,
						updatedAt: true,
					},
				})
			: Promise.resolve([]),
		getCachedMarketHistory(combinedSymbolsForHistory),
	]);

	const { simulatedSnapshots, realSnapshots } = snapshotsResult;

	let latestUpdate = new Date(0);
	const indexQuotes: Record<string, number> = {};

	dbIndices.forEach((idx) => {
		indexQuotes[idx.symbol] = idx.dailyChange;
		if (idx.updatedAt > latestUpdate) latestUpdate = idx.updatedAt;
	});

	allAssets.forEach((asset) => {
		if (asset.updatedAt > latestUpdate) latestUpdate = asset.updatedAt;
	});

	const lastUpdated =
		latestUpdate.getTime() > 0 ? latestUpdate.toISOString() : null;

	return (
		<UserDashboard
			portfolios={portfolios}
			snapshots={simulatedSnapshots}
			realSnapshots={realSnapshots}
			userIndices={userIndices}
			indexQuotes={indexQuotes}
			indexQuotesHistory={indexQuotesHistory}
			lastUpdated={lastUpdated}
			currentRange={searchParams.range || "1M"}
			role={session.user.role}
		/>
	);
}
