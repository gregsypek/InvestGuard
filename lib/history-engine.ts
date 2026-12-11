import { SimulatedSnapshot } from "@/components/ui/useDashboardData";
import { db } from "@/lib/db";
import { rebuildPortfolioHistory } from "@/lib/portfolio-replay";

export async function getPortfolioSnapshotsHistory(
	portfolios: Array<{ id: string }>,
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
	const todayStr = new Date().toISOString().slice(0, 10);

	// Check transaction bounds, existing snapshot bounds, and whether any snapshot still has unmigrated legacy defaults
	const [txBounds, snapBounds, legacyCountByPortfolio] = await Promise.all([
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
			_max: { date: true },
			_count: { id: true },
		}),
		db.portfolioSnapshot.groupBy({
			by: ["portfolioId"],
			where: {
				portfolioId: { in: portfolioIds },
				investedValue: 0,
				totalValue: { gt: 0 },
			},
			_count: { id: true },
		}),
	]);

	const snapByPortfolio = new Map(snapBounds.map((s) => [s.portfolioId, s]));
	const legacyMap = new Map(
		legacyCountByPortfolio.map((l) => [l.portfolioId, l._count.id]),
	);

	const portfoliosToRebuild = txBounds
		.filter((txStat) => {
			if (txStat._count.id === 0 || !txStat._min.executedAt) return false;
			const snapStat = snapByPortfolio.get(txStat.portfolioId);
			const earliestTxDay = txStat._min.executedAt.toISOString().slice(0, 10);
			const earliestSnapDay = snapStat?._min.date?.toISOString().slice(0, 10);
			const latestSnapDay = snapStat?._max.date?.toISOString().slice(0, 10);
			const hasLegacyZeroInvested =
				(legacyMap.get(txStat.portfolioId) ?? 0) > 0;

			return (
				!snapStat ||
				snapStat._count.id === 0 ||
				!earliestSnapDay ||
				earliestSnapDay > earliestTxDay ||
				!latestSnapDay ||
				latestSnapDay < todayStr ||
				hasLegacyZeroInvested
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
		simulatedSnapshots: realSnapshots,
		realSnapshots,
		oldestRealSnapshotDate,
	};
}
