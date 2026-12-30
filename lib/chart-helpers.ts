// lib/chart-helpers.ts
import { Transaction } from "./types";

export interface AreaChartPoint {
	name: string;
	wkład: number;
	wycena: number;
	stopaZwrotu: number;
	sortKey?: number;
}

export interface BarChartPoint {
	month: string;
	deposits: number;
	withdrawals: number;
	purchases: number;
	sortKey?: number;
}

export interface SnapshotAnalyticsInput {
	date: Date | string;
	totalValue: number;
	investedValue: number;
	twrIndex?: number | null;
	isSimulated?: boolean;
}

export interface PortfolioSnapshotRecord extends SnapshotAnalyticsInput {
	portfolioId: string;
	externalCashFlow?: number | null;
	dailyProfit?: number | null;
	dailyTwrReturn?: number | null;
}

/**
 * EN: Aggregates per-portfolio PortfolioSnapshot records into a single combined daily TWR series
 * PL: Agreguje snapshoty wielu portfeli w jedną dzienną serię wyceny, wkładu i ważonego TWR
 */
export const aggregatePortfolioSnapshots = (
	snapshots: PortfolioSnapshotRecord[],
): SnapshotAnalyticsInput[] => {
	if (!Array.isArray(snapshots) || snapshots.length === 0) return [];

	const realSnapshots = snapshots.filter((s) => !s.isSimulated);
	const source = realSnapshots.length > 0 ? realSnapshots : snapshots;

	const sorted = [...source].sort(
		(a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
	);

	// Group snapshots by local calendar day (YYYY-MM-DD)
	const byDate = new Map<
		string,
		{ date: Date; rows: Map<string, PortfolioSnapshotRecord> }
	>();

	sorted.forEach((snap) => {
		const d = new Date(snap.date);
		const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
		let bucket = byDate.get(dateKey);
		if (!bucket) {
			bucket = { date: d, rows: new Map<string, PortfolioSnapshotRecord>() };
			byDate.set(dateKey, bucket);
		}
		bucket.date = d;
		bucket.rows.set(snap.portfolioId, snap);
	});

	const dateKeys = Array.from(byDate.keys()).sort();
	const lastState = new Map<string, PortfolioSnapshotRecord>();
	let combinedTwrIndex = 1.0;

	return dateKeys.map((dateKey, idx) => {
		const bucket = byDate.get(dateKey)!;
		let dayProfit = 0;
		let dayBase = 0;

		// Portfolios without a snapshot today carry forward their prior valuation with zero profit
		lastState.forEach((prev, portfolioId) => {
			if (!bucket.rows.has(portfolioId)) {
				dayBase += Number(prev.totalValue) || 0;
			}
		});

		bucket.rows.forEach((snap, portfolioId) => {
			const isNew = !lastState.has(portfolioId);
			const prevVal = isNew
				? 0
				: Number(lastState.get(portfolioId)?.totalValue) || 0;
			const currentVal = Number(snap.totalValue) || 0;
			const cashFlow = Number(snap.externalCashFlow) || 0;

			if (
				typeof snap.dailyProfit === "number" &&
				Number.isFinite(snap.dailyProfit)
			) {
				const profit = snap.dailyProfit;
				// Exclude a brand-new portfolio funded today with 0 profit so it does not dilute existing portfolios
				if (!(isNew && Math.abs(profit) < 0.01)) {
					let base = currentVal - profit;
					if (base <= 0 && prevVal > 0) base = prevVal;
					dayProfit += profit;
					dayBase += Math.max(0, base);
				}
			} else if (!isNew) {
				const profit = currentVal - prevVal - cashFlow;
				const base = prevVal + Math.max(0, cashFlow);
				dayProfit += profit;
				dayBase += Math.max(0, base);
			}

			lastState.set(portfolioId, snap);
		});

		let totalValue = 0;
		let investedValue = 0;
		lastState.forEach((snap) => {
			totalValue += Number(snap.totalValue) || 0;
			investedValue += Number(snap.investedValue) || 0;
		});

		if (idx === 0) {
			if (bucket.rows.size === 1) {
				const onlySnap = Array.from(bucket.rows.values())[0];
				combinedTwrIndex =
					typeof onlySnap.twrIndex === "number" &&
					Number.isFinite(onlySnap.twrIndex)
						? onlySnap.twrIndex
						: 1.0;
			} else {
				combinedTwrIndex = 1.0;
			}
		} else if (dayBase > 0.01) {
			const dailyReturn = dayProfit / dayBase;
			if (dailyReturn > -0.95 && dailyReturn < 5.0) {
				combinedTwrIndex *= 1 + dailyReturn;
			}
		}

		return {
			date: bucket.date,
			totalValue,
			investedValue,
			twrIndex: combinedTwrIndex,
		};
	});
};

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

	return buckets.map(({ label, sortKey, snap }) => {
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
			sortKey,
		};
	});
};

