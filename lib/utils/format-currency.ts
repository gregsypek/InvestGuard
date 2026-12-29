const FALLBACK_RATES_TO_PLN: Record<string, number> = {
	PLN: 1,
	USD: 4.0,
	EUR: 4.3,
	GBP: 5.0,
};

const LOCALE_MAP: Record<string, string> = {
	PLN: "pl-PL",
	USD: "en-US",
	EUR: "de-DE",
	GBP: "en-GB",
};

function getRateToPLN(
	currencyCode: string,
	exchangeRates: Record<string, number>,
): number {
	const code = currencyCode.toUpperCase();
	if (code === "PLN") return 1;

	// Support both "USDPLN" and stripped "USD" keys (RootLayout strips "PLN")
	const directPairRate = exchangeRates[`${code}PLN`];
	if (
		typeof directPairRate === "number" &&
		Number.isFinite(directPairRate) &&
		directPairRate > 0
	) {
		return directPairRate;
	}

	const shortKeyRate = exchangeRates[code];
	if (
		typeof shortKeyRate === "number" &&
		Number.isFinite(shortKeyRate) &&
		shortKeyRate > 0
	) {
		return shortKeyRate;
	}

	return FALLBACK_RATES_TO_PLN[code] ?? 1;
}

// Convert numeric amount between supported currencies using PLN as pivot
export const convertCurrency = (
	amount: number,
	sourceCurrency: string = "PLN",
	targetCurrency: string = "PLN",
	exchangeRates: Record<string, number> = {},
): number => {
	const src = sourceCurrency.toUpperCase();
	const tgt = targetCurrency.toUpperCase();

	if (src === tgt || !Number.isFinite(amount)) {
		return amount;
	}

	const rateToPLN = getRateToPLN(src, exchangeRates);
	const plnToTarget = 1 / getRateToPLN(tgt, exchangeRates);
	return amount * rateToPLN * plnToTarget;
};

// Helper function to handle robust multi-currency formatting and automatic conversion
export const formatCurrency = (
	val: string | number | null | undefined,
	decimals: number = 2,
	currency: string = "PLN",
	sourceCurrency: string = "PLN",
	exchangeRates: Record<string, number> = {},
) => {
	const tgt = currency.toUpperCase();
	const locale = LOCALE_MAP[tgt] || "pl-PL";

	const formatNumber = (value: number) => {
		const threshold = decimals > 0 ? 0.5 / Math.pow(10, decimals) : 0.5;
		const safeValue =
			Object.is(value, -0) || Math.abs(value) < threshold ? 0 : value;

		return safeValue.toLocaleString(locale, {
			minimumFractionDigits: decimals,
			maximumFractionDigits: decimals,
			// Force thousands separator on 4-digit numbers (e.g. "3 000,00" in pl-PL)
			useGrouping: true,
		});
	};

	if (val === null || val === undefined) return formatNumber(0);

	let num: number;
	if (typeof val === "number") {
		if (!Number.isFinite(val)) return val.toString();
		num = val;
	} else {
		let normalized = val.toString().replace(/\s/g, "");
		const lastComma = normalized.lastIndexOf(",");
		const lastDot = normalized.lastIndexOf(".");

		if (lastComma !== -1 && lastDot !== -1) {
			if (lastComma > lastDot) {
				// European format: "1.234,56" -> "1234.56"
				normalized = normalized.replace(/\./g, "").replace(",", ".");
			} else {
				// US format: "1,234.56" -> "1234.56"
				normalized = normalized.replace(/,/g, "");
			}
		} else if (lastComma !== -1) {
			const parts = normalized.split(",");
			if (
				parts.length === 2 &&
				parts[0] !== "0" &&
				parts[0] !== "-0" &&
				parts[1].length === 3
			) {
				normalized = normalized.replace(",", "");
			} else {
				normalized = normalized.replace(",", ".");
			}
		}

		num = parseFloat(normalized);
		if (isNaN(num)) return val.toString();
	}

	num = convertCurrency(num, sourceCurrency, tgt, exchangeRates);
	return formatNumber(num);
};

// Helper to get symbol for dynamic UI labels ($ / € / £ / PLN)
export const getCurrencySymbol = (currency: string = "PLN"): string => {
	switch (currency.toUpperCase()) {
		case "USD":
			return "$";
		case "EUR":
			return "€";
		case "GBP":
			return "£";
		case "PLN":
		default:
			return "PLN";
	}
};
