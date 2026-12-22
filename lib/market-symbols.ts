// lib/market-symbols.ts

export interface GlobalIndexConfig {
	yahooSymbol: string;
	name: string;
	currency: "USD" | "EUR" | "GBP" | "PLN";
}

// Curated shared macro benchmarks tracked globally for all users
export const GLOBAL_INDICES: Record<string, GlobalIndexConfig> = {
	SP500: { yahooSymbol: "^GSPC", name: "S&P 500", currency: "USD" },
	NASDAQ: { yahooSymbol: "^IXIC", name: "Nasdaq Composite", currency: "USD" },
	WIG20: { yahooSymbol: "EPOL", name: "Polska (EPOL)", currency: "USD" },
	DAX: { yahooSymbol: "^GDAXI", name: "DAX 40", currency: "EUR" },
	GOLD: { yahooSymbol: "GC=F", name: "Złoto (XAU/USD)", currency: "USD" },
	BTC: { yahooSymbol: "BTC-USD", name: "Bitcoin", currency: "USD" },
};

// Explicit quote currency overrides for listings whose exchange suffix does not match trading currency
const TICKER_CURRENCY_OVERRIDES: Record<string, string> = {
	"IGLN.UK": "USD",
	"IGLN.L": "USD",
	"EIMI.UK": "USD",
	"EIMI.L": "USD",
};

export const inferCurrencyFromTicker = (ticker?: string | null): string => {
	if (!ticker) return "PLN";
	const t = ticker.trim().toUpperCase();

	// Resolve configured global indices first (SP500, NASDAQ, DAX, WIG20, GOLD, BTC)
	const globalCurrency = GLOBAL_INDICES[t]?.currency;
	if (globalCurrency) return globalCurrency;

	// Handle tickers whose trading currency differs from their exchange suffix
	const override = TICKER_CURRENCY_OVERRIDES[t];
	if (override) return override;

	if (t === "S&P500" || t.endsWith(".US")) return "USD";
	if (
		t.endsWith(".DE") ||
		t.endsWith(".FR") ||
		t.endsWith(".NL") ||
		t.endsWith(".IT") ||
		t.endsWith(".ES") ||
		t.endsWith(".FI") ||
		t.endsWith(".BE") ||
		t.endsWith(".AT") ||
		t.endsWith(".PT")
	) {
		return "EUR";
	}
	if (t.endsWith(".UK") || t.endsWith(".L")) return "GBP";
	if (t.endsWith(".CH") || t.endsWith(".SW")) return "CHF";
	if (t.endsWith(".CA")) return "CAD";
	if (t.endsWith(".DK")) return "DKK";
	if (t.endsWith(".SE")) return "SEK";
	if (t.endsWith(".NO")) return "NOK";

	return "PLN"; // Default to GPW (.PL / .WA)
};

// Only keep genuine broker/shorthand exceptions not covered by suffix rules
export const TICKER_ALIASES: Record<string, string> = {
	"SP20.NL": "IS20.DE",
	BTC: "BTC-USD",
	"S&P500": "^GSPC",
};

const EXCHANGE_SUFFIX_MAP: Record<string, string> = {
	".PL": ".WA", // Warsaw (GPW)
	".UK": ".L", // London (LSE)
	".US": "", // NYSE / NASDAQ
	".DE": ".DE", // Xetra
	".FR": ".PA", // Euronext Paris

	".NL": ".AS", // Euronext Amsterdam
	".CH": ".SW", // SIX Swiss Exchange
	".SW": ".SW",
	".IT": ".MI", // Borsa Italiana (Milan)
	".ES": ".MC", // Madrid
	".DK": ".CO", // Copenhagen
	".SE": ".ST", // Stockholm
	".NO": ".OL", // Oslo
	".FI": ".HE", // Helsinki
	".BE": ".BR", // Euronext Brussels
	".AT": ".VI", // Vienna
	".PT": ".LS", // Euronext Lisbon
	".CA": ".TO", // Toronto (TSX)
};

// Normalize broker ticker into a Yahoo Finance symbol
export function resolveYahooSymbol(rawTicker: string): string {
	const clean = rawTicker.split("_")[0].trim().toUpperCase();
	if (!clean) return "";

	if (GLOBAL_INDICES[clean]) return GLOBAL_INDICES[clean].yahooSymbol;
	if (TICKER_ALIASES[clean]) return TICKER_ALIASES[clean];

	for (const [ext, yahooExt] of Object.entries(EXCHANGE_SUFFIX_MAP)) {
		if (clean.endsWith(ext)) {
			return clean.slice(0, -ext.length) + yahooExt;
		}
	}

	return clean;
}