/**
 * EN: Builds a continuous monthly cash balance series from cash-flow bar points (no TWR calculation)
 * PL: Buduje ciągłą miesięczną serię salda gotówki na podstawie przepływów (bez kalkulacji TWR)
 */
export const prepareCashBalanceAnalytics = (
	barPoints: BarChartPoint[],
): AreaChartPoint[] => {
	if (!Array.isArray(barPoints) || barPoints.length === 0) return [];

	const hasSortKeys = barPoints.every(
		(pt) => typeof pt.sortKey === "number" && Number.isFinite(pt.sortKey),
	);

	// Fallback if sortKey is missing on incoming bar points
	if (!hasSortKeys) {
		let runningBalance = 0;
		return barPoints.map((pt) => {
			runningBalance = Math.max(
				0,
				runningBalance + pt.deposits - pt.withdrawals,
			);
			return {
				name: pt.month,
				wkład: Math.round(runningBalance),
				wycena: Math.round(runningBalance),
				stopaZwrotu: 0,
			};
		});
	}

	const netByMonth = new Map<number, number>();
	let minKey = Infinity;
	let maxKey = -Infinity;

	barPoints.forEach((pt) => {
		const key = pt.sortKey as number;
		netByMonth.set(
			key,
			(netByMonth.get(key) ?? 0) + pt.deposits - pt.withdrawals,
		);
		if (key < minKey) minKey = key;
		if (key > maxKey) maxKey = key;
	});

	let year = Math.floor(minKey / 100);
	let month = minKey % 100;
	const endYear = Math.floor(maxKey / 100);
	const endMonth = maxKey % 100;

	let balance = 0;
	const points: AreaChartPoint[] = [];

	while (year < endYear || (year === endYear && month <= endMonth)) {
		const currentKey = year * 100 + month;
		const netFlow = netByMonth.get(currentKey) ?? 0;
		balance = Math.max(0, balance + netFlow);

		const label = new Date(year, month, 1).toLocaleDateString("pl-PL", {
			month: "2-digit",
			year: "2-digit",
		});

		points.push({
			name: label,
			wkład: Math.round(balance),
			wycena: Math.round(balance),
			stopaZwrotu: 0,
			sortKey: currentKey,
		});

		month += 1;
		if (month > 11) {
			month = 0;
			year += 1;
		}
	}

	return points;
};

/**
 * EN: Sums monthly bar cash flows computed independently per portfolio
 * PL: Sumuje miesięczne przepływy wyliczone niezależnie dla każdego portfela
 */
export const mergePortfolioBarPoints = (
	groups: BarChartPoint[][],
): BarChartPoint[] => {
	if (!Array.isArray(groups) || groups.length === 0) return [];
	if (groups.length === 1) return groups[0];

	const merged = new Map<
		number,
		{
			month: string;
			sortKey: number;
			deposits: number;
			withdrawals: number;
			purchases: number;
		}
	>();

	groups.forEach((pts) => {
		pts.forEach((pt) => {
			if (typeof pt.sortKey !== "number") return;
			const existing = merged.get(pt.sortKey);
			if (existing) {
				existing.deposits += pt.deposits;
				existing.withdrawals += pt.withdrawals;
				existing.purchases += pt.purchases;
			} else {
				merged.set(pt.sortKey, {
					month: pt.month,
					sortKey: pt.sortKey,
					deposits: pt.deposits,
					withdrawals: pt.withdrawals,
					purchases: pt.purchases,
				});
			}
		});
	});

	return Array.from(merged.values())
		.sort((a, b) => a.sortKey - b.sortKey)
		.map(({ sortKey, month, deposits, withdrawals, purchases }) => ({
			sortKey,
			month,
			deposits: Math.round(deposits),
			withdrawals: Math.round(withdrawals),
			purchases: Math.round(purchases),
		}));
};

/**
 * EN: Merges per-portfolio area chart fallback series while carrying forward prior months
 * PL: Łączy zapasowe serie wzrostu wielu portfeli z przeniesieniem ostatnich wartości
 */
