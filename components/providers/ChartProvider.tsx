"use client";

import React, {
	createContext,
	useContext,
	useState,
	useTransition,
} from "react";
import { format, isValid, parse } from "date-fns";
import { usePathname, useSearchParams } from "next/navigation";

import Cookies from "js-cookie";
import { DateRange } from "react-day-picker";
import { convertFromPLN } from "@/lib/utils/convert-currency";

interface ChartContextType {
	chartMode: "VALUE" | "PERCENTAGE";
	setChartMode: (mode: "VALUE" | "PERCENTAGE") => void;
	dataMode: "REAL" | "SIMULATED";
	setDataMode: (mode: "REAL" | "SIMULATED") => void;
	selectedIds: string[];
	setSelectedIds: (ids: string[]) => void;
	togglePortfolio: (id: string) => void;
	activeRange: string;
	fromDate: Date | undefined;
	toDate: Date | undefined;
	handleRangeChange: (range: string) => void;
	handleDateRangeSelect: (range: DateRange | undefined) => void;
	isPending: boolean;
	currency: string;
	setCurrency: (currency: string) => void;
	convertPLN: (amount: number) => number;
	exchangeRates: Record<string, number>;
}

const ChartContext = createContext<ChartContextType | null>(null);

export function ChartProvider({
	children,
	initialCurrency = "PLN",
	exchangeRates = {},
}: {
	children: React.ReactNode;
	initialCurrency?: string;
	exchangeRates?: Record<string, number>;
}) {
	const searchParams = useSearchParams();
	const [isPending] = useTransition();
	const pathname = usePathname();

	const [chartMode, setChartMode] = useState<"VALUE" | "PERCENTAGE">("VALUE");
	const [dataMode, setDataMode] = useState<"REAL" | "SIMULATED">("REAL");
	const [currency, setCurrency] = useState(initialCurrency);

	const localPortfolioParam = searchParams.get("portfolio");
	const globalPortfolioParam = searchParams.get("portfolioId");

	const [selectedIds, setSelectedIds] = useState<string[]>(() => {
		if (localPortfolioParam) return [localPortfolioParam];
		if (globalPortfolioParam) return [globalPortfolioParam];
		const cookiePortfolioId = Cookies.get("selectedPortfolioId");
		return cookiePortfolioId ? [cookiePortfolioId] : ["ALL"];
	});

	const [prevLocalParam, setPrevLocalParam] = useState<string | null>(
		localPortfolioParam,
	);
	const [prevGlobalParam, setPrevGlobalParam] = useState<string | null>(
		globalPortfolioParam,
	);

	if (
		localPortfolioParam !== prevLocalParam ||
		globalPortfolioParam !== prevGlobalParam
	) {
		setPrevLocalParam(localPortfolioParam);
		setPrevGlobalParam(globalPortfolioParam);

		if (localPortfolioParam) {
			setSelectedIds([localPortfolioParam]);
		} else if (globalPortfolioParam) {
			setSelectedIds([globalPortfolioParam]);
		} else {
			const cookiePortfolioId = Cookies.get("selectedPortfolioId");
			setSelectedIds(cookiePortfolioId ? [cookiePortfolioId] : ["ALL"]);
		}
	}

	const togglePortfolio = (id: string) => {
		setSelectedIds((prev) => {
			if (id === "ALL") return ["ALL"];
			const newIds = prev.includes(id)
				? prev.filter((p) => p !== id)
				: [...prev.filter((p) => p !== "ALL"), id];
			return newIds.length === 0 ? ["ALL"] : newIds;
		});
	};

	// Keep date range in instant React state (initialized from URL params)
	const [activeRange, setActiveRange] = useState<string>(
		() => searchParams.get("range") || "1M",
	);

	// Helper: parse YYYY-MM-DD in local timezone instead of UTC midnight
	const parseLocalDateParam = (raw: string | null): Date | undefined => {
		if (!raw || raw === "overview") return undefined;
		const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw)
			? parse(raw, "yyyy-MM-dd", new Date())
			: new Date(raw);
		return isValid(parsed) ? parsed : undefined;
	};

	const [fromDate, setFromDate] = useState<Date | undefined>(() =>
		parseLocalDateParam(searchParams.get("from")),
	);
	const [toDate, setToDate] = useState<Date | undefined>(() =>
		parseLocalDateParam(searchParams.get("to")),
	);

	const syncUrlParams = (updater: (params: URLSearchParams) => void) => {
		if (typeof window === "undefined") return;
		const params = new URLSearchParams(window.location.search);
		updater(params);
		const query = params.toString();
		window.history.replaceState(
			null,
			"",
			query ? `${pathname}?${query}` : pathname,
		);
	};

	const convertPLN = (amount: number) => {
		return convertFromPLN(amount, currency, exchangeRates);
	};

	const handleRangeChange = (range: string) => {
		setActiveRange(range);
		if (range !== "CUSTOM") {
			setFromDate(undefined);
			setToDate(undefined);
		}
		syncUrlParams((params) => {
			params.set("range", range);
			if (range !== "CUSTOM") {
				if (params.get("from") !== "overview") {
					params.delete("from");
				}
				params.delete("to");
			}
		});
	};

	const handleDateRangeSelect = (range: DateRange | undefined) => {
		setFromDate(range?.from);
		setToDate(range?.to);
		if (range?.from || range?.to) {
			setActiveRange("CUSTOM");
		}
		syncUrlParams((params) => {
			if (range?.from) {
				params.set("range", "CUSTOM");
				params.set("from", format(range.from, "yyyy-MM-dd"));
			} else if (params.get("from") !== "overview") {
				params.delete("from");
			}
			if (range?.to) {
				params.set("to", format(range.to, "yyyy-MM-dd"));
			} else {
				params.delete("to");
			}
		});
	};

	return (
		<ChartContext.Provider
			value={{
				chartMode,
				setChartMode,
				dataMode,
				setDataMode,
				selectedIds,
				setSelectedIds,
				togglePortfolio,
				activeRange,
				fromDate,
				toDate,
				handleRangeChange,
				handleDateRangeSelect,
				isPending,
				currency,
				setCurrency,
				convertPLN,
				exchangeRates,
			}}
		>
			{children}
		</ChartContext.Provider>
	);
}

export const useChartContext = () => {
	const context = useContext(ChartContext);
	if (!context) {
		throw new Error("useChartContext must be used within a ChartProvider");
	}
	return context;
};
