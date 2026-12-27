import { getCachedSession, getCachedUser } from "@/app/lib/data/session-cache";

import PortfolioEmptyState from "@/components/PortfolioEmptyState";
import PortfoliosClientView from "@/components/ui/PortfolioClientView";
import { db } from "@/lib/db";
import { getActivePortfolioId } from "@/lib/session";
import { getGlobalStats } from "@/lib/calculations";
import { getPortfolioSnapshotsHistory } from "@/lib/history-engine";
import { redirect } from "next/navigation";

interface Props {
	searchParams: Promise<{
		portfolioId?: string;
		range?: string;
		from?: string;
		to?: string;
	}>;
}

export default async function PortfoliosPage({ searchParams }: Props) {
	// Resolve deduplicated session and route searchParams concurrently
	const [session, resolvedSearchParams] = await Promise.all([
		getCachedSession(),
		searchParams,
	]);

	if (!session?.user?.id) {
		redirect("/sign-in");
	}

	const userId = session.user.id;
	const isFromOverview = resolvedSearchParams?.from === "overview";
	const historySearchParams = isFromOverview
		? { ...resolvedSearchParams, from: undefined }
		: resolvedSearchParams;

	// Fetch portfolios, deduplicated user profile (defaultPortfolioId), and active portfolio ID in parallel
	const [portfolios, user, rawPortfolioId] = await Promise.all([
		db.portfolio.findMany({
			where: { userId },
			include: {
				assets: true,
				transactionHistories: {
					orderBy: { executedAt: "desc" },
					take: 300,
					select: {
						id: true,
						type: true,
						assetName: true,
						ticker: true,
						executedValue: true,
						category: true,
						executedAt: true,
						quantity: true,
						portfolioId: true,
					},
				},
			},
			orderBy: { createdAt: "desc" },
		}),
		getCachedUser(userId),
		getActivePortfolioId(Promise.resolve(resolvedSearchParams)),
	]);

	if (portfolios.length === 0) {
		return <PortfolioEmptyState variant="PORTFOLIOS" />;
	}

	const activePortfolio = portfolios.find((p) => p.id === rawPortfolioId);
	const portfolioId = activePortfolio ? rawPortfolioId : null;
	const { totalValue, portfoliosCount, assetsCount, categoryTotals } =
		getGlobalStats(portfolios as any);

	// Fetch range-scoped history and full snapshot series concurrently
	const portfolioIds = portfolios.map((p) => p.id);
	const [
		{ simulatedSnapshots, realSnapshots, oldestRealSnapshotDate },
		fullSnapshots,
	] = await Promise.all([
		getPortfolioSnapshotsHistory(portfolios, historySearchParams, userId),
		portfolioIds.length > 0
			? db.portfolioSnapshot.findMany({
					where: { portfolioId: { in: portfolioIds } },
					orderBy: { date: "asc" },
					select: {
						portfolioId: true,
						date: true,
						totalValue: true,
						investedValue: true,
						externalCashFlow: true,
						dailyProfit: true,
						dailyTwrReturn: true,
						twrIndex: true,
					},
				})
			: Promise.resolve([]),
	]);

	return (
		<div className="space-y-10">
			<PortfoliosClientView
				portfolios={portfolios as any}
				portfolioId={portfolioId ?? undefined}
				categoryTotals={categoryTotals}
				realSnapshots={realSnapshots}
				snapshots={simulatedSnapshots}
				oldestRealSnapshotDate={oldestRealSnapshotDate}
				globalStats={{
					totalValue,
					portfoliosCount,
					assetsCount,
				}}
				defaultPortfolioId={user?.defaultPortfolioId}
				fromOverview={isFromOverview}
				fullSnapshots={fullSnapshots}
			/>
		</div>
	);
}