export const mergePortfolioAreaPoints = (
	groups: AreaChartPoint[][],
): AreaChartPoint[] => {
	if (!Array.isArray(groups) || groups.length === 0) return [];
	if (groups.length === 1) return groups[0];

	const monthMeta = new Map<number, string>();
	const groupMaps = groups.map((pts) => {
		const map = new Map<number, AreaChartPoint>();
		pts.forEach((pt) => {
			if (typeof pt.sortKey !== "number") return;
			monthMeta.set(pt.sortKey, pt.name);
			map.set(pt.sortKey, pt);
		});
		return map;
	});

	const sortedKeys = Array.from(monthMeta.keys()).sort((a, b) => a - b);
	const lastPoints = new Array<AreaChartPoint | null>(groups.length).fill(null);

	return sortedKeys.map((sortKey) => {
		let totalWklad = 0;
		let totalWycena = 0;

		groupMaps.forEach((map, idx) => {
			const current = map.get(sortKey);
			if (current) lastPoints[idx] = current;
			const active = lastPoints[idx];
			if (active) {
				totalWklad += active.wkład;
				totalWycena += active.wycena;
			}
		});

		const returnPct =
			totalWklad > 0 ? ((totalWycena - totalWklad) / totalWklad) * 100 : 0;

		return {
			name: monthMeta.get(sortKey) || "",
			wkład: Math.round(totalWklad),
			wycena: Math.round(totalWycena),
			stopaZwrotu: Number(returnPct.toFixed(2)),
			sortKey,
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

	const getSortKey = (rawDate: Date | string) => {
		const d = new Date(rawDate);
		return d.getFullYear() * 100 + d.getMonth();
	};

	const getPairKey = (t: Transaction) =>
		`${getSortKey(t.executedAt)}_${Math.round(Math.abs(Number(t.executedValue) || 0) * 100)}`;

	// Symmetrically pair internal BONDS SELL -> CASH BUY rows within the same portfolio and month
	const taggedBondSells = new Map<string, number[]>();
	const untaggedBondSells = new Map<string, number[]>();

	sortedTx.forEach((t, idx) => {
		const r = t.rationale ?? "";
		if (
			t.category === "BONDS" &&
			String(t.type).toUpperCase() === "SELL" &&
			!r.startsWith("[WYPŁATA POZA PORTFEL]") &&
			!r.startsWith("[TRANSFER ZEWNĘTRZNY")
		) {
			const key = getPairKey(t);
			const targetMap = r.startsWith("[TRANSFER WEWNĘTRZNY]")
				? taggedBondSells
				: untaggedBondSells;
			const queue = targetMap.get(key) ?? [];
			queue.push(idx);
			targetMap.set(key, queue);
		}
	});

	const pairedBondSellIndices = new Set<number>();
	const internalCashBuyIndices = new Set<number>();

	// Pass 1: explicitly tagged internal bond redemption inflows
	sortedTx.forEach((t, idx) => {
		const r = t.rationale ?? "";
		if (
			t.category === "CASH" &&
			String(t.type).toUpperCase() === "BUY" &&
			r.startsWith("[TRANSFER WEWNĘTRZNY] Wpływ ze sprzedaży obligacji")
		) {
			const key = getPairKey(t);
			const taggedQueue = taggedBondSells.get(key);
			const untaggedQueue = untaggedBondSells.get(key);
			if (taggedQueue && taggedQueue.length > 0) {
				pairedBondSellIndices.add(taggedQueue.shift()!);
			} else if (untaggedQueue && untaggedQueue.length > 0) {
				pairedBondSellIndices.add(untaggedQueue.shift()!);
			}
			internalCashBuyIndices.add(idx);
		}
	});

	// Pass 2: legacy untagged bond redemption inflows matching an eligible BONDS SELL in the same month
	sortedTx.forEach((t, idx) => {
		const r = t.rationale ?? "";
		if (
			t.category === "CASH" &&
			String(t.type).toUpperCase() === "BUY" &&
			r.startsWith("Wpływ ze sprzedaży obligacji")
		) {
			const key = getPairKey(t);
			const untaggedQueue = untaggedBondSells.get(key);
			if (untaggedQueue && untaggedQueue.length > 0) {
				pairedBondSellIndices.add(untaggedQueue.shift()!);
				internalCashBuyIndices.add(idx);
			}
		}
	});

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

	sortedTx.forEach((t, idx) => {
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

		// Internal BONDS -> CASH inflow funds same-month purchases without counting as a new external deposit
		if (internalCashBuyIndices.has(idx)) {
			bucket.sameMonthCashDeposits += val;
			return;
		}

		// Paired internal BONDS SELL already credited CASH above (skip from unspent sales pool)
		if (pairedBondSellIndices.has(idx)) {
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
			sortKey: bucket.sortKey,
		};
	});

	const barPoints: BarChartPoint[] = sortedBuckets.map((bucket) => ({
		month: bucket.monthShort,
		deposits: Math.round(bucket.deposits),
		withdrawals: Math.round(bucket.withdrawals),
		purchases: Math.round(bucket.purchases),
		sortKey: bucket.sortKey,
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
