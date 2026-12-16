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
	purchases: number;
}

export interface SnapshotAnalyticsInput {
	date: Date | string;
	totalValue: number;
	investedValue: number;
	twrIndex?: number | null;
	isSimulated?: boolean;
}

/**
 * EN: Builds monthly capital growth and true compounded TWR (%) from PortfolioSnapshot records
 * PL: Buduje miesięczny wzrost kapitału oraz prawdziwy składany TWR (%) ze snapshotów portfela
 */
export const prepareSnapshotAreaAnalytics = (
	snapshots: SnapshotAnalyticsInput[],
): AreaChartPoint[] => {
	if (!Array.isArray(snapshots) || snapshots.length === 0) return [];

	const realSnapshots = snapshots.filter((s) => !s.isSimulated);
	const source = realSnapshots.length > 0 ? realSnapshots : snapshots;

	const sorted = [...source].sort(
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

/**
 * EN: Solves for the time-weighted monthly return rate r that reconciles monthly cash flows with ending value
 * PL: Wyznacza miesięczną stopę zwrotu r ważoną czasem przepływów kapitałowych
 */
function solveTimeWeightedMonthlyRate(
	netFlows: number[],
	endingValue: number,
): number {
	const totalNetIn = netFlows.reduce((s, f) => s + f, 0);
	if (endingValue <= 0 || totalNetIn <= 0) return 0;

	const M = netFlows.length;
	const project = (r: number) =>
		netFlows.reduce((sum, flow, idx) => {
			const periods = M - idx;
			return sum + flow * Math.pow(1 + r, periods);
		}, 0);

	let low = -0.95;
	let high = 2.0;

	for (let i = 0; i < 40; i++) {
		const mid = (low + high) / 2;
		if (project(mid) < endingValue) {
			low = mid;
		} else {
			high = mid;
		}
	}

	return (low + high) / 2;
}

export const prepareChartAnalytics = (
	transactions: Transaction[],
	roiFactor: number,
) => {
	const sortedTx = [...transactions].sort(
		(a, b) =>
			new Date(a.executedAt).getTime() - new Date(b.executedAt).getTime(),
	);

	const monthlyMap: Record<
		number,
		{
			label: string;
			monthShort: string;
			sortKey: number;
			deposits: number;
			withdrawals: number;
			purchases: number;
			sameMonthSalesPool: number;
			sameMonthCashDeposits: number;
			bookedCashTransfers: number;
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
				purchases: 0,
				sameMonthSalesPool: 0,
				sameMonthCashDeposits: 0,
				bookedCashTransfers: 0,
			};
		}
		return monthlyMap[sortKey];
	};

	sortedTx.forEach((t) => {
		const date = new Date(t.executedAt);
		const bucket = getBucket(date);
		const val = Math.abs(Number(t.executedValue)) || 0;
		const txType = String(t.type).toUpperCase();
		const isCashRow = t.category === "CASH";

		// Internal CASH deduction created when booking a plan from CASH
		if (
			isCashRow &&
			txType === "SELL" &&
			t.rationale?.startsWith("Transfer środków na:")
		) {
			bucket.bookedCashTransfers += val;
			return;
		}

		if (txType === "DEPOSIT" || (isCashRow && txType === "BUY")) {
			bucket.deposits += val;
			bucket.sameMonthCashDeposits += val;
		} else if (txType === "WITHDRAWAL" || (isCashRow && txType === "SELL")) {
			bucket.withdrawals += val;
			bucket.sameMonthCashDeposits = Math.max(
				0,
				bucket.sameMonthCashDeposits - val,
			);
		} else if (txType === "INTEREST") {
			// Internal dividends/interest can fund same-month purchases without counting as external deposits
			bucket.sameMonthCashDeposits += val;
		} else if (!isCashRow && txType === "SELL") {
			// Offset purchases within the same calendar month (SELL -> BUY rotation)
			bucket.sameMonthSalesPool += val;
		} else if (!isCashRow && txType === "BUY") {
			bucket.purchases += val;

			// 1. If funded via explicit CASH transfer from planner, it was already deposited into CASH
			if (bucket.bookedCashTransfers > 0.01) {
				const usedFromTransfer = Math.min(bucket.bookedCashTransfers, val);
				bucket.bookedCashTransfers -= usedFromTransfer;
				const uncoveredByTransfer = val - usedFromTransfer;
				if (uncoveredByTransfer > 0.01) {
					bucket.deposits += uncoveredByTransfer;
				}
				return;
			}

			// 2. Retail Treasury bonds (PKO BP) bought directly from bank account are direct external inflows
			if (t.category === "BONDS") {
				bucket.deposits += val;
				return;
			}

			// 3. Offset against same-month asset sales first (SELL -> BUY reinvestment rotation)
			const usedFromSameMonthSales = Math.min(bucket.sameMonthSalesPool, val);
			bucket.sameMonthSalesPool -= usedFromSameMonthSales;
			const afterSalesOffset = val - usedFromSameMonthSales;

			// 4. Offset against same-month CASH deposits (already counted when deposited to broker)
			const usedFromMonthCash = Math.min(
				bucket.sameMonthCashDeposits,
				afterSalesOffset,
			);
			bucket.sameMonthCashDeposits -= usedFromMonthCash;

			// 5. Any remaining purchase value is a direct external capital inflow
			const newExternalDeposit = afterSalesOffset - usedFromMonthCash;
			if (newExternalDeposit > 0.01) {
				bucket.deposits += newExternalDeposit;
			}
		}
	});

	const sortedBuckets = Object.values(monthlyMap).sort(
		(a, b) => a.sortKey - b.sortKey,
	);

	// Reconcile unspent same-month SELL proceeds as outflows (avoiding double-counting explicit CASH withdrawals)
	sortedBuckets.forEach((bucket) => {
		const unrecordedSalesOutflow = Math.max(
			0,
			bucket.sameMonthSalesPool - bucket.withdrawals,
		);
		if (unrecordedSalesOutflow > 0.01) {
			bucket.withdrawals += unrecordedSalesOutflow;
		}
	});

	const netFlows = sortedBuckets.map((b) => b.deposits - b.withdrawals);
	const totalNetCapital = Math.max(
		0,
		netFlows.reduce((s, f) => s + f, 0),
	);
	const impliedEndingValue = totalNetCapital * (roiFactor > 0 ? roiFactor : 1);

	const timeWeightedMonthlyRate = solveTimeWeightedMonthlyRate(
		netFlows,
		impliedEndingValue,
	);

	let cumulative = 0;
	let runningValue = 0;
	let compoundedTwrIndex = 1.0;

	const areaPoints: AreaChartPoint[] = sortedBuckets.map((bucket) => {
		const netFlow = bucket.deposits - bucket.withdrawals;
		cumulative = Math.max(0, cumulative + netFlow);

		if (runningValue + netFlow > 0) {
			compoundedTwrIndex *= 1 + timeWeightedMonthlyRate;
			runningValue = Math.max(
				0,
				(runningValue + netFlow) * (1 + timeWeightedMonthlyRate),
			);
		}

		const twrPct = (compoundedTwrIndex - 1) * 100;

		return {
			name: bucket.label,
			wkład: Math.round(cumulative),
			wycena: Math.round(runningValue),
			stopaZwrotu: Number(twrPct.toFixed(2)),
		};
	});

	const barPoints: BarChartPoint[] = sortedBuckets.map((bucket) => ({
		month: bucket.monthShort,
		deposits: Math.round(bucket.deposits),
		withdrawals: Math.round(bucket.withdrawals),
		purchases: Math.round(bucket.purchases),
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
