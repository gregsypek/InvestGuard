import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { BOND_TEMPLATES } from "./constants";

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}

export function getStockLogo(ticker: string | null): string | null {
	if (!ticker) return null;

	const cleanTicker = ticker.split(".")[0].toUpperCase();

	// Reliable inline SVG badge for WIG20 (Google Favicon API fails on gpw.pl)
	if (cleanTicker === "WIG20") {
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#dc2626"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="system-ui,sans-serif" font-weight="800" font-size="18">W20</text></svg>`;
		return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
	}

	const domainMap: Record<string, string> = {
		// --- GPW (Polska) ---
		DNP: "dino.pl",
		CBF: "cyberfolks.pl",
		ALE: "allegro.eu",
		PKO: "pkobp.pl",
		PKN: "orlen.pl",
		PZU: "pzu.pl",
		KGH: "kghm.com",
		LPP: "lpp.com",
		CDR: "cdprojekt.com",
		PEA: "pekao.com.pl",
		SPL: "santander.pl",
		CPS: "cyfrowypolsat.pl",
		TPE: "tauron.pl",
		JSW: "jsw.pl",
		OPL: "orange.pl",
		KRU: "kruk.eu",
		PGE: "gkpge.pl",
		ACP: "assecopol.pl",
		MBK: "mback.pl",
		ALR: "aliorbank.pl",
		ATT: "grupaazoty.com",
		BDX: "budimex.pl",
		CCC: "ccc.eu",
		ENA: "enea.pl",
		GPW: "gpw.pl",
		GTC: "gtc.com.pl",
		ING: "ingbank.pl",
		LVC: "livechat.com",
		MIL: "bankmillennium.pl",
		NET: "netia.pl",
		PKP: "pkpcargo.com",

		// --- USA (Technologia & Big Tech) ---
		AAPL: "apple.com",
		MSFT: "microsoft.com",
		GOOGL: "google.com",
		GOOG: "google.com",
		AMZN: "amazon.com",
		NVDA: "nvidia.com",
		META: "meta.com",
		TSLA: "tesla.com",
		AVGO: "broadcom.com",
		ADBE: "adobe.com",
		CRM: "salesforce.com",
		AMD: "amd.com",
		NFLX: "netflix.com",
		INTC: "intel.com",
		QCOM: "qualcomm.com",
		TXN: "ti.com",
		IBM: "ibm.com",
		ORCL: "oracle.com",
		NOW: "servicenow.com",
		AMAT: "appliedmaterials.com",

		// --- USA (Finanse & Inne) ---
		BRK: "berkshirehathaway.com",
		JPM: "jpmorganchase.com",
		V: "visa.com",
		MA: "mastercard.com",
		WMT: "walmart.com",
		JNJ: "jnj.com",
		PG: "pg.com",
		HD: "homedepot.com",
		BAC: "bankofamerica.com",
		KO: "cocacola.com",
		PEP: "pepsico.com",
		COST: "costco.com",
		DIS: "disney.com",
		MCD: "mcdonalds.com",
		NKE: "nike.com",
		PFE: "pfizer.com",

		// --- ETF (Emitenci) ---
		EUNL: "ishares.com",
		EIMI: "ishares.com",
		IGLN: "ishares.com",
		CSPX: "ishares.com",
		VUSA: "vanguard.com",
		VWRL: "vanguard.com",
		VHYL: "vanguard.com",
		IDUS: "ishares.com",
		DFND: "ishares.com",
		ALAG: "ishares.com",
		LYX: "amundietf.com",
		AMUN: "amundietf.com",

		// ---Makro ---
		SP500: "spglobal.com",
		NASDAQ: "nasdaq.com",
		WIG20: "gpw.pl",
		DAX: "deutsche-boerse.com",
		GOLD: "gold.org",
		BTC: "bitcoin.org",

		// --- Inne / OWL ---
		OWL: "blueowl.com",
	};

	const domain = domainMap[cleanTicker];

	if (domain) {
		// ZMIANA: Używamy Google Favicon API zamiast Clearbit
		// sz=128 zapewnia nam ikonę w dobrej jakości
		return `https://www.google.com/s2/favicons?domain=${domain}&sz=128`;
	}

	// Jeśli nie ma w mapie i jest to czysty ticker z USA
	if (!ticker.includes(".")) {
		return `https://www.google.com/s2/favicons?domain=${cleanTicker.toLowerCase()}.com&sz=128`;
	}

	return null;
}

export const generateBondName = (ticker: string, dateStr: string) => {
	// Sprawdzamy czy to obligacja z naszych szablonów
	const template = BOND_TEMPLATES[ticker as keyof typeof BOND_TEMPLATES];
	if (!template) return ticker;

	const date = new Date(dateStr);
	const month = String(date.getMonth() + 1).padStart(2, "0");
	const year = date.getFullYear();
	// Wyliczamy rok zapadalności (rok zakupu + czas trwania z szablonu)
	const maturityYearShort = String(year + template.duration).slice(-2);

	return `${ticker}${month}${maturityYearShort}`;
};

export function calculateXIRR(
	cashFlows: { amount: number; date: Date }[],
	guess = 0.1,
): number {
	if (cashFlows.length < 2) return 0;

	// Sortowanie przepływów chronologicznie
	const flows = [...cashFlows].sort(
		(a, b) => a.date.getTime() - b.date.getTime(),
	);
	const t0 = flows[0].date.getTime();

	let r = guess;
	const maxIterations = 100;
	const tolerance = 1e-6;

	for (let i = 0; i < maxIterations; i++) {
		let fValue = 0;
		let fDerivative = 0;

		for (const cf of flows) {
			// Czas w latach od pierwszej transakcji
			const years = (cf.date.getTime() - t0) / (1000 * 3600 * 24 * 365.25);

			fValue += cf.amount / Math.pow(1 + r, years);
			fDerivative -= (years * cf.amount) / Math.pow(1 + r, years + 1);
		}

		const newR = r - fValue / fDerivative;
		if (Math.abs(newR - r) < tolerance) {
			return newR; // Sukces: algorytm zbiegł do wyniku
		}
		r = newR;
	}

	return r; // Zwraca najlepsze przybliżenie (w formacie dziesiętnym, np. 0.15 = 15%)
}

// Validate bond purchase amount as an exact multiple of unit price in integer grosze
export function isValidBondAmount(amount: number, unitPrice: number): boolean {
	if (
		!Number.isFinite(amount) ||
		!Number.isFinite(unitPrice) ||
		amount <= 0 ||
		unitPrice <= 0
	) {
		return false;
	}

	const amountInGrosze = Math.round(amount * 100);
	const priceInGrosze = Math.round(unitPrice * 100);

	return (
		amountInGrosze > 0 &&
		priceInGrosze > 0 &&
		Math.abs(amount * 100 - amountInGrosze) < 1e-6 &&
		amountInGrosze % priceInGrosze === 0
	);
}
