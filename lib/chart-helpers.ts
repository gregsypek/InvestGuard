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
		// INTEREST and UPDATE events are ignored for external cash-flow calculations
	});

	const sortedBuckets = Object.values(monthlyMap).sort(
		(a, b) => a.sortKey - b.sortKey,
	);

	// If portfolio has no CASH ledger rows, uninvested SELL proceeds count as withdrawn capital
	if (!hasExplicitCashLedger) {
		sortedBuckets.forEach((bucket) => {
			if (bucket.unspentSaleProceeds > 0.01) {
				bucket.withdrawals += bucket.unspentSaleProceeds;
			}
		});
	}

	let cumulative = 0;
	const totalMonths = sortedBuckets.length;

	const areaPoints: AreaChartPoint[] = sortedBuckets.map((bucket, idx) => {
		cumulative += bucket.deposits - bucket.withdrawals;
		const safeCumulative = Math.max(0, cumulative);

		const progress = totalMonths > 1 ? idx / (totalMonths - 1) : 1;
		const effectiveFactor =
			safeCumulative > 0 ? 1 + (roiFactor - 1) * progress : 1;
		const estimatedValue = safeCumulative * effectiveFactor;
		const returnPct =
			safeCumulative > 0
				? ((estimatedValue - safeCumulative) / safeCumulative) * 100
				: 0;

		return {
			name: bucket.label,
			wkład: Math.round(safeCumulative),
			wycena: Math.round(estimatedValue),
			stopaZwrotu: Number(returnPct.toFixed(2)),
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
