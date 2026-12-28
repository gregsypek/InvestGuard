// lib/bond-calculations.ts

import { db } from "./db";

export interface BondConfigDict {
	[seriesCode: string]: { firstYearRate: number; margin: number | null };
}

export interface InflationDict {
	[yearMonth: string]: number; // e.g. "2026-06": 2.5
}

export function calculateLiveBondValue(
	investedCapital: number,
	fallbackInterestRate: number,
	purchaseDate: string | Date,
	seriesCode: string = "UNKNOWN",
	inflationRates: InflationDict = {},
	bondConfigs: BondConfigDict = {},
	asOfDate: Date = new Date(),
): { value: number; currentRate: number } {
	const purchase = new Date(purchaseDate);
	const now = new Date(asOfDate);

	// EN: Load series config (match exact emission code like EDO1236 first, then base prefix EDO)
	const normalizedSeries = seriesCode.trim().toUpperCase();
	const baseSeries = normalizedSeries.replace(/\d+$/, "");
	const config = bondConfigs[normalizedSeries] ?? bondConfigs[baseSeries];
	const firstYearRate = config ? config.firstYearRate : fallbackInterestRate;

	// EN: Guard against invalid purchase date in DB
	if (isNaN(purchase.getTime())) {
		return { value: investedCapital, currentRate: firstYearRate };
	}

	// EN: If bond purchase date is after the evaluated date
	if (now.getTime() < purchase.getTime()) {
		return { value: investedCapital, currentRate: firstYearRate };
	}

	let currentCapital = investedCapital;

	let currentPeriodStart = new Date(purchase);
	let currentPeriodEnd = new Date(purchase);
	currentPeriodEnd.setFullYear(currentPeriodStart.getFullYear() + 1);

	let yearCounter = 1;
	let currentRate = firstYearRate / 100;

	// EN: 1. Compound interest for completed annual periods
	while (now.getTime() > currentPeriodEnd.getTime()) {
		currentCapital += currentCapital * currentRate;

		currentPeriodStart.setFullYear(currentPeriodStart.getFullYear() + 1);
		currentPeriodEnd.setFullYear(currentPeriodEnd.getFullYear() + 1);
		yearCounter++;

		currentRate = determineRateForYear(
			yearCounter,
			currentPeriodStart,
			config,
			inflationRates,
			firstYearRate,
		);
	}

	// EN: 2. Determine interest rate for the active annual period
	currentRate = determineRateForYear(
		yearCounter,
		currentPeriodStart,
		config,
		inflationRates,
		firstYearRate,
	);

	// EN: 3. Accrue daily interest within the active period
	const daysInCurrentYear = getDaysBetween(
		currentPeriodStart,
		currentPeriodEnd,
	);
	const elapsedDays = getDaysBetween(currentPeriodStart, now);

	if (daysInCurrentYear === 0) {
		return {
			value: Number(currentCapital.toFixed(2)),
			currentRate: Number((currentRate * 100).toFixed(2)),
		};
	}

	const currentInterest =
		currentCapital * currentRate * (elapsedDays / daysInCurrentYear);

	return {
		value: Number((currentCapital + currentInterest).toFixed(2)),
		currentRate: Number((currentRate * 100).toFixed(2)),
	};
}

function determineRateForYear(
	yearIndex: number,
	anniversaryDate: Date,
	config: { firstYearRate: number; margin: number | null } | undefined,
	inflationRates: InflationDict,
	fallbackRate: number,
): number {
	if (yearIndex === 1 || !config || config.margin === null) {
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
	const d = new Date(anniversary);
	// Pin day to 1 before shifting months to avoid overflow (e.g. Apr 30 -> Feb 30 -> Mar 2)
	d.setDate(1);
	d.setMonth(d.getMonth() - 2);
	const yyyy = d.getFullYear();
	const mm = String(d.getMonth() + 1).padStart(2, "0");
	return `${yyyy}-${mm}`;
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
