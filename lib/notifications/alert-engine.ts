import { AlertSeverity } from "@prisma/client";
import { db } from "@/lib/db";

interface CandidateAlert {
	portfolioId?: string;
	severity: AlertSeverity;
	category: "BONDS" | "REBALANCING" | "PLANS" | "DRAWDOWN" | "BOND_RATES";
	title: string;
	message: string;
	actionUrl?: string;
	dedupeKey: string;
	shouldEmail: boolean;
}

// Helper returning ISO week key e.g. "2026-W49" for weekly deduplication
function getWeekKey(date: Date): string {
	const d = new Date(
		Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()),
	);
	const dayNum = d.getUTCDay() || 7;
	d.setUTCDate(d.getUTCDate() + 4 - dayNum);
	const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
	const weekNo = Math.ceil(
		((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7,
	);
	return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export async function syncUserAlerts(userId: string) {
	const today = new Date();
	const currentYearMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
	const weekKey = getWeekKey(today);

	const thirtyDaysAgo = new Date(today);
	thirtyDaysAgo.setDate(today.getDate() - 30);

	const sevenDaysAgo = new Date(today);
	sevenDaysAgo.setDate(today.getDate() - 7);

	// Fetch user alert preferences, portfolios, recent snapshots, and recent bond rate updates in parallel
	const [user, portfolios, recentBondConfigs] = await Promise.all([
		db.user.findUnique({
			where: { id: userId },
			select: {
				alertBonds: true,
				alertRebalancing: true,
				alertPlans: true,
			},
		}),
		db.portfolio.findMany({
			where: { userId },
			include: {
				assets: true,
				investmentPlans: {
					where: {
						isExecuted: false,
						plannedDate: currentYearMonth,
					},
				},
				snapshots: {
					where: { date: { gte: thirtyDaysAgo } },
					orderBy: { date: "asc" },
					select: {
						totalValue: true,
						investedValue: true,
						date: true,
					},
				},
			},
		}),
		db.bondSeriesConfig.findMany({
			where: { updatedAt: { gte: sevenDaysAgo } },
			orderBy: { updatedAt: "desc" },
		}),
	]);

	if (!user || portfolios.length === 0) return [];

	const candidates: CandidateAlert[] = [];

	// Extract bond prefixes owned by user (e.g. "EDO", "TOS", "COI")
	const ownedBondPrefixes = new Set<string>();
	for (const p of portfolios) {
		for (const a of p.assets) {
			if (a.category === "BONDS" && a.ticker) {
				ownedBondPrefixes.add(a.ticker.slice(0, 3).toUpperCase());
			}
		}
	}

	// 1. NEW BOND SERIES RATES (INFO in-app when admin updates BondSeriesConfig)
	if (
		user.alertBonds &&
		recentBondConfigs.length > 0 &&
		ownedBondPrefixes.size > 0
	) {
		const matchingConfigs = recentBondConfigs.filter((cfg) =>
			ownedBondPrefixes.has(cfg.seriesCode.slice(0, 3).toUpperCase()),
		);

		for (const cfg of matchingConfigs) {
			const marginText =
				cfg.margin !== null ? ` + ${cfg.margin.toFixed(2)}% marży` : " (stałe)";
			candidates.push({
				severity: "INFO",
				category: "BOND_RATES",
				title: `Nowa oferta obligacji: ${cfg.seriesCode}`,
				message: `Oprocentowanie w 1. roku wynosi ${cfg.firstYearRate.toFixed(2)}%${marginText}. Sprawdź opłacalność rolowania.`,
				actionUrl: "/bond-reports",
				dedupeKey: `BOND_RATE:${cfg.seriesCode}:${cfg.updatedAt.toISOString().slice(0, 10)}`,
				shouldEmail: false,
			});
		}
	}

	for (const portfolio of portfolios) {
		const totalValue = portfolio.assets.reduce(
			(sum, a) => sum + (a.currentValue || 0),
			0,
		);

		// 2. BOND MATURITY WATCHDOG (30 days & 7 days)
		if (user.alertBonds) {
			for (const asset of portfolio.assets) {
				if (asset.category !== "BONDS" || !asset.maturityDate) continue;
				const daysToMaturity = Math.ceil(
					(asset.maturityDate.getTime() - today.getTime()) /
						(1000 * 60 * 60 * 24),
				);

				if (daysToMaturity > 0 && daysToMaturity <= 30) {
					const isUrgent = daysToMaturity <= 7;
					candidates.push({
						portfolioId: portfolio.id,
						severity: isUrgent ? "CRITICAL" : "WARNING",
						category: "BONDS",
						title: `Wykup obligacji za ${daysToMaturity} dni (${portfolio.name})`,
						message: `${asset.name}${asset.ticker ? ` (${asset.ticker})` : ""} zapada ${asset.maturityDate.toLocaleDateString("pl-PL")}. Szacowana wartość: ${asset.currentValue.toLocaleString("pl-PL", { minimumFractionDigits: 2 })} PLN.`,
						actionUrl: `/bond-reports/${portfolio.id}`,
						dedupeKey: `BOND_MATURITY:${asset.id}:${isUrgent ? "7D" : "30D"}`,
						shouldEmail: daysToMaturity === 30 || daysToMaturity === 7,
					});
				}
			}
		}

		// 3. REBALANCING DEVIATION WATCHDOG (>= 7 percentage points)
		if (user.alertRebalancing && totalValue > 0) {
			const targetMap: Record<string, number> = {
				BONDS: portfolio.targetBonds,
				DEVELOPED: portfolio.targetDeveloped,
				EMERGING: portfolio.targetEmerging,
				GOLD: portfolio.targetGold,
				BOOSTER: portfolio.targetBooster,
				CASH: portfolio.targetCash,
				CRYPTO: portfolio.targetCrypto,
				COMMODITIES: portfolio.targetCommodities,
				REAL_ESTATE: portfolio.targetRealEstate,
				CUSTOM: portfolio.targetCustom,
			};

			const deviations: string[] = [];
			const DEVIATION_THRESHOLD = 7.0;

			for (const [category, target] of Object.entries(targetMap)) {
				const categoryValue = portfolio.assets
					.filter((a) => a.category === category)
					.reduce((sum, a) => sum + (a.currentValue || 0), 0);
				const currentPct = (categoryValue / totalValue) * 100;

				// Skip categories that are neither targeted nor currently held
				if (target === 0 && currentPct === 0) continue;

				if (Math.abs(currentPct - target) >= DEVIATION_THRESHOLD) {
					deviations.push(
						`${category}: ${currentPct.toFixed(1)}% (cel ${target}%)`,
					);
				}
			}

			if (deviations.length > 0) {
				candidates.push({
					portfolioId: portfolio.id,
					severity: "WARNING",
					category: "REBALANCING",
					title: `Wymagany rebalancing: ${portfolio.name}`,
					message: `Odchylenie powyżej ${DEVIATION_THRESHOLD} p.p. w kategoriach: ${deviations.join(", ")}.`,
					actionUrl: `/dashboard/${portfolio.id}#section-rebalancing`,
					dedupeKey: `REBALANCE:${portfolio.id}:${weekKey}`,
					shouldEmail: true,
				});
			}
		}

		// 4. INVESTMENT PLAN DISCIPLINE (Active from 20th day of the month)
		if (
			user.alertPlans &&
			today.getDate() >= 20 &&
			portfolio.investmentPlans.length > 0
		) {
			const totalPlanned = portfolio.investmentPlans.reduce(
				(sum, p) => sum + p.value,
				0,
			);
			candidates.push({
				portfolioId: portfolio.id,
				severity: "WARNING",
				category: "PLANS",
				title: `Niezrealizowany plan (${currentYearMonth}) — ${portfolio.name}`,
				message: `Pozostało ${portfolio.investmentPlans.length} pozycji do zakupu na łączną kwotę ${totalPlanned.toLocaleString("pl-PL")} PLN.`,
				actionUrl: `/planner?portfolioId=${portfolio.id}`,
				dedupeKey: `PLAN_DUE:${portfolio.id}:${currentYearMonth}`,
				shouldEmail: today.getDate() === 25,
			});
		}

		// 5. PORTFOLIO DRAWDOWN >= 20% OVER LAST 30 DAYS (Cash-flow adjusted)
		if (portfolio.snapshots.length >= 2) {
			const oldest = portfolio.snapshots[0];
			const latest = portfolio.snapshots[portfolio.snapshots.length - 1];

			if (oldest.totalValue > 0) {
				const netCashFlow = latest.investedValue - oldest.investedValue;
				const marketChange =
					latest.totalValue - oldest.totalValue - netCashFlow;
				const drawdownPct = (marketChange / oldest.totalValue) * 100;

				if (drawdownPct <= -20) {
					candidates.push({
						portfolioId: portfolio.id,
						severity: "CRITICAL",
						category: "DRAWDOWN",
						title: `Spadek portfela o ${Math.abs(drawdownPct).toFixed(1)}% (30 dni)`,
						message: `Portfel "${portfolio.name}" stracił ${Math.abs(marketChange).toLocaleString("pl-PL", { maximumFractionDigits: 0 })} PLN wyniku rynkowego w ciągu ostatnich 30 dni.`,
						actionUrl: `/dashboard/${portfolio.id}#section-daily-pnl`,
						dedupeKey: `DRAWDOWN_20:${portfolio.id}:${currentYearMonth}`,
						shouldEmail: true,
					});
				}
			}
		}
	}

	// Insert new notifications idempotently (ignores already created dedupeKeys)
	if (candidates.length > 0) {
		await db.notification.createMany({
			data: candidates.map(({ shouldEmail: _unused, ...alert }) => ({
				userId,
				...alert,
			})),
			skipDuplicates: true,
		});
	}

	// Return notifications that still need to be sent by email
	return db.notification.findMany({
		where: {
			userId,
			emailedAt: null,
			dedupeKey: {
				in: candidates.filter((c) => c.shouldEmail).map((c) => c.dedupeKey),
			},
		},
	});
}
