import { Category, TransactionType } from "@prisma/client";

export interface ParsedXtbTransaction {
	type: TransactionType;
	date: Date;
	amountPLN: number;
	assetName: string;
	ticker?: string | null;
	quantity: number;
	originalPrice?: number | null;
	currency?: string | null;
	exchangeRate: number;
	category: Category;
	uniqueKey: string;
	comment: string;
	positionId?: string;
}

const TICKER_TO_CATEGORY: Record<string, Category> = {
	"EUNL.DE": Category.DEVELOPED,
	"EIMI.UK": Category.EMERGING,
	"IGLN.UK": Category.GOLD,
};

function parseXtbNumber(value: unknown): number {
	if (typeof value === "number") return value;
	if (value === null || value === undefined) return Number.NaN;
	const normalized = String(value)
		.replace(/\u00a0/g, "")
		.replace(/\s+/g, "")
		.replace(",", ".")
		.trim();
	if (!normalized) return Number.NaN;
	return Number(normalized);
}

function parseXtbDate(raw: unknown): Date | null {
	if (raw instanceof Date) {
		return Number.isNaN(raw.getTime()) ? null : raw;
	}
	const str = String(raw ?? "").trim();
	if (!str) return null;

	// Handle Polish DD.MM.YYYY[ HH:mm[:ss]] strings without US MM/DD swapping
	const plMatch = str.match(
		/^(\d{2})\.(\d{2})\.(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/,
	);
	if (plMatch) {
		const [, dd, mm, yyyy, hh = "0", min = "0", sec = "0"] = plMatch;
		const parsed = new Date(
			Number(yyyy),
			Number(mm) - 1,
			Number(dd),
			Number(hh),
			Number(min),
			Number(sec),
		);
		return Number.isNaN(parsed.getTime()) ? null : parsed;
	}

	const fallback = new Date(str);
	return Number.isNaN(fallback.getTime()) ? null : fallback;
}

export function parseXtbRow(
	row: Record<string, unknown>,
): ParsedXtbTransaction | null {
	// 1. Guard against differing column names in XTB exports
	const type = String(row.Type ?? row.Typ ?? "").toLowerCase();
	const rawComment = String(row.Comment ?? row.Komentarz ?? "");
	const comment = rawComment.toUpperCase();
	const amount = parseXtbNumber(row.Amount ?? row.Kwota);
	const parsedDate = parseXtbDate(row.Time ?? row.Czas);

	if (!type || !parsedDate || !Number.isFinite(amount)) return null;

	const rawRowId = row.ID ?? row.Id ?? row.id;
	const rowId =
		rawRowId !== undefined && rawRowId !== null ? String(rawRowId).trim() : "";
	const timeKey = parsedDate.toISOString();

	const ticker = String(row.Ticker ?? row.Symbol ?? "")
		.toUpperCase()
		.trim();
	const instrument = String(
		row.Instrument ?? (ticker || "Nieznane Aktywo"),
	).trim();

	const positionIdMatch = comment.match(/#(\d+)/);
	const positionId = positionIdMatch ? positionIdMatch[1] : undefined;

	// Avoid turning "Stock transfer" / "Transfer akcji" into a CASH deposit
	const isStockTransfer =
		type.includes("transfer") &&
		(type.includes("stock") || type.includes("akcj"));
	if (isStockTransfer) return null;

	// 2. Deposits and cash transfers
	if (
		type.includes("deposit") ||
		type.includes("wpłata") ||
		type.includes("transfer")
	) {
		const absAmount = Math.abs(amount);
		return {
			type: TransactionType.DEPOSIT,
			date: parsedDate,
			amountPLN: absAmount,
			assetName: "Wpłata gotówkowa",
			ticker: "CASH",
			quantity: absAmount,
			originalPrice: 1.0,
			currency: "PLN",
			exchangeRate: 1.0,
			category: Category.CASH,
			uniqueKey: rowId ? `XTB_${rowId}` : `${timeKey}--${absAmount}`,
			comment: rawComment,
			positionId: undefined,
		};
	}

	// 3. Dividends and withholding taxes
	if (
		type.includes("dividend") ||
		type.includes("dywidenda") ||
		type.includes("withholding tax") ||
		type.includes("podatek")
	) {
		return {
			type: TransactionType.INTEREST,
			date: parsedDate,
			// Preserve sign: dividends are positive, withholding taxes are negative
			amountPLN: amount,
			assetName:
				instrument !== "UNKNOWN" ? instrument : ticker || "Nieznana Spółka",
			ticker: ticker || "CASH",
			quantity: 0,
			originalPrice: 0,
			currency: "PLN",
			exchangeRate: 1.0,
			category: TICKER_TO_CATEGORY[ticker] || Category.CASH,
			uniqueKey: rowId ? `XTB_${rowId}` : `${timeKey}--${amount}--INTEREST`,
			comment: rawComment,
			positionId,
		};
	}

	// 4. Stock trades and profit rows
	const isStockAction =
		type.includes("stock") ||
		type.includes("akcj") ||
		type.includes("buy") ||
		type.includes("sell") ||
		type.includes("kupno") ||
		type.includes("sprzedaż") ||
		type.includes("sprzedaz");

	// Never let "PROFIT"/"ZYSK" inside a comment zero out quantity on a real stock action
	const isProfit =
		!isStockAction && (comment.includes("PROFIT") || comment.includes("ZYSK"));

	if (isStockAction || isProfit) {
		let txType: TransactionType;
		if (isProfit) {
			txType = TransactionType.SELL;
		} else if (type.includes("buy") || type.includes("kupno")) {
			txType = TransactionType.BUY;
		} else if (
			type.includes("sell") ||
			type.includes("sprzedaż") ||
			type.includes("sprzedaz")
		) {
			txType = TransactionType.SELL;
		} else {
			// Fallback to cashflow sign (negative = buy cost, positive = sale proceeds)
			txType = amount < 0 ? TransactionType.BUY : TransactionType.SELL;
		}

		// Fallback ticker lookup from comment only when Symbol/Ticker columns are empty
		let finalTicker = ticker;
		if (!finalTicker && comment) {
			const matchTicker = comment.match(
				/(?:BUY|SELL)\s+(?!OPEN\b|CLOSE\b|\d)([A-Z0-9._-]+)\s+[0-9]/i,
			);
			finalTicker = matchTicker ? matchTicker[1] : "UNKNOWN";
		}

		const finalName = instrument !== "UNKNOWN" ? instrument : finalTicker;
		const rawVolume = parseXtbNumber(row.Volume ?? row.Wolumen);
		const hasVolume = Number.isFinite(rawVolume) && rawVolume !== 0;

		let finalQuantity = isProfit ? 0 : hasVolume ? Math.abs(rawVolume) : 1;
		// Handle fractional share formats such as "12/12.5098" and decimal commas
		const matchQty = comment.match(
			/(?:BUY|SELL|OPEN|CLOSE).*?\s([0-9.,/]+)\s*@/i,
		);
		if (!isProfit && matchQty) {
			const rawValue = matchQty[1].split("/")[0].replace(",", ".");
			const parsedQty = Number(rawValue);
			if (Number.isFinite(parsedQty) && parsedQty > 0) {
				finalQuantity = parsedQty;
			}
		}

		// Detect original trading currency and derive historical FX rate
		let originalCurrency = "PLN";
		if (finalTicker.endsWith(".US")) originalCurrency = "USD";
		else if (finalTicker.endsWith(".UK")) originalCurrency = "GBP";
		else if (/[.](DE|FR|NL|ES|IT|EU)$/.test(finalTicker))
			originalCurrency = "EUR";

		const absAmount = Math.abs(amount);
		let fxOriginalPrice = absAmount / (finalQuantity || 1);
		let computedExchangeRate = 1.0;

		const priceMatch = comment.match(/@\s*([0-9.,]+)/);
		if (priceMatch && originalCurrency !== "PLN") {
			const parsedPrice = Number(priceMatch[1].replace(",", "."));
			if (Number.isFinite(parsedPrice) && parsedPrice > 0) {
				fxOriginalPrice = parsedPrice;
				computedExchangeRate =
					absAmount / ((finalQuantity || 1) * fxOriginalPrice);
			}
		}

		return {
			type: txType,
			date: parsedDate,
			amountPLN: absAmount,
			assetName: finalName,
			ticker: finalTicker,
			quantity: finalQuantity,
			originalPrice: fxOriginalPrice,
			currency: originalCurrency,
			exchangeRate: computedExchangeRate,
			category: TICKER_TO_CATEGORY[finalTicker] || Category.UNKNOWN,
			uniqueKey: rowId ? `XTB_${rowId}` : `${timeKey}--${absAmount}`,
			comment: rawComment,
			positionId,
		};
	}

	return null;
}

// Interface for grouped XTB transaction
interface XtbTransaction {
	externalId: string;
	symbol: string;
	type: "BUY" | "SELL" | "DEPOSIT";
	amount: number;
	date: Date;
	comment: string;
}

/**
 * Parses and aggregates data from XTB Cash Operation History
 */
export function parseXtbData(rawData: any[]): XtbTransaction[] {
	const transactions: XtbTransaction[] = [];

	// Temporary map to store sales and pair them with profits
	const salesMap = new Map<string, any>();

	rawData.forEach((row) => {
		const { ID, Type, Time, Symbol, Amount, Comment } = row;

		if (Type === "IKE Deposit") {
			transactions.push({
				externalId: String(ID),
				symbol: "CASH",
				type: "DEPOSIT",
				amount: Math.abs(Amount),
				date: new Date(Time),
				comment: Comment,
			});
		}

		if (Type === "Stock purchase") {
			transactions.push({
				externalId: String(ID),
				symbol: Symbol,
				type: "BUY",
				amount: Math.abs(Amount),
				date: new Date(Time),
				comment: Comment,
			});
		}

		// Handle split sale logic (Stock sale + close trade)
		if (Type === "Stock sale" || Type === "close trade") {
			const key = `${Time}_${Symbol}`;
			if (salesMap.has(key)) {
				const existing = salesMap.get(key);
				transactions.push({
					externalId: String(ID),
					symbol: Symbol,
					type: "SELL",
					amount: Math.abs(existing.Amount) + Math.abs(Amount),
					date: new Date(Time),
					comment: `Combined XTB Sale: ${existing.Type} & ${Type}`,
				});
				salesMap.delete(key);
			} else {
				salesMap.set(key, row);
			}
		}
	});

	return transactions;
}
