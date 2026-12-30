// lib/bond-calculations.ts

import { BOND_DURATIONS } from "./constants";
import { db } from "./db";

export interface BondConfigDict {
	[seriesCode: string]: { firstYearRate: number; margin: number | null };
}

export interface InflationDict {
	[yearMonth: string]: number; // e.g. "2026-06": 2.5
}

export interface BondCalculationOptions {
	// Keep completed simple-interest payouts in total value unless coupons are logged separately as INTEREST tx
	includePaidOutInterest?: boolean;
}

const NON_COMPOUNDING_SERIES = new Set(["COI", "DOR", "ROR", "OTS"]);
const INFLATION_INDEXED_SERIES = new Set(["COI", "ROS", "EDO", "ROD"]);

export function calculateLiveBondValue(
	investedCapital: number,
	fallbackInterestRate: number,
	purchaseDate: string | Date,
	seriesCode: string = "UNKNOWN",
	inflationRates: InflationDict = {},
	bondConfigs: BondConfigDict = {},
	asOfDate: Date = new Date(),
	options: BondCalculationOptions = {},
): { value: number; currentRate: number } {
	const purchase = new Date(purchaseDate);
	const now = new Date(asOfDate);
	const includePaidOutInterest = options.includePaidOutInterest ?? true;

	// Load series config (match exact emission code like EDO1236 first, then base prefix EDO)
	const normalizedSeries = seriesCode.split("_")[0].trim().toUpperCase();
	const baseSeries = normalizedSeries.replace(/\d+$/, "");
	const config = bondConfigs[normalizedSeries] ?? bondConfigs[baseSeries];
	const firstYearRate = config ? config.firstYearRate : fallbackInterestRate;

	const isCompounding = !NON_COMPOUNDING_SERIES.has(baseSeries);
	const isInflationIndexed = INFLATION_INDEXED_SERIES.has(baseSeries);

	// Guard against invalid purchase date in DB
	if (Number.isNaN(purchase.getTime())) {
		return { value: investedCapital, currentRate: firstYearRate };
	}

	// If bond purchase date is after the evaluated date
	if (now.getTime() < purchase.getTime()) {
		return { value: investedCapital, currentRate: firstYearRate };
	}

	// Cap interest accrual at bond maturity date when duration is known
	const durationYears = BOND_DURATIONS[baseSeries];
	let maturityDate: Date | null = null;
	if (durationYears && durationYears > 0) {
		maturityDate =
			durationYears < 1
				? addMonthsClamped(purchase, Math.round(durationYears * 12))
				: addYearsClamped(purchase, Math.floor(durationYears));
	}

	const effectiveNow =
		maturityDate && now.getTime() > maturityDate.getTime() ? maturityDate : now;

	let currentCapital = investedCapital;
	let simpleAccruedInterest = 0;

	let yearCounter = 1;
	let currentPeriodStart = new Date(purchase.getTime());
	let currentPeriodEnd = addYearsClamped(purchase, 1);
	let currentRate = firstYearRate / 100;

	// 1. Process completed annual periods
	while (effectiveNow.getTime() > currentPeriodEnd.getTime()) {
		if (isCompounding) {
			currentCapital += currentCapital * currentRate;
		} else if (includePaidOutInterest) {
			simpleAccruedInterest += investedCapital * currentRate;
		}

		yearCounter++;
		currentPeriodStart = addYearsClamped(purchase, yearCounter - 1);
		currentPeriodEnd = addYearsClamped(purchase, yearCounter);

		currentRate = determineRateForYear(
			yearCounter,
			currentPeriodStart,
			config,
			inflationRates,
			firstYearRate,
			isInflationIndexed,
		);
	}

	// 2. Accrue daily interest within the active period
	const daysInCurrentYear = getDaysBetween(
		currentPeriodStart,
		currentPeriodEnd,
	);
	const elapsedDays = Math.min(
		daysInCurrentYear,
		getDaysBetween(currentPeriodStart, effectiveNow),
	);

	if (daysInCurrentYear === 0) {
		return {
			value: Number((currentCapital + simpleAccruedInterest).toFixed(2)),
			currentRate: Number((currentRate * 100).toFixed(2)),
		};
	}

	const accrualBase = isCompounding ? currentCapital : investedCapital;
	const currentInterest =
		accrualBase * currentRate * (elapsedDays / daysInCurrentYear);

	return {
		value: Number(
			(currentCapital + simpleAccruedInterest + currentInterest).toFixed(2),
		),
		currentRate: Number((currentRate * 100).toFixed(2)),
	};
}

function determineRateForYear(
	yearIndex: number,
	anniversaryDate: Date,
	config: { firstYearRate: number; margin: number | null } | undefined,
	inflationRates: InflationDict,
	fallbackRate: number,
	isInflationIndexed: boolean,
): number {
	if (
		yearIndex === 1 ||
		!isInflationIndexed ||
		!config ||
		config.margin === null
	) {
		return fallbackRate / 100;
	}

	const lookupMonth = getGusInflationMonth(anniversaryDate);

	if (inflationRates[lookupMonth] === undefined) {
		return fallbackRate / 100;
	}

	const inflation = inflationRates[lookupMonth];
	const calculatedRate = Math.max(0, inflation + config.margin);

	return calculatedRate / 100;
}
function getGusInflationMonth(anniversary: Date): string {
	const d = new Date(anniversary.getTime());
	// Pin day to 1 before shifting months to avoid overflow (e.g. Apr 30 -> Feb 30 -> Mar 2)
	d.setUTCDate(1);
	d.setUTCMonth(d.getUTCMonth() - 2);
	const yyyy = d.getUTCFullYear();
	const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
	return `${yyyy}-${mm}`;
}

function addYearsClamped(base: Date, years: number): Date {
	const d = new Date(base.getTime());
	const targetMonth = d.getUTCMonth();
	d.setUTCFullYear(d.getUTCFullYear() + years);
	// Clamp leap day (e.g. Feb 29 -> Feb 28 in non-leap years)
	if (d.getUTCMonth() !== targetMonth) {
		d.setUTCDate(0);
	}
	return d;
}

function addMonthsClamped(base: Date, months: number): Date {
	const d = new Date(base.getTime());
	const originalDay = d.getUTCDate();
	d.setUTCDate(1);
	d.setUTCMonth(d.getUTCMonth() + months);
	const lastDayOfMonth = new Date(
		Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
	).getUTCDate();
	d.setUTCDate(Math.min(originalDay, lastDayOfMonth));
	return d;
}

function getDaysBetween(date1: Date, date2: Date): number {
	const ONE_DAY = 1000 * 60 * 60 * 24;
	return Math.round(Math.abs((date2.getTime() - date1.getTime()) / ONE_DAY));
}

export async function getBondDictionaries() {
	const [rawInflation, rawConfigs] = await Promise.all([
		db.inflationRate.findMany(),
		db.bondSeriesConfig.findMany(),
	]);

	const inflationMap = rawInflation.reduce(
		(acc, item) => {
			acc[item.yearMonth] = item.value;
			return acc;
		},
		{} as Record<string, number>,
	);

	const configMap = rawConfigs.reduce(
		(acc, item) => {
			acc[item.seriesCode.trim().toUpperCase()] = {
				firstYearRate: item.firstYearRate,
				margin: item.margin,
			};
			return acc;
		},
		{} as Record<string, { firstYearRate: number; margin: number | null }>,
	);

	return { inflationMap, configMap };
}
