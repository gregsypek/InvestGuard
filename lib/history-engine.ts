// lib/history-engine.ts

import { PortfolioWithAssets } from "@/lib/types";
import { SimulatedSnapshot } from "@/components/ui/useDashboardData";
import { db } from "@/lib/db";
import { rebuildPortfolioHistory } from "@/lib/portfolio-replay";

export async function getPortfolioSnapshotsHistory(
	portfolios: PortfolioWithAssets[],
	_searchParams?: { range?: string; from?: string; to?: string },
	_userId?: string,
): Promise<{
	simulatedSnapshots: SimulatedSnapshot[];
	realSnapshots: SimulatedSnapshot[];
	oldestRealSnapshotDate: Date;
}> {
	if (!portfolios || portfolios.length === 0) {
		return {
			simulatedSnapshots: [],
			realSnapshots: [],
			oldestRealSnapshotDate: new Date(),
		};
	}

	const portfolioIds = portfolios.map((p) => p.id);

	// 1. Check earliest transaction date vs earliest snapshot date per portfolio
	const [txBounds, snapBounds] = await Promise.all([
		db.transactionHistory.groupBy({
			by: ["portfolioId"],
			where: { portfolioId: { in: portfolioIds } },
			_min: { executedAt: true },
			_count: { id: true },
		}),
		db.portfolioSnapshot.groupBy({
			by: ["portfolioId"],
			where: { portfolioId: { in: portfolioIds } },
			_min: { date: true },
			_count: { id: true },
		}),
	]);

	const snapByPortfolio = new Map(snapBounds.map((s) => [s.portfolioId, s]));

	// 2. Auto-rebuild historical snapshots concurrently for portfolios missing retroactive TWR data
	const portfoliosToRebuild = txBounds
		.filter((txStat) => {
			if (txStat._count.id === 0 || !txStat._min.executedAt) return false;
			const snapStat = snapByPortfolio.get(txStat.portfolioId);
			const earliestTxDay = txStat._min.executedAt.toISOString().slice(0, 10);
			const earliestSnapDay = snapStat?._min.date?.toISOString().slice(0, 10);

			return (
				!snapStat ||
				snapStat._count.id === 0 ||
				!earliestSnapDay ||
				earliestSnapDay > earliestTxDay
			);
		})
		.map((txStat) => txStat.portfolioId);

	if (portfoliosToRebuild.length > 0) {
		await Promise.all(
			portfoliosToRebuild.map((portfolioId) =>
				rebuildPortfolioHistory(portfolioId),
			),
		);
	}

	// 3. Fetch complete reconstructed daily snapshots from earliest operation to today
	const rawSnapshots = await db.portfolioSnapshot.findMany({
		where: { portfolioId: { in: portfolioIds } },
		orderBy: { date: "asc" },
	});

	const realSnapshots: SimulatedSnapshot[] = rawSnapshots.map((s) => ({
		id: s.id,
		portfolioId: s.portfolioId,
		date: s.date.toISOString().slice(0, 10),
		totalValue: s.totalValue,
		investedValue: s.investedValue,
		dailyChange: s.dailyProfit,
		isPositive: s.dailyProfit >= 0,
		externalCashFlow: s.externalCashFlow,
		dailyTwrReturn: s.dailyTwrReturn,
		twrIndex: s.twrIndex,
	}));

	const oldestRealSnapshotDate =
		rawSnapshots.length > 0 ? rawSnapshots[0].date : new Date();

	return {
		// Both REAL and SIMULATED use exact historical market prices & TWR series
		simulatedSnapshots: realSnapshots,
		realSnapshots,
		oldestRealSnapshotDate,
	};
}
