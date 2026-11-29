import { PlannerDashboardClient } from "@/components/planner/PlannerDashboardClient";
import { PlannerHeader } from "@/components/PlanerHeader";
import { db } from "@/lib/db";
import { getCachedSession } from "@/app/lib/data/session-cache";
// import { getCachedSession } from "@/lib/data/session-cache";
import { getGuardedPortfolio } from "@/components/shared/portfolio-guard";
import { redirect } from "next/navigation";

interface Props {
	searchParams: Promise<{ portfolioId?: string }>;
}

export default async function PlannerPage({ searchParams }: Props) {
	const session = await getCachedSession();

	if (!session?.user?.id) {
		redirect("/sign-in");
	}

	const userId = session.user.id;
	const now = new Date();
	const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

	// Run portfolio guard and all independent planner queries in parallel
	const [
		{ portfolio, errorComponent },
		allUserPortfolios,
		allPlans,
		currentMonthTransactions,
	] = await Promise.all([
		getGuardedPortfolio({
			searchParams,
			userId,
		}),
		db.portfolio.findMany({
			where: { userId },
			include: { assets: true },
		}),
		db.investmentPlan.findMany({
			where: {
				portfolio: { userId },
				isExecuted: false,
			},
			orderBy: [{ plannedDate: "asc" }, { createdAt: "desc" }],
			include: { portfolio: true },
		}),
		db.transactionHistory.findMany({
			where: {
				portfolio: { userId },
				type: "BUY",
				executedAt: { gte: firstDayOfMonth },
			},
			orderBy: { executedAt: "desc" },
		}),
	]);

	if (errorComponent || !portfolio) {
		return errorComponent;
	}

	// Derive CASH portfolio IDs in memory from already fetched portfolios/assets
	const cashPortfolioIds = allUserPortfolios
		.filter((p) => p.assets.some((a) => a.ticker === "CASH"))
		.map((p) => p.id);

	// Auto-roll overdue plans to the current month for display
	const currentYear = now.getFullYear();
	const currentMonth = now.getMonth() + 1;
	const currentMonthStr = `${currentYear}-${currentMonth.toString().padStart(2, "0")}`;

	const processedPlans = allPlans.map((plan) => {
		const [pYear, pMonth] = plan.plannedDate.split("-").map(Number);
		const isPast =
			pYear < currentYear || (pYear === currentYear && pMonth < currentMonth);

		return {
			...plan,
			plannedDate: isPast ? currentMonthStr : plan.plannedDate,
		};
	});

	const totalPlannedValue = processedPlans.reduce(
		(sum, plan) => sum + Number(plan.value),
		0,
	);

	// Compute monthly invested total directly from currentMonthTransactions (avoids extra DB aggregate query)
	const monthlyInvested = currentMonthTransactions.reduce(
		(sum, tx) => sum + Number(tx.executedValue || 0),
		0,
	);

	return (
		<div className="space-y-6 sm:space-y-8 animate-in fade-in duration-500 pb-24">
			<PlannerHeader
				initialTotalPlannedValue={totalPlannedValue}
				initialPlannedCount={processedPlans.length}
				portfolios={allUserPortfolios}
				plans={processedPlans}
				customBreadcrumbs={
					<nav
						key="planner-nav"
						className="flex items-center gap-1.5 text-[10px] sm:text-xs md:text-sm text-slate-400 italic mb-2"
					>
						<span>Planowanie</span>
						<span className="text-slate-500">/</span>
						<span className="text-theme-primary font-medium lowercase">
							Planer
						</span>
					</nav>
				}
			/>

			<PlannerDashboardClient
				portfolios={allUserPortfolios}
				plans={processedPlans}
				cashPortfolioIds={cashPortfolioIds}
				monthlyInvested={monthlyInvested}
				currentMonthTransactions={currentMonthTransactions}
				defaultPortfolioId={portfolio.id}
			/>
		</div>
	);
}
