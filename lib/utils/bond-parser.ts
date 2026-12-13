// lib/utils/bond-parser.ts

export interface ParsedBond {
	ticker: string; // EMISJA
	assetName: string;
	quantity: number;
	investedValue: number; // WARTOŚĆ NOMINALNA (Cena zakupu)
	currentValue: number; // WARTOŚĆ AKTUALNA (Z odsetkami)
	expiryDate: Date;
}

function parsePolishBondDate(raw: unknown): Date {
	if (raw instanceof Date && !isNaN(raw.getTime())) return raw;

	// Excel serial date number
	if (typeof raw === "number" && raw > 20000) {
		const utcDays = Math.floor(raw - 25569);
		return new Date(utcDays * 86400 * 1000);
	}

	const str = String(raw ?? "").trim();
	// DD.MM.YYYY or DD-MM-YYYY or DD/MM/YYYY
	const plMatch = str.match(/^(\d{2})[.\-/](\d{2})[.\-/](\d{4})/);
	if (plMatch) {
		const [, dd, mm, yyyy] = plMatch;
		return new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd)));
	}

	const parsed = new Date(str);
	return isNaN(parsed.getTime()) ? new Date() : parsed;
}

export function parseBondRow(row: any): ParsedBond | null {
	const ticker = row["EMISJA"]?.toString().trim().toUpperCase();
	if (!ticker) return null;

	const cleanNum = (val: any) =>
		parseFloat(val?.toString().replace(/\s/g, "").replace(",", ".")) || 0;

	const qtyAvailable = parseFloat(row["DOSTĘPNA LICZBA OBLIGACJI"]) || 0;
	const qtyBlocked = parseFloat(row["ZABLOKOWANA LICZBA OBLIGACJI"]) || 0;

	return {
		ticker,
		assetName: `Obligacje ${ticker}`,
		quantity: qtyAvailable + qtyBlocked,
		investedValue: cleanNum(row["WARTOŚĆ NOMINALNA"]),
		currentValue: cleanNum(row["WARTOŚĆ AKTUALNA"]),
		expiryDate: parsePolishBondDate(row["DATA WYKUPU"]),
	};
}
