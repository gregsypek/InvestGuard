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
