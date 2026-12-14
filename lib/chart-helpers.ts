// lib/chart-helpers.ts
import { Transaction } from "./types";

export interface AreaChartPoint {
	name: string;
	wkład: number;
	wycena: number;
	stopaZwrotu: number;
}

export interface BarChartPoint {
	month: string;
	deposits: number;
	withdrawals: number;
}

export interface SnapshotAnalyticsInput {
	date: Date | string;
	totalValue: number;
	investedValue: number;
	twrIndex?: number | null;
}

/**
 * EN: Builds monthly capital growth and true compounded TWR (%) from PortfolioSnapshot records
 * PL: Buduje miesięczny wzrost kapitału oraz prawdziwy składany TWR (%) ze snapshotów portfela
 */
export const prepareSnapshotAreaAnalytics = (
	snapshots: SnapshotAnalyticsInput[],
): AreaChartPoint[] => {
	if (!Array.isArray(snapshots) || snapshots.length === 0) return [];

	const sorted = [...snapshots].sort(
		(a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
	);

	// Keep the last snapshot of each calendar month (month-end valuation & TWR)
	const monthlyEndMap = new Map<
		number,
		{ label: string; sortKey: number; snap: SnapshotAnalyticsInput }
	>();

	sorted.forEach((snap) => {
		const d = new Date(snap.date);
		const sortKey = d.getFullYear() * 100 + d.getMonth();
		const label = d.toLocaleDateString("pl-PL", {
			month: "2-digit",
			year: "2-digit",
		});
		monthlyEndMap.set(sortKey, { label, sortKey, snap });
	});

	const buckets = Array.from(monthlyEndMap.values()).sort(
		(a, b) => a.sortKey - b.sortKey,
	);

	return buckets.map(({ label, snap }) => {
		const twrIdx =
			typeof snap.twrIndex === "number" && Number.isFinite(snap.twrIndex)
				? snap.twrIndex
				: 1.0;
		const twrPct = (twrIdx - 1) * 100;

		return {
			name: label,
			wkład: Math.round(Number(snap.investedValue) || 0),
			wycena: Math.round(Number(snap.totalValue) || 0),
			stopaZwrotu: Number(twrPct.toFixed(2)),
		};
	});
};

export const prepareChartAnalytics = (
	transactions: Transaction[],
	roiFactor: number,
) => {
	// Exclude internal cash transfers created when auto-booking plans from CASH
	const relevantTx = transactions.filter(
		(t) =>
			!(
				t.category === "CASH" &&
				t.type === "SELL" &&
				t.rationale?.startsWith("Transfer środków na:")
			),
	);

	const sortedTx = [...relevantTx].sort(
		(a, b) =>
			new Date(a.executedAt).getTime() - new Date(b.executedAt).getTime(),
	);

	const hasExplicitCashLedger = sortedTx.some((t) => {
		const txType = String(t.type).toUpperCase();
		return (
			t.category === "CASH" || txType === "DEPOSIT" || txType === "WITHDRAWAL"
		);
	});

	const monthlyMap: Record<
		number,
		{
			label: string;
			monthShort: string;
			sortKey: number;
			deposits: number;
			withdrawals: number;
			unspentSaleProceeds: number;
		}
	> = {};

	const getBucket = (date: Date) => {
		const sortKey = date.getFullYear() * 100 + date.getMonth();
		if (!monthlyMap[sortKey]) {
			monthlyMap[sortKey] = {
				label: date.toLocaleDateString("pl-PL", {
					month: "2-digit",
					year: "2-digit",
				}),
				monthShort: date.toLocaleDateString("pl-PL", {
					month: "short",
					year: "2-digit",
				}),
				sortKey,
				deposits: 0,
				withdrawals: 0,
				unspentSaleProceeds: 0,
			};
		}
		return monthlyMap[sortKey];
	};

	// Track internal reinvestable cash pool so SELL -> BUY rotations do not inflate deposits
	let reinvestableCash = 0;

	sortedTx.forEach((t) => {
		const date = new Date(t.executedAt);
		const bucket = getBucket(date);
		const val = Math.abs(Number(t.executedValue)) || 0;
		const txType = String(t.type).toUpperCase();
		const isCashRow = t.category === "CASH";

		if (txType === "DEPOSIT" || (isCashRow && txType === "BUY")) {
			bucket.deposits += val;
			reinvestableCash += val;
		} else if (txType === "WITHDRAWAL" || (isCashRow && txType === "SELL")) {
			bucket.withdrawals += val;
			reinvestableCash = Math.max(0, reinvestableCash - val);
		} else if (!isCashRow && txType === "SELL") {
			reinvestableCash += val;
			bucket.unspentSaleProceeds += val;
		} else if (!isCashRow && txType === "BUY") {
			const usedFromPool = Math.min(reinvestableCash, val);
			reinvestableCash -= usedFromPool;

			const usedFromMonthSales = Math.min(bucket.unspentSaleProceeds, val);
			bucket.unspentSaleProceeds -= usedFromMonthSales;

			const newExternalCapital = val - usedFromPool;
			if (newExternalCapital > 0.01) {
				bucket.deposits += newExternalCapital;
			}
		}
	});

	const sortedBuckets = Object.values(monthlyMap).sort(
		(a, b) => a.sortKey - b.sortKey,
	);

	if (!hasExplicitCashLedger) {
		sortedBuckets.forEach((bucket) => {
			if (bucket.unspentSaleProceeds > 0.01) {
				bucket.withdrawals += bucket.unspentSaleProceeds;
			}
		});
	}

	// Compute geometric monthly return so TWR compounds across active months
	const activeMonthsCount = Math.max(1, sortedBuckets.length);
	const safeRoiFactor = roiFactor > 0 ? roiFactor : 1;
	const geometricMonthlyRate =
		Math.pow(safeRoiFactor, 1 / activeMonthsCount) - 1;

	let cumulative = 0;
	let compoundedTwrIndex = 1.0;

	const areaPoints: AreaChartPoint[] = sortedBuckets.map((bucket) => {
		cumulative += bucket.deposits - bucket.withdrawals;
		const safeCumulative = Math.max(0, cumulative);

		if (safeCumulative > 0) {
			compoundedTwrIndex *= 1 + geometricMonthlyRate;
		}

		const estimatedValue = safeCumulative * compoundedTwrIndex;
		const twrPct = (compoundedTwrIndex - 1) * 100;

		return {
			name: bucket.label,
			wkład: Math.round(safeCumulative),
			wycena: Math.round(estimatedValue),
			stopaZwrotu: Number(twrPct.toFixed(2)),
		};
	});

	const barPoints: BarChartPoint[] = sortedBuckets.map((bucket) => ({
		month: bucket.monthShort,
		deposits: Math.round(bucket.deposits),
		withdrawals: Math.round(bucket.withdrawals),
	}));

	return { areaPoints, barPoints };
};

/**
 * EN: Calculates the projection of reaching a financial goal
 * PL: Oblicza projekcję osiągnięcia celu finansowego
 */
export const calculateGoalProjection = (
	currentValue: number,
	targetValue: number,
	monthlyDeposit: number,
	annualReturn: number = 0.07,
) => {
	const monthlyRate = annualReturn / 12;
	const projectionData = [];
	let balance = currentValue;
	let month = 0;

	while (balance < targetValue && month < 480) {
		if (month % 12 === 0 || balance >= targetValue) {
			projectionData.push({
				month: month,
				label: `Rok ${Math.floor(month / 12)}`,
				wartość: Math.round(balance),
				cel: targetValue,
			});
		}

		balance = balance * (1 + monthlyRate) + monthlyDeposit;
		month++;
	}

	projectionData.push({
		month: month,
		label: "CEL",
		wartość: Math.round(balance),
		cel: targetValue,
	});

	return {
		projectionData,
		monthsToGoal: month,
		yearsToGoal: (month / 12).toFixed(1),
	};
};
