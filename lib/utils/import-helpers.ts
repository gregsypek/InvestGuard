// lib/utils/import-helpers.ts

/**
 * EN: Check whether an import error corresponds to an already existing record (duplicate)
 */
export function isDuplicateError(err: unknown): boolean {
	const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
	return (
		msg.includes("unique") ||
		msg.includes("duplicate") ||
		msg.includes("istnieje") ||
		msg.includes("dodane") ||
		msg.includes("zaimportowana")
	);
}

/**
 * EN: Subtract bond duration (in years, including fractional like 0.25 for OTS) without day overflow
 */
export function subtractBondDuration(
	expiryDate: Date,
	durationYears: number,
): Date {
	const d = new Date(expiryDate.getTime());
	const months = Math.round(durationYears * 12);
	const originalDay = d.getUTCDate();
	d.setUTCDate(1);
	d.setUTCMonth(d.getUTCMonth() - months);
	const lastDay = new Date(
		Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
	).getUTCDate();
	d.setUTCDate(Math.min(originalDay, lastDay));
	d.setUTCHours(0, 0, 0, 0);
	return d;
}
