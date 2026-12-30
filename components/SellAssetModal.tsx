"use client";

import { Loader2, X } from "lucide-react";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useEffect, useState } from "react";

import { Asset } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useChartContext } from "./providers/ChartProvider";

interface SellAssetModalProps {
	asset: Asset;
	portfoliosWithCash: { id: string; name: string }[];
	currentPortfolioId: string;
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

function formatMaxQuantity(value: number): string {
	return Number.isInteger(value)
		? String(value)
		: Number(value.toFixed(4)).toString();
}

export function SellAssetModal({
	asset,
	portfoliosWithCash,
	currentPortfolioId,
	onConfirm,
	onClose,
	isLoading,
}: SellAssetModalProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const isCash = asset.category === "CASH";
	const todayStr = getTodayLocalDateStr();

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

	// Preserve up to 4 decimals so bond unit values like 101.387 do not drift on full sales
	useEffect(() => {
		if (!isCash) {
			setUnitPriceDisplay(roundPriceInput(convertPLN(baseUnitPricePLN)));
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [currency, baseUnitPricePLN, isCash]);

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
	const totalValuePLN = isCash ? quantityPLN : quantity * unitPricePLN;

	const avgPurchasePricePLN = isCash
		? 1
		: asset.quantity > 0
			? asset.investedCapital / asset.quantity
			: 0;
	const estimatedProfitPLN = (unitPricePLN - avgPurchasePricePLN) * quantity;
	const roundedProfitDisplay =
		Math.round(convertPLN(estimatedProfitPLN) * 100) / 100;
	const isLoss = roundedProfitDisplay < 0;

	const maxTolerance = isCash ? 0.01 : 1e-4;
	const isValid =
		Number.isFinite(quantity) &&
		quantity > 0 &&
		quantityPLN <= asset.quantity + maxTolerance &&
		Number.isFinite(unitPricePLN) &&
		unitPricePLN > 0 &&
		targetId !== "" &&
		Boolean(executedAtDate);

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
								Cena / szt.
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
								: "Np. wykup przedterminowy, opłata, rebalansowanie..."
						}
					/>
				</div>

				{/* Profit/loss summary for non-cash assets (displayed in active currency) */}
				{!isCash && quantity > 0 && unitPriceDisplay > 0 && (
					<div
						className={cn(
							"p-4 rounded-xl border animate-in slide-in-from-bottom-2 duration-300",
							isLoss
								? "bg-rose-500/10 border-rose-500/20"
								: "bg-emerald-500/10 border-emerald-500/20",
						)}
					>
						<div className="flex justify-between items-center border-b border-black/5 dark:border-white/5 pb-2 mb-2">
							<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
								Otrzymasz łącznie:
							</span>
							<span className="font-mono text-sm font-black text-t-text-primary">
								{formatCurrency(convertPLN(totalValuePLN), 2)} {currencySymbol}
							</span>
						</div>
						<div className="flex justify-between items-center">
							<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
								{isLoss ? "Szacowana strata:" : "Szacowany zysk:"}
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
					onClick={() =>
						onConfirm({
							quantity: isCash ? Number(quantityPLN.toFixed(2)) : quantity,
							price: Number(totalValuePLN.toFixed(2)),
							targetId,
							note,
							executedAt: `${executedAtDate}T12:00:00.000Z`,
						})
					}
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
