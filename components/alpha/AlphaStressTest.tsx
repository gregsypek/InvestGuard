"use client";

import { Activity, RotateCcw, TrendingDown, TrendingUp } from "lucide-react";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useMemo, useState } from "react";

import { cn } from "@/lib/utils";
import { useChartContext } from "../providers/ChartProvider";

export interface StressTestAsset {
	category: string;
	quantity: number;
	currentValue: number;
	investedCapital: number;
}

interface AlphaStressTestProps {
	assets: StressTestAsset[];
}

const SCENARIO_PRESETS = [
	{ id: "crash", label: "Krach", crypto: -50, stocks: -30 },
	{ id: "correction", label: "Korekta", crypto: -25, stocks: -15 },
	{ id: "rally", label: "Rajd", crypto: 40, stocks: 20 },
] as const;

function formatPct(value: number, digits = 1): string {
	const safe = Math.abs(value) < Math.pow(10, -digits) / 2 ? 0 : value;
	return safe.toFixed(digits).replace(".", ",");
}

export function AlphaStressTest({ assets }: AlphaStressTestProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const [cryptoShock, setCryptoShock] = useState(0);
	const [stocksShock, setStocksShock] = useState(0);

	const isCrypto = (a: StressTestAsset) => a.category === "CRYPTO";
	const isBooster = (a: StressTestAsset) => a.category === "BOOSTER";

	const metrics = useMemo(() => {
		const activeAssets = assets.filter((a) => a.quantity > 0);

		const cryptoCurrent = activeAssets
			.filter(isCrypto)
			.reduce((sum, a) => sum + a.currentValue, 0);
		const stocksCurrent = activeAssets
			.filter(isBooster)
			.reduce((sum, a) => sum + a.currentValue, 0);
		const totalInvested = activeAssets.reduce(
			(sum, a) => sum + a.investedCapital,
			0,
		);

		const hasCrypto = cryptoCurrent > 0;
		const hasStocks = stocksCurrent > 0;
		const appliedCryptoShock = hasCrypto ? cryptoShock : 0;
		const appliedStocksShock = hasStocks ? stocksShock : 0;

		const cryptoSimulated = cryptoCurrent * (1 + appliedCryptoShock / 100);
		const stocksSimulated = stocksCurrent * (1 + appliedStocksShock / 100);
		const totalSimulated = cryptoSimulated + stocksSimulated;
		const totalCurrent = cryptoCurrent + stocksCurrent;

		const currentRoi =
			totalInvested > 0
				? ((totalCurrent - totalInvested) / totalInvested) * 100
				: 0;
		const simulatedRoi =
			totalInvested > 0
				? ((totalSimulated - totalInvested) / totalInvested) * 100
				: 0;
		const impactPLN = totalSimulated - totalCurrent;

		return {
			cryptoCurrent,
			stocksCurrent,
			hasCrypto,
			hasStocks,
			appliedCryptoShock,
			appliedStocksShock,
			totalCurrent,
			totalSimulated,
			currentRoi,
			simulatedRoi,
			impactPLN,
		};
	}, [assets, cryptoShock, stocksShock]);

	const hasAnyShock =
		metrics.appliedCryptoShock !== 0 || metrics.appliedStocksShock !== 0;

	if (metrics.totalCurrent <= 0) {
		return (
			<div className="w-full bg-t-bg-panel border border-t-border rounded-2xl p-8 text-center">
				<p className="text-sm font-semibold text-t-text-primary">
					Brak aktywnych pozycji Alpha do symulacji
				</p>
				<p className="text-xs text-t-text-tertiary mt-1">
					Dodaj pozycję z kategorii Booster lub Krypto, aby przetestować
					scenariusze rynkowe.
				</p>
			</div>
		);
	}

	return (
		<div className="w-full bg-t-bg-panel border border-t-border rounded-2xl p-4 sm:p-6 lg:p-8 shadow-sm">
			<div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12">
				{/* LEWA: SUWAKI (STEROWANIE) */}
				<div className="space-y-6 flex flex-col justify-center">
					{/* Presety scenariuszy */}
					<div className="flex flex-wrap items-center gap-2">
						<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary mr-1">
							Scenariusz:
						</span>
						{SCENARIO_PRESETS.map((preset) => {
							const targetCrypto = metrics.hasCrypto ? preset.crypto : 0;
							const targetStocks = metrics.hasStocks ? preset.stocks : 0;
							const isActive =
								metrics.appliedCryptoShock === targetCrypto &&
								metrics.appliedStocksShock === targetStocks &&
								(targetCrypto !== 0 || targetStocks !== 0);

							return (
								<button
									key={preset.id}
									type="button"
									onClick={() => {
										if (metrics.hasCrypto) setCryptoShock(preset.crypto);
										if (metrics.hasStocks) setStocksShock(preset.stocks);
									}}
									className={cn(
										"px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider border transition-all cursor-pointer",
										isActive
											? "bg-theme-soft text-theme-primary border-theme-border"
											: "bg-black/5 dark:bg-white/5 text-t-text-secondary border-t-border-subtle hover:text-t-text-primary",
									)}
								>
									{preset.label}
								</button>
							);
						})}
					</div>

					{/* Suwak Krypto */}
					<div className={cn("space-y-3", !metrics.hasCrypto && "opacity-45")}>
						<div className="flex justify-between items-end gap-4">
							<div className="space-y-0.5">
								<label
									htmlFor="shock-crypto"
									className="flex items-center gap-2 text-xs sm:text-sm font-bold text-t-text-primary uppercase tracking-widest"
								>
									<span>Szok na Krypto</span>
									{!metrics.hasCrypto && (
										<span className="text-[9px] px-1.5 py-0.5 rounded border border-t-border-subtle text-t-text-tertiary">
											Brak pozycji
										</span>
									)}
								</label>
								<p className="text-[9px] sm:text-[10px] text-t-text-tertiary uppercase tracking-widest tabular-nums">
									Obecna wartość:{" "}
									{formatCurrency(convertPLN(metrics.cryptoCurrent), 0)}{" "}
									{currencySymbol}
								</p>
							</div>
							<span
								className={cn(
									"text-lg sm:text-xl font-black font-mono tabular-nums shrink-0",
									metrics.appliedCryptoShock > 0
										? "text-emerald-500"
										: metrics.appliedCryptoShock < 0
											? "text-rose-500"
											: "text-t-text-secondary",
								)}
							>
								{metrics.appliedCryptoShock > 0 ? "+" : ""}
								{metrics.appliedCryptoShock}%
							</span>
						</div>
						<input
							id="shock-crypto"
							type="range"
							min="-80"
							max="80"
							step="5"
							disabled={!metrics.hasCrypto}
							value={metrics.appliedCryptoShock}
							onChange={(e) => setCryptoShock(Number(e.target.value))}
							className="w-full h-2 bg-black/10 dark:bg-white/10 rounded-lg appearance-none cursor-pointer disabled:cursor-not-allowed accent-(--theme-primary) hover:opacity-90 transition-opacity"
						/>
					</div>

					{/* Suwak Akcje */}
					<div className={cn("space-y-3", !metrics.hasStocks && "opacity-45")}>
						<div className="flex justify-between items-end gap-4">
							<div className="space-y-0.5">
								<label
									htmlFor="shock-stocks"
									className="flex items-center gap-2 text-xs sm:text-sm font-bold text-t-text-primary uppercase tracking-widest"
								>
									<span>Szok na Akcjach</span>
									{!metrics.hasStocks && (
										<span className="text-[9px] px-1.5 py-0.5 rounded border border-t-border-subtle text-t-text-tertiary">
											Brak pozycji
										</span>
									)}
								</label>
								<p className="text-[9px] sm:text-[10px] text-t-text-tertiary uppercase tracking-widest tabular-nums">
									Obecna wartość:{" "}
									{formatCurrency(convertPLN(metrics.stocksCurrent), 0)}{" "}
									{currencySymbol}
								</p>
							</div>
							<span
								className={cn(
									"text-lg sm:text-xl font-black font-mono tabular-nums shrink-0",
									metrics.appliedStocksShock > 0
										? "text-emerald-500"
										: metrics.appliedStocksShock < 0
											? "text-rose-500"
											: "text-t-text-secondary",
								)}
							>
								{metrics.appliedStocksShock > 0 ? "+" : ""}
								{metrics.appliedStocksShock}%
							</span>
						</div>
						<input
							id="shock-stocks"
							type="range"
							min="-50"
							max="50"
							step="5"
							disabled={!metrics.hasStocks}
							value={metrics.appliedStocksShock}
							onChange={(e) => setStocksShock(Number(e.target.value))}
							className="w-full h-2 bg-black/10 dark:bg-white/10 rounded-lg appearance-none cursor-pointer disabled:cursor-not-allowed accent-(--theme-primary) hover:opacity-90 transition-opacity"
						/>
					</div>

					<div className="flex justify-end pt-1">
						<button
							type="button"
							disabled={!hasAnyShock}
							onClick={() => {
								setCryptoShock(0);
								setStocksShock(0);
							}}
							className="inline-flex items-center gap-1.5 text-[10px] sm:text-xs font-bold text-t-text-tertiary hover:text-t-text-primary uppercase tracking-widest transition-colors py-2 px-3 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
						>
							<RotateCcw className="w-3.5 h-3.5" />
							Resetuj symulację
						</button>
					</div>
				</div>

				{/* PRAWA: WYNIKI SYMULACJI */}
				<div className="bg-black/5 dark:bg-white/5 border border-t-border-subtle rounded-xl p-4 sm:p-6 flex flex-col justify-center">
					<div className="flex items-center gap-2 mb-4 sm:mb-6 text-t-text-secondary">
						<Activity className="w-4 h-4 sm:w-5 sm:h-5 text-theme-primary" />
						<span className="text-[10px] sm:text-xs font-bold uppercase tracking-widest">
							Projekcja Portfela Alpha
						</span>
					</div>

					<div className="space-y-4 sm:space-y-5">
						<div className="flex flex-wrap justify-between items-center gap-2 border-b border-t-border-subtle pb-3 sm:pb-4">
							<div className="flex flex-col">
								<span className="text-xs sm:text-sm font-bold text-t-text-tertiary uppercase tracking-widest">
									Nowa Wycena
								</span>
								<span className="text-[10px] text-t-text-tertiary tabular-nums">
									Obecnie: {formatCurrency(convertPLN(metrics.totalCurrent), 0)}{" "}
									{currencySymbol}
								</span>
							</div>
							<span className="text-xl sm:text-2xl font-black font-mono tabular-nums text-t-text-primary">
								{formatCurrency(convertPLN(metrics.totalSimulated), 0)}
								<span className="text-xs sm:text-sm text-t-text-tertiary uppercase tracking-widest ml-1">
									{currencySymbol}
								</span>
							</span>
						</div>

						<div className="flex flex-wrap justify-between items-center gap-2 border-b border-t-border-subtle pb-3 sm:pb-4">
							<div className="flex flex-col">
								<span className="text-xs sm:text-sm font-bold text-t-text-tertiary uppercase tracking-widest">
									Zrewidowane ROI
								</span>
								<span className="text-[10px] text-t-text-tertiary tabular-nums">
									Obecnie: {metrics.currentRoi > 0 ? "+" : ""}
									{formatPct(metrics.currentRoi, 1)}%
								</span>
							</div>
							<span
								className={cn(
									"text-xl sm:text-2xl font-black font-mono tabular-nums tracking-tight",
									metrics.simulatedRoi > 0
										? "text-emerald-500"
										: metrics.simulatedRoi < 0
											? "text-rose-500"
											: "text-t-text-primary",
								)}
							>
								{metrics.simulatedRoi > 0 ? "+" : ""}
								{formatPct(metrics.simulatedRoi, 1)}%
							</span>
						</div>

						<div className="flex flex-wrap justify-between items-center gap-2">
							<span className="text-xs sm:text-sm font-bold text-t-text-tertiary uppercase tracking-widest">
								Wpływ szoku
							</span>
							<div
								className={cn(
									"flex items-center gap-1.5 text-base sm:text-lg font-black font-mono tabular-nums",
									metrics.impactPLN > 0
										? "text-emerald-500"
										: metrics.impactPLN < 0
											? "text-rose-500"
											: "text-t-text-secondary",
								)}
							>
								{metrics.impactPLN > 0 ? (
									<TrendingUp className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
								) : metrics.impactPLN < 0 ? (
									<TrendingDown className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
								) : null}
								<span>
									{metrics.impactPLN > 0 ? "+" : ""}
									{formatCurrency(convertPLN(metrics.impactPLN), 0)}
									<span className="text-[10px] sm:text-xs text-current opacity-70 uppercase tracking-widest ml-1">
										{currencySymbol}
									</span>
								</span>
							</div>
						</div>
					</div>
				</div>
			</div>
		</div>
	);
}
