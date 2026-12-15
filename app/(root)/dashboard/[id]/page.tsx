import { calculateGapAnalysis, getPortfolioStats } from "@/lib/calculations";
import {
	calculateLiveBondValue,
	getBondDictionaries,
} from "@/lib/bond-calculations";

import { DashboardBreadcrumbs } from "@/components/DashboardBreadcrumbs";
import DashboardClientView from "@/components/ui/DashboardClientView";
import DashboardGoal from "@/components/DashboardGoal";
import { DashboardHeader } from "@/components/DashboardHeader";
import { db } from "@/lib/db";
import { getCachedSession } from "@/app/lib/data/session-cache";
// import { getCachedSession } from "@/lib/data/session-cache";
import { getGuardedPortfolio } from "@/components/shared/portfolio-guard";
import { getPortfolioSnapshotsHistory } from "@/lib/history-engine";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

interface Props {
	params: Promise<{ id: string }>;
	searchParams: Promise<{ range?: string; from?: string; to?: string }>;
}

export default async function DashboardPage({ params, searchParams }: Props) {
	// Resolve deduplicated session alongside route params in parallel
	const [session, resolvedSearchParams, { id }] = await Promise.all([
		getCachedSession(),
		searchParams,
		params,
	]);

	if (!session?.user?.id) redirect("/sign-in");

	const userId = session.user.id;
	const isFromOverview = resolvedSearchParams?.from === "overview";
	const historySearchParams = isFromOverview
		? { ...resolvedSearchParams, from: undefined }
		: resolvedSearchParams;

	// Fetch active portfolio, cash-target portfolios, and full snapshot history concurrently
	const [guardedResult, allPortfoliosWithCash, fullSnapshots] =
		await Promise.all([
			getGuardedPortfolio({
				searchParams: Promise.resolve({ portfolioId: id }),
				userId,
			}),
			db.portfolio.findMany({
				where: { userId, targetCash: { gt: 0 } },
				select: { id: true, name: true },
			}),
			db.portfolioSnapshot.findMany({
				where: { portfolioId: id },
				orderBy: { date: "asc" },
				select: {
					date: true,
					totalValue: true,
					investedValue: true,
					twrIndex: true,
				},
			}),
		]);

	if (guardedResult.errorComponent || !guardedResult.portfolio) {
		return guardedResult.errorComponent;
	}

	let portfolio = guardedResult.portfolio;
	const hasBonds = portfolio.assets.some((a) => a.category === "BONDS");

	// Only load bond inflation/config dictionaries when the portfolio actually holds bonds
	if (hasBonds) {
		const { inflationMap, configMap } = await getBondDictionaries();
		portfolio = {
			...portfolio,
			assets: portfolio.assets.map((asset) => {
				if (asset.category === "BONDS") {
					const cleanTicker = asset.ticker
						? asset.ticker.split("_")[0]
						: "UNKNOWN";
					const calculated = calculateLiveBondValue(
						Number(asset.investedCapital),
						asset.interestRate ?? 0,
						asset.purchaseDate,
						cleanTicker,
						inflationMap,
						configMap,
					);
					return { ...asset, currentValue: calculated.value };
				}
				return asset;
			}),
		};
	}

	const portfolioStatus = calculateGapAnalysis(portfolio);

	const { simulatedSnapshots, realSnapshots, oldestRealSnapshotDate } =
		await getPortfolioSnapshotsHistory(
			[portfolio],
			historySearchParams,
			userId,
		);

	const { name, totalValue, progress, remaining, goal } =
		getPortfolioStats(portfolio);

	return (
		<div className="space-y-10">
			<DashboardHeader
				portfolio={portfolio}
				name={name}
				totalValue={totalValue}
				customBreadcrumbs={
					<DashboardBreadcrumbs
						name={name}
						key={id}
						id={id}
						fromOverview={isFromOverview}
					/>
				}
			/>

			{goal > 0 && (
				<DashboardGoal progress={progress} remaining={remaining} goal={goal} />
			)}

			<DashboardClientView
				portfolio={portfolio}
				portfolioStatus={portfolioStatus}
				allPortfoliosWithCash={allPortfoliosWithCash}
				transactions={portfolio.transactionHistories}
				snapshots={simulatedSnapshots}
				realSnapshots={realSnapshots}
				fullSnapshots={fullSnapshots}
				oldestRealSnapshotDate={oldestRealSnapshotDate}
			/>
		</div>
	);
}
