"use client";

import { Loader2, X } from "lucide-react";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useEffect, useState } from "react";

import { Asset } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useChartContext } from "./providers/ChartProvider";

const BELKA_TAX_RATE = 0.19;

interface SellAssetModalProps {
	asset: Asset;
	portfoliosWithCash: { id: string; name: string }[];
	currentPortfolioId: string;
	// Optional flag to disable Belka tax by default (e.g., IKE/IKZE wrappers)
	isTaxExempt?: boolean;
	onConfirm: (data: {
		quantity: number;
		price: number;
		targetId: string;
		note: string;
		executedAt?: string;
	}) => void;
	onClose: () => void;
	isLoading?: boolean;
}

function getTodayLocalDateStr(): string {
	const now = new Date();
	const yyyy = now.getFullYear();
	const mm = String(now.getMonth() + 1).padStart(2, "0");
	const dd = String(now.getDate()).padStart(2, "0");
	return `${yyyy}-${mm}-${dd}`;
}

function roundPriceInput(value: number): number {
	return Number(value.toFixed(4));
}

function round2(value: number): number {
	if (value === 0) return 0;
	const sign = value < 0 ? -1 : 1;
	return (sign * Math.round((Math.abs(value) + 1e-9) * 100)) / 100;
}

function formatMaxQuantity(value: number): string {
	return Number.isInteger(value)
		? String(value)
		: Number(value.toFixed(4)).toString();
}

