"use client";

import { BOND_CONFIG, BOND_TEMPLATES } from "@/lib/constants";
import {
	Banknote,
	Calculator,
	Calendar,
	Info,
	Landmark,
	Percent,
} from "lucide-react";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import PortfolioEmptyState from "@/components/PortfolioEmptyState";
import { SubmitButton } from "../SubmitButton";
import { addBond } from "@/lib/actions/bond-actions";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useChartContext } from "@/components/providers/ChartProvider";
import { useRouter } from "next/navigation";

type BondSeriesKey = keyof typeof BOND_TEMPLATES;

const getTodayLocalDate = (): string => {
	const now = new Date();
	const offsetMs = now.getTimezoneOffset() * 60_000;
	return new Date(now.getTime() - offsetMs).toISOString().split("T")[0];
};

const formatDurationLabel = (months: number): string => {
	if (months <= 0) return "---";
	if (months < 12) return `${months} mies.`;
	const years = months / 12;
	if (years === 1) return "1 rok";
	if (years >= 2 && years <= 4) return `${years} lata`;
	return `${years} lat`;
};

export default function AddBondForm({ portfolioId }: { portfolioId: string }) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);
	const router = useRouter();

	const [specificName, setSpecificName] = useState("");
	const [isPending, setIsPending] = useState(false);
	const [series, setSeries] = useState<BondSeriesKey>("EDO");
	const [quantity, setQuantity] = useState<string>("");
	// Populate after mount to prevent SSR/client midnight timezone mismatch
	const [purchaseDate, setPurchaseDate] = useState<string>("");
	const [nowMs, setNowMs] = useState<number | null>(null);
	const [interestRate, setInterestRate] = useState<string>("");
	const [manualCurrentValue, setManualCurrentValue] = useState<string>("");

	useEffect(() => {
		setPurchaseDate((prev) => prev || getTodayLocalDate());
		setNowMs(Date.now());
	}, []);

	const selectedTemplate = BOND_TEMPLATES[series];
	const durationMonths = selectedTemplate
		? Math.round(selectedTemplate.duration * 12)
		: 0;

	const numericQuantity = quantity.trim() === "" ? 0 : Number(quantity);
	const validQuantity =
		Number.isFinite(numericQuantity) && numericQuantity > 0
			? numericQuantity
			: 0;
	const investedCapital = validQuantity * 100;

	const numericManualValue =
		manualCurrentValue.trim() === "" ? null : Number(manualCurrentValue);
	const hasManualValue =
		numericManualValue !== null &&
		Number.isFinite(numericManualValue) &&
		numericManualValue >= 0;

	const cleanedSpecific = specificName.trim().toUpperCase();
	const isFullSeriesCode = /^[A-Z]{3}\d{4}$/.test(cleanedSpecific);
	const matchesSelectedSeries =
		isFullSeriesCode && cleanedSpecific.startsWith(series);
	const hasSeriesMismatch =
		isFullSeriesCode && !cleanedSpecific.startsWith(series);

	// Calculate elapsed years in UTC so calculations match server logic
	const timePassedInYears = useMemo(() => {
		if (!purchaseDate || nowMs === null) return 0;
		const start = new Date(`${purchaseDate}T00:00:00.000Z`);
		if (Number.isNaN(start.getTime())) return 0;
		const msInYear = 365.25 * 24 * 60 * 60 * 1000;
		return Math.max((nowMs - start.getTime()) / msInYear, 0);
	}, [purchaseDate, nowMs]);

	// Derive implied annual rate without overwriting user's manual interestRate state
	const inferredRate = useMemo(() => {
		if (
			!hasManualValue ||
			numericManualValue === null ||
			numericManualValue <= 0 ||
			investedCapital <= 0 ||
			timePassedInYears <= 0.1
		) {
			return null;
		}

		const isSimple =
			selectedTemplate?.rateType === "FIXED" ||
			series === "OTS" ||
			series === "DOR";

		// Match addBond simple vs. compound convention so stored rate aligns with manual value
		const rawRate = isSimple
			? ((numericManualValue / investedCapital - 1) / timePassedInYears) * 100
			: (Math.pow(numericManualValue / investedCapital, 1 / timePassedInYears) -
					1) *
				100;

		if (!Number.isFinite(rawRate)) return null;
		return Number(Math.max(0, rawRate).toFixed(2));
	}, [
		hasManualValue,
		numericManualValue,
		investedCapital,
		timePassedInYears,
		selectedTemplate,
		series,
	]);

	const isRateAutoCalculated = inferredRate !== null;
	const displayedRate = isRateAutoCalculated
		? String(inferredRate)
		: interestRate;

	// Compute maturity date in UTC with day-of-month clamping (matches importBondsAction)
	const maturityDate = useMemo(() => {
		if (!selectedTemplate || !purchaseDate) return "";
		const date = new Date(`${purchaseDate}T00:00:00.000Z`);
		if (Number.isNaN(date.getTime())) return "";

		const originalDay = date.getUTCDate();
		date.setUTCDate(1);
		date.setUTCMonth(date.getUTCMonth() + durationMonths);
		const lastDayOfMonth = new Date(
			Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
		).getUTCDate();
		date.setUTCDate(Math.min(originalDay, lastDayOfMonth));

		return date.toISOString().split("T")[0];
	}, [selectedTemplate, purchaseDate, durationMonths]);

	const manualDelta =
		hasManualValue && numericManualValue !== null && investedCapital > 0
			? numericManualValue - investedCapital
			: null;
	const manualDeltaPct =
		manualDelta !== null && investedCapital > 0
			? (manualDelta / investedCapital) * 100
			: null;

	if (!portfolioId) {
		return (
			<main className="container mx-auto py-10">
				<div className="mt-12">
					<PortfolioEmptyState variant="NOT_SELECTED" />
				</div>
			</main>
		);
	}

	async function handleSubmit(e: FormEvent<HTMLFormElement>) {
		e.preventDefault();

		if (validQuantity <= 0 || !Number.isInteger(validQuantity)) {
			toast.error("Podaj dodatnią, całkowitą liczbę sztuk obligacji.");
			return;
		}
		if (
			!purchaseDate ||
			Number.isNaN(new Date(`${purchaseDate}T00:00:00.000Z`).getTime())
		) {
			toast.error("Wybierz poprawną datę zakupu.");
			return;
		}
		if (manualCurrentValue.trim() !== "" && !hasManualValue) {
			toast.error("Aktualna wycena nie może być ujemna.");
			return;
		}

		const finalRate =
			inferredRate !== null
				? inferredRate
				: interestRate.trim() === ""
					? 0
					: Number(interestRate);

		if (!Number.isFinite(finalRate) || finalRate < 0) {
			toast.error("Oprocentowanie nie może być ujemne.");
			return;
		}

		setIsPending(true);

		// Pass full series code as ticker when it matches the selected bond prefix
		const effectiveTicker = matchesSelectedSeries ? cleanedSpecific : series;
		const effectiveName = cleanedSpecific || series;

		const formData = new FormData();
		formData.set("category", "BONDS");
		formData.set("portfolioId", portfolioId);
		formData.set("ticker", effectiveTicker);
		formData.set("name", effectiveName);
		formData.set("quantity", String(validQuantity));
		formData.set("investedCapital", String(investedCapital));
		formData.set("purchaseDate", purchaseDate);
		formData.set("interestRate", String(finalRate));

		if (hasManualValue && numericManualValue !== null) {
			formData.set("manualCurrentValue", String(numericManualValue));
		}

		try {
			const result = await addBond(formData, portfolioId);

			if (result?.success) {
				toast.success("Obligacja dodana do portfela.");
				router.push(`/bond-reports/${portfolioId}`);
			} else {
				toast.error(result?.error || "Błąd zapisu w bazie danych.");
			}
		} catch {
			toast.error("Wystąpił nieoczekiwany błąd sieci.");
		} finally {
			setIsPending(false);
		}
	}

	const inputStyles =
		"h-11 w-full bg-black/5 dark:bg-white/5 border border-t-border-subtle hover:border-t-border focus:border-emerald-500 rounded-xl px-4 text-sm font-medium text-t-text-primary transition-colors disabled:opacity-60 disabled:bg-black/[0.02] dark:disabled:bg-white/[0.02] disabled:cursor-not-allowed";
	const labelStyles =
		"text-[10px] font-bold uppercase tracking-widest text-t-text-secondary leading-none";
	const rateTypeLabel =
		selectedTemplate?.rateType === "FIXED"
			? "Stałe"
			: selectedTemplate?.rateType === "VARIABLE"
				? "Zmienne"
				: "---";

	return (
		<div className="space-y-6 animate-in fade-in duration-300">
			<form onSubmit={handleSubmit} className="space-y-6">
				{/* 1. Series selector strip */}
				<div className="space-y-3 p-4 rounded-2xl bg-t-bg-base/40 dark:bg-black/20 border border-t-border-subtle">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<span className={labelStyles}>Wybierz serię obligacji</span>
						<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
							{selectedTemplate?.label || series} ·{" "}
							{formatDurationLabel(durationMonths)}
						</span>
					</div>

					<div className="flex flex-wrap gap-2">
						{Object.entries(BOND_CONFIG).map(([key, config]) => {
							const isSelected = series === key;
							return (
								<button
									key={key}
									type="button"
									onClick={() => setSeries(key as BondSeriesKey)}
									className={cn(
										"h-10 px-4 rounded-xl border transition-all flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer",
										isSelected
											? `${config.color} border-transparent text-white shadow-sm ring-2 ring-white/25 dark:ring-white/20`
											: "bg-black/5 dark:bg-white/5 border-t-border-subtle hover:border-t-border text-t-text-secondary hover:text-t-text-primary",
									)}
								>
									<span
										className={cn(
											"w-2 h-2 rounded-full shrink-0",
											isSelected ? "bg-white" : config.color,
										)}
									/>
									<span className="font-bold text-xs uppercase tracking-wider">
										{config.label}
									</span>
								</button>
							);
						})}
					</div>
				</div>

				{/* 2. Form fields + live summary panel */}
				<div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
					{/* Left column: inputs */}
					<div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-5 items-start">
						{/* Series code / label */}
						<div className="flex flex-col gap-2 sm:col-span-2">
							<Label htmlFor="bond-specific-name" className={labelStyles}>
								Symbol emisji (opcjonalnie)
							</Label>
							<div className="relative">
								<Landmark className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-t-text-tertiary pointer-events-none" />
								<Input
									id="bond-specific-name"
									placeholder={`np. ${series}1035`}
									value={specificName}
									onChange={(e) => setSpecificName(e.target.value)}
									className={cn(inputStyles, "pl-10 font-mono uppercase")}
								/>
							</div>
							{hasSeriesMismatch ? (
								<p className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
									Kod zaczyna się od innej serii niż wybrana ({series}) — zapis
									użyje wybranego typu obligacji.
								</p>
							) : (
								<p className="text-[11px] text-t-text-tertiary">
									Pełny kod (np. {series}1035) zostanie zachowany jako ticker
									transzy.
								</p>
							)}
						</div>

						{/* Quantity */}
						<div className="flex flex-col gap-2">
							<Label htmlFor="bond-quantity" className={labelStyles}>
								Liczba sztuk
							</Label>
							<div className="relative">
								<Calculator className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-t-text-tertiary pointer-events-none" />
								<Input
									id="bond-quantity"
									type="number"
									min="1"
									step="1"
									placeholder="np. 50"
									value={quantity}
									onChange={(e) => setQuantity(e.target.value)}
									required
									className={cn(
										inputStyles,
										"pl-10 pr-14 font-mono tabular-nums",
									)}
								/>
								<span className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary pointer-events-none">
									SZT
								</span>
							</div>
						</div>

						{/* Purchase date */}
						<div className="flex flex-col gap-2">
							<Label htmlFor="bond-purchase-date" className={labelStyles}>
								Data zakupu
							</Label>
							<div className="relative">
								<Calendar className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-t-text-tertiary pointer-events-none" />
								<Input
									id="bond-purchase-date"
									type="date"
									value={purchaseDate}
									onChange={(e) => setPurchaseDate(e.target.value)}
									required
									className={cn(inputStyles, "pl-10 font-mono tabular-nums")}
								/>
							</div>
						</div>

						{/* Manual current value — always PLN to match server & Treasury nominal */}
						<div className="flex flex-col gap-2">
							<Label htmlFor="bond-manual-value" className={labelStyles}>
								Aktualna wycena (opcjonalnie)
							</Label>
							<div className="relative">
								<Banknote className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-t-text-tertiary pointer-events-none" />
								<Input
									id="bond-manual-value"
									type="number"
									min="0"
									step="0.01"
									placeholder={`Domyślnie: ${investedCapital.toFixed(0)}`}
									value={manualCurrentValue}
									onChange={(e) => setManualCurrentValue(e.target.value)}
									className={cn(
										inputStyles,
										"pl-10 pr-14 font-mono tabular-nums",
									)}
								/>
								<span className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary pointer-events-none">
									PLN
								</span>
							</div>
							<p className="text-[11px] text-t-text-tertiary">
								Podaj bieżącą kwotę w PLN dla starszej transzy.
							</p>
						</div>

						{/* Starting or inferred interest rate */}
						<div className="flex flex-col gap-2">
							<Label htmlFor="bond-interest-rate" className={labelStyles}>
								Oprocentowanie startowe
							</Label>
							<div className="relative">
								<Percent className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-t-text-tertiary pointer-events-none" />
								<Input
									id="bond-interest-rate"
									type="number"
									min="0"
									step="0.01"
									placeholder="np. 6.55"
									value={displayedRate}
									disabled={isRateAutoCalculated}
									onChange={(e) => setInterestRate(e.target.value)}
									className={cn(
										inputStyles,
										"pl-10 pr-12 font-mono tabular-nums",
									)}
								/>
								<span className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary pointer-events-none">
									%
								</span>
							</div>
							{isRateAutoCalculated ? (
								<p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
									{numericManualValue !== null &&
									numericManualValue < investedCapital
										? "Wycena poniżej nominału — stopa ustawiona na 0%."
										: "Wyliczono automatycznie z aktualnej wyceny."}
								</p>
							) : (
								<p className="text-[11px] text-t-text-tertiary">
									Dla 1. okresu odsetkowego (wartość w skali roku).
								</p>
							)}
						</div>
					</div>

					{/* Right column: live summary */}
					<div className="lg:col-span-5 bg-emerald-500/5 rounded-2xl p-5 sm:p-6 border border-emerald-500/20 shadow-inner">
						<div className="flex items-center justify-between gap-2 mb-5 border-b border-emerald-500/20 pb-3.5">
							<div className="flex items-center gap-2">
								<Landmark className="h-4 w-4 text-emerald-500 shrink-0" />
								<h3 className="text-xs font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
									Podsumowanie transakcji
								</h3>
							</div>
							<span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
								{series}
							</span>
						</div>

						<div className="space-y-3 text-sm">
							<div className="flex justify-between items-center gap-2">
								<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
									Data wykupu
								</span>
								<span className="font-mono font-bold text-t-text-primary tabular-nums">
									{maturityDate || "---"}
								</span>
							</div>

							<div className="flex justify-between items-center gap-2">
								<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
									Okres trwania
								</span>
								<span className="text-xs font-bold text-t-text-secondary tabular-nums">
									{formatDurationLabel(durationMonths)}
								</span>
							</div>

							<div className="flex justify-between items-center gap-2">
								<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
									Typ oprocentowania
								</span>
								<span className="text-xs font-bold text-t-text-secondary">
									{rateTypeLabel}
								</span>
							</div>

							{manualDelta !== null && manualDeltaPct !== null && (
								<div className="flex justify-between items-center gap-2 pt-3 border-t border-emerald-500/15">
									<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
										Różnica do nominału
									</span>
									<span
										className={cn(
											"font-mono text-xs font-bold tabular-nums",
											manualDelta >= 0 ? "text-emerald-500" : "text-rose-500",
										)}
									>
										{manualDelta >= 0 ? "+" : ""}
										{formatCurrency(manualDelta)} PLN (
										{manualDeltaPct >= 0 ? "+" : ""}
										{manualDeltaPct.toFixed(2)}%)
									</span>
								</div>
							)}

							<div className="pt-4 mt-1 border-t border-emerald-500/20 space-y-1">
								<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary block">
									Łączny koszt zakupu (nominał)
								</span>
								<div className="flex items-baseline gap-2 flex-wrap">
									<span className="font-mono text-2xl sm:text-3xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
										{formatCurrency(investedCapital)}
									</span>
									<span className="text-xs font-bold text-emerald-600/70 dark:text-emerald-400/70 uppercase">
										PLN
									</span>
								</div>
								{currency !== "PLN" && investedCapital > 0 && (
									<p className="text-[11px] font-mono text-t-text-tertiary tabular-nums">
										≈ {formatCurrency(convertPLN(investedCapital))}{" "}
										{currencySymbol}
									</p>
								)}
							</div>
						</div>
					</div>
				</div>

				{/* Unified footer bar matching AddAssetForm */}
				<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-5 border-t border-t-border-subtle">
					<p className="flex items-center gap-2 text-[11px] text-t-text-tertiary">
						<Info className="w-3.5 h-3.5 shrink-0" />
						<span>
							Cena emisyjna obligacji detalicznych wynosi 100 PLN za sztukę.
						</span>
					</p>

					<SubmitButton
						isLoading={isPending}
						disabled={isPending || validQuantity <= 0 || !purchaseDate}
						label="Dodaj obligację"
						className="w-full sm:w-auto sm:min-w-[200px] h-11 rounded-xl font-bold uppercase tracking-widest text-[10px] bg-emerald-600 hover:bg-emerald-500 text-white shadow-md transition-all"
					/>
				</div>
			</form>

			{/* 3. Compact series legend */}
			<div className="bg-t-bg-base/30 dark:bg-black/20 rounded-2xl border border-t-border-subtle p-4 sm:p-5">
				<div className="flex items-center gap-2 mb-3.5 pb-2.5 border-b border-t-border-subtle">
					<Info className="h-4 w-4 text-emerald-500 shrink-0" />
					<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
						Legenda oznaczeń serii
					</span>
				</div>

				<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
					{Object.entries(BOND_CONFIG).map(([key, config]) => (
						<div
							key={key}
							className="flex gap-2.5 items-start bg-black/[0.03] dark:bg-white/[0.03] p-3 rounded-xl border border-t-border-subtle/70 hover:border-t-border transition-colors"
						>
							<span
								className={cn(
									"w-2.5 h-2.5 rounded-full shrink-0 mt-1",
									config.color,
								)}
							/>
							<div className="flex flex-col leading-snug min-w-0">
								<span className="text-xs font-bold text-t-text-primary">
									{BOND_TEMPLATES[key as BondSeriesKey]?.label || config.label}
								</span>
								<span className="text-[10px] text-t-text-tertiary">
									{config.desc}
								</span>
							</div>
						</div>
					))}
				</div>
			</div>
		</div>
	);
}