export function SellAssetModal({
	asset,
	portfoliosWithCash,
	currentPortfolioId,
	isTaxExempt,
	onConfirm,
	onClose,
	isLoading,
}: SellAssetModalProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const isCash = asset.category === "CASH";
	const isBond = asset.category === "BONDS";
	const todayStr = getTodayLocalDateStr();

	// Auto-detect tax-exempt account from optional prop or portfolio name (fallback)
	const currentPortfolioName =
		portfoliosWithCash.find((p) => p.id === currentPortfolioId)?.name ?? "";
	const defaultTaxExempt =
		isTaxExempt ?? /\b(ike|ikze)\b/i.test(currentPortfolioName);

	// Exchange rate factor: 1 PLN -> active display currency (e.g., ~0.24 for USD, 1 for PLN)
	const plnToActiveRate = convertPLN(1) || 1;
	const toPLN = (displayAmount: number) => displayAmount / plnToActiveRate;

	const baseUnitPricePLN = isCash
		? 1
		: asset.quantity > 0
			? asset.currentValue / asset.quantity
			: 0;

	// For cash: `quantity` represents the withdrawal amount in active display currency.
	// For assets: `quantity` represents the number of units (SZT), never currency-converted.
	const [quantity, setQuantity] = useState<number>(0);
	const [unitPriceDisplay, setUnitPriceDisplay] = useState<number>(() =>
		isCash ? 1 : roundPriceInput(convertPLN(baseUnitPricePLN)),
	);

	// Keep early redemption fee in PLN as a string so "0" remains visible
	const [feePerUnitInput, setFeePerUnitInput] = useState<string>(
		isBond ? "2" : "0",
	);
	const [applyBelkaTax, setApplyBelkaTax] = useState<boolean>(
		() => !defaultTaxExempt,
	);

	// Preserve up to 4 decimals so bond unit values like 101.387 do not drift on full sales
	useEffect(() => {
		if (!isCash) {
			setUnitPriceDisplay(roundPriceInput(convertPLN(baseUnitPricePLN)));
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [currency, baseUnitPricePLN, isCash]);

	useEffect(() => {
		setFeePerUnitInput(isBond ? "2" : "0");
	}, [isBond, asset.ticker, asset.name]);

	useEffect(() => {
		setApplyBelkaTax(!defaultTaxExempt);
	}, [defaultTaxExempt]);

	// Smart default target portfolio:
	// Cash withdrawal -> External account ("none")
	// Asset sale -> Keep cash in current portfolio for future purchases
	const [targetId, setTargetId] = useState<string>(
		isCash ? "none" : currentPortfolioId,
	);
	const [executedAtDate, setExecutedAtDate] = useState<string>(todayStr);
	const [note, setNote] = useState("");

	// Convert inputs back to base PLN for validation, profit calculation, and DB persistence
	const maxCashDisplay = Number(convertPLN(asset.quantity).toFixed(2));
	const quantityPLN = isCash ? toPLN(quantity) : quantity;
	const unitPricePLN = isCash ? 1 : toPLN(unitPriceDisplay);
	const grossTotalPLN = isCash ? quantityPLN : quantity * unitPricePLN;

	const avgPurchasePricePLN = isCash
		? 1
		: asset.quantity > 0
			? asset.investedCapital / asset.quantity
			: 0;
	const costBasisPLN = avgPurchasePricePLN * quantity;
	const grossProfitPLN = grossTotalPLN - costBasisPLN;

	// Early redemption fee and Belka tax apply strictly to bond sales
	const normalizedFeeStr = feePerUnitInput.replace(",", ".");
	const parsedFee =
		normalizedFeeStr.trim() === "" ? 0 : Number(normalizedFeeStr);
	const isFeeValid = !isBond || (Number.isFinite(parsedFee) && parsedFee >= 0);
	const safeFeePerUnitPLN = isBond && isFeeValid ? parsedFee : 0;

	const rawFeePLN = isBond ? round2(safeFeePerUnitPLN * quantity) : 0;
	// Polish retail treasury bonds cap early redemption fees at accrued interest
	const effectiveFeePLN = isBond
		? Math.min(rawFeePLN, Math.max(0, round2(grossProfitPLN)))
		: 0;
	const isFeeCapped = isBond && rawFeePLN > effectiveFeePLN + 0.005;

	const taxableBasePLN =
		isBond && applyBelkaTax
			? Math.max(0, round2(grossProfitPLN - effectiveFeePLN))
			: 0;
	const belkaTaxPLN =
		isBond && applyBelkaTax && taxableBasePLN > 0
			? round2(taxableBasePLN * BELKA_TAX_RATE)
			: 0;

	const netTotalPLN = isBond
		? Math.max(0, round2(grossTotalPLN - effectiveFeePLN - belkaTaxPLN))
		: grossTotalPLN;
	const settlementTotalPLN = isBond ? netTotalPLN : grossTotalPLN;

	const estimatedProfitPLN = settlementTotalPLN - costBasisPLN;
	const roundedProfitDisplay = round2(convertPLN(estimatedProfitPLN));
	const isLoss = roundedProfitDisplay < 0;

	const maxTolerance = isCash ? 0.01 : 1e-4;
	const isValid =
		Number.isFinite(quantity) &&
		quantity > 0 &&
		quantityPLN <= asset.quantity + maxTolerance &&
		Number.isFinite(unitPricePLN) &&
		unitPricePLN > 0 &&
		isFeeValid &&
		targetId !== "" &&
		Boolean(executedAtDate);

	const handleConfirm = () => {
		const trimmedNote = note.trim();
		let finalNote = trimmedNote;

		// Append exact cost/tax breakdown for bond auditability in transaction history
		if (isBond && (effectiveFeePLN > 0 || belkaTaxPLN > 0)) {
			const parts = [`brutto ${grossTotalPLN.toFixed(2)} PLN`];
			if (effectiveFeePLN > 0) {
				parts.push(`opłata -${effectiveFeePLN.toFixed(2)} PLN`);
			}
			if (belkaTaxPLN > 0) {
				parts.push(`Belka 19% -${belkaTaxPLN.toFixed(2)} PLN`);
			} else if (!applyBelkaTax) {
				parts.push("bez podatku");
			}
			finalNote = trimmedNote
				? `${trimmedNote} (${parts.join(", ")})`
				: `Wykup (${parts.join(", ")})`;
		}

		onConfirm({
			quantity: isCash ? Number(quantityPLN.toFixed(2)) : quantity,
			price: Number(settlementTotalPLN.toFixed(2)),
			targetId,
			note: finalNote,
			executedAt: `${executedAtDate}T12:00:00.000Z`,
		});
	};

	const inputStyles =
		"h-12 bg-black/5 dark:bg-white/5 border border-t-border-subtle hover:border-t-border focus:border-blue-500 rounded-xl px-4 text-sm font-medium text-t-text-primary transition-colors disabled:opacity-50 disabled:cursor-not-allowed outline-none w-full";

	return (
		<div className="bg-t-bg-panel border border-t-border rounded-3xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto animate-in zoom-in-95 duration-200">
			{/* ================= HEADER ================= */}
			<div className="flex items-center justify-between p-6 border-b border-t-border-subtle">
				<div>
					<h2 className="text-lg font-black text-t-text-primary tracking-tight">
						{isCash ? "Wypłać / Przelej Gotówkę" : "Zatwierdź Sprzedaż"}
					</h2>
					<p className="text-[11px] text-t-text-tertiary uppercase tracking-widest font-bold mt-0.5">
						{asset.name} {asset.ticker && `(${asset.ticker})`}
					</p>
				</div>
				<button
					type="button"
					onClick={onClose}
					className="p-2 text-t-text-tertiary hover:text-rose-500 hover:bg-rose-500/10 rounded-full transition-all"
				>
					<X className="h-5 w-5" />
				</button>
			</div>

			{/* ================= BODY ================= */}
			<div className="p-6 space-y-5">
				{isCash ? (
					// Cash view (input and MAX button operate in active display currency, converted to PLN on submit)
					<div className="space-y-2">
						<label className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
							Kwota do wypłaty / przelewu
						</label>
						<div className="relative">
							<input
								type="number"
								step="any"
								min="0"
								className={cn(inputStyles, "pr-12 font-mono")}
								placeholder="0.00"
								onChange={(e) => setQuantity(Number(e.target.value))}
								value={quantity || ""}
							/>
							<span className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
								{currencySymbol}
							</span>
						</div>
						<button
							type="button"
							onClick={() => setQuantity(maxCashDisplay)}
							className="text-[9px] font-bold text-blue-500 hover:text-blue-400 uppercase tracking-widest text-left w-full transition-colors mt-1"
						>
							Wstaw MAX: {formatCurrency(convertPLN(asset.quantity))}{" "}
							{currencySymbol}
						</button>
					</div>
				) : (
					// Standard asset view (unit count in SZT + unit price in active display currency)
					<div className="grid grid-cols-2 gap-4">
						<div className="space-y-2">
							<label className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
								Ilość sztuk
							</label>
							<div className="relative">
								<input
									type="number"
									step="any"
									min="0"
									className={cn(inputStyles, "pr-12 font-mono")}
									placeholder="0"
									onChange={(e) => setQuantity(Number(e.target.value))}
									value={quantity || ""}
								/>
								<span className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
									SZT
								</span>
							</div>
							<button
								type="button"
								onClick={() =>
									setQuantity(
										Number.isInteger(asset.quantity)
											? asset.quantity
											: Number(asset.quantity.toFixed(4)),
									)
								}
								className="text-[9px] font-bold text-blue-500 hover:text-blue-400 uppercase tracking-widest text-left w-full transition-colors mt-1"
							>
								Wstaw MAX: {formatMaxQuantity(asset.quantity)} SZT
							</button>
						</div>

						<div className="space-y-2">
							<label className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
								{isBond ? "Cena brutto / szt." : "Cena / szt."}
							</label>
							<div className="relative">
								<input
									type="number"
									step="any"
									min="0"
									value={unitPriceDisplay || ""}
									className={cn(inputStyles, "pr-12 font-mono")}
									onChange={(e) => setUnitPriceDisplay(Number(e.target.value))}
								/>
								<span className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
									{currencySymbol}
								</span>
							</div>
						</div>
					</div>
				)}

				{/* Bond early redemption fee & conditional Belka tax */}
				{isBond && (
					<div className="p-4 rounded-xl bg-black/[0.03] dark:bg-white/[0.03] border border-t-border-subtle space-y-4">
						<div className="space-y-2">
							<div className="flex items-center justify-between gap-2">
								<label className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
									Opłata za wykup / szt.
								</label>
								<button
									type="button"
									onClick={() => setFeePerUnitInput("0")}
									className="text-[9px] font-bold text-blue-500 hover:text-blue-400 uppercase tracking-widest transition-colors"
								>
									Ustaw 0 zł (w terminie)
								</button>
							</div>
							<div className="relative">
								<input
									type="number"
									step="0.01"
									min="0"
									placeholder="0.00"
									value={feePerUnitInput}
									onChange={(e) => setFeePerUnitInput(e.target.value)}
									className={cn(
										inputStyles,
										"pr-12 font-mono",
										!isFeeValid && "border-rose-500 focus:border-rose-500",
									)}
								/>
								<span className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
									PLN
								</span>
							</div>
							{isFeeCapped && quantity > 0 && (
								<p className="text-[10px] text-amber-600 dark:text-amber-400">
									Ograniczono do narosłych odsetek (ochrona nominału).
								</p>
							)}
						</div>

						<label className="flex items-start gap-3 cursor-pointer select-none">
							<input
								type="checkbox"
								checked={applyBelkaTax}
								onChange={(e) => setApplyBelkaTax(e.target.checked)}
								className="mt-0.5 h-4 w-4 rounded border-t-border accent-blue-600 cursor-pointer"
							/>
							<div className="flex-1 space-y-0.5">
								<div className="flex items-center gap-2 flex-wrap">
									<span className="text-xs font-bold text-t-text-primary">
										Uwzględnij podatek Belki (19%)
									</span>
									{defaultTaxExempt && !applyBelkaTax && (
										<span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
											Auto: IKE/IKZE
										</span>
									)}
								</div>
								<p className="text-[10px] text-t-text-tertiary">
									{applyBelkaTax
										? "Liczone od podstawy: odsetki minus opłata za wykup."
										: "Zwolnione z podatku (np. portfel IKE lub IKZE wewnątrz konta)."}
								</p>
							</div>
						</label>
					</div>
				)}

				{/* Execution date (sent at noon UTC to prevent timezone day shifts) */}
				<div className="space-y-2">
					<label className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
						{isCash ? "Data wypłaty / przelewu" : "Data sprzedaży / wykupu"}
					</label>
					<input
						type="date"
						max={todayStr}
						value={executedAtDate}
						onChange={(e) => setExecutedAtDate(e.target.value)}
						className={cn(inputStyles, "font-mono")}
					/>
				</div>

				{/* Cash settlement target options */}
				<div className="space-y-2">
					<label className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
						{isCash
							? "Gdzie przelać środki?"
							: "Gdzie przekazać środki ze sprzedaży?"}
					</label>
					<select
						value={targetId}
						onChange={(e) => setTargetId(e.target.value)}
						className={cn(inputStyles, "cursor-pointer appearance-none")}
					>
						<option value="none">
							{isCash
								? "-- Wypłać na zewnętrzne konto (Nie księguj) --"
								: "-- Zewnętrzne konto (Nie księguj w aplikacji) --"}
						</option>

						{!isCash && (
							<option value={currentPortfolioId}>
								{`🏦 Zostaw w tym portfelu (Wolna Gotówka ${currencySymbol})`}
							</option>
						)}

						{portfoliosWithCash
							.filter((p) => p.id !== currentPortfolioId)
							.map((p) => (
								<option key={p.id} value={p.id}>
									➡️ Zaksięguj na osobnym portfelu o nazwie: &apos;{p.name}
									&apos;
								</option>
							))}
					</select>
				</div>

				{/* Optional note */}
				<div className="space-y-2">
					<label className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
						Notatka (Opcjonalnie)
					</label>
					<textarea
						className={cn(inputStyles, "min-h-[80px] py-3 resize-none")}
						value={note}
						onChange={(e) => setNote(e.target.value)}
						placeholder={
							isCash
								? "Np. Wypłata na wakacje, transfer..."
								: "Np. wykup przedterminowy, rebalansowanie..."
						}
					/>
				</div>

				{/* Profit/loss summary for non-cash assets (displayed in active currency) */}
				{!isCash && quantity > 0 && unitPriceDisplay > 0 && (
					<div
						className={cn(
							"p-4 rounded-xl border animate-in slide-in-from-bottom-2 duration-300 space-y-2",
							isLoss
								? "bg-rose-500/10 border-rose-500/20"
								: "bg-emerald-500/10 border-emerald-500/20",
						)}
					>
						{isBond && (
							<div className="space-y-1.5 border-b border-black/5 dark:border-white/5 pb-2">
								<div className="flex justify-between items-center text-[11px]">
									<span className="text-t-text-secondary">Wartość brutto:</span>
									<span className="font-mono text-t-text-primary">
										{formatCurrency(convertPLN(grossTotalPLN), 2)}{" "}
										{currencySymbol}
									</span>
								</div>
								{effectiveFeePLN > 0 && (
									<div className="flex justify-between items-center text-[11px]">
										<span className="text-t-text-secondary">
											Opłata za wykup:
										</span>
										<span className="font-mono text-rose-600 dark:text-rose-400">
											-{formatCurrency(convertPLN(effectiveFeePLN), 2)}{" "}
											{currencySymbol}
										</span>
									</div>
								)}
								{applyBelkaTax && (
									<div className="flex justify-between items-center text-[11px]">
										<span className="text-t-text-secondary">
											Podatek Belki (19%):
										</span>
										<span
											className={cn(
												"font-mono",
												belkaTaxPLN > 0
													? "text-rose-600 dark:text-rose-400"
													: "text-t-text-tertiary",
											)}
										>
											{belkaTaxPLN > 0 ? "-" : ""}
											{formatCurrency(convertPLN(belkaTaxPLN), 2)}{" "}
											{currencySymbol}
										</span>
									</div>
								)}
							</div>
						)}

						<div className="flex justify-between items-center border-b border-black/5 dark:border-white/5 pb-2">
							<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
								{isBond ? "Trafi na konto (netto):" : "Otrzymasz łącznie:"}
							</span>
							<span className="font-mono text-sm font-black text-t-text-primary">
								{formatCurrency(convertPLN(settlementTotalPLN), 2)}{" "}
								{currencySymbol}
							</span>
						</div>

						<div className="flex justify-between items-center">
							<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
								{isLoss
									? isBond
										? "Szacowana strata netto:"
										: "Szacowana strata:"
									: isBond
										? "Szacowany zysk netto:"
										: "Szacowany zysk:"}
							</span>
							<span
								className={cn(
									"font-mono text-xs font-black",
									isLoss
										? "text-rose-600 dark:text-rose-500"
										: "text-emerald-600 dark:text-emerald-400",
								)}
							>
								{roundedProfitDisplay > 0 ? "+" : ""}
								{formatCurrency(roundedProfitDisplay, 2)} {currencySymbol}
							</span>
						</div>
					</div>
				)}
			</div>

			{/* ================= FOOTER ================= */}
			<div className="p-6 bg-t-bg-base/30 dark:bg-black/20 border-t border-t-border-subtle">
				<button
					type="button"
					disabled={!isValid || isLoading}
					onClick={handleConfirm}
					className={cn(
						"w-full h-12 rounded-xl font-bold uppercase tracking-widest text-[11px] flex justify-center items-center gap-2 shadow-md transition-all",
						isValid && !isLoading
							? "bg-blue-600 hover:bg-blue-500 text-white"
							: "bg-black/5 dark:bg-white/5 text-t-text-tertiary opacity-50 cursor-not-allowed",
					)}
				>
					{isLoading ? (
						<Loader2 className="h-4 w-4 animate-spin" />
					) : isCash ? (
						"Zatwierdź Wypłatę"
					) : (
						"Zatwierdź Sprzedaż"
					)}
				</button>
			</div>
		</div>
	);
}
