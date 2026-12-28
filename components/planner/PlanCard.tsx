"use client";

import {
	AlertDialog,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "../ui/alert-dialog";
import {
	BOND_CONFIG,
	CATEGORY_LABELS,
	COLORS,
	inputStyles,
} from "@/lib/constants";
import {
	CalendarIcon,
	CheckSquare,
	Clock,
	Loader2,
	Lock,
	PlusCircle,
	Recycle,
	RefreshCw,
	Trash2,
	Wand2,
} from "lucide-react";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import type { InvestmentPlan, Portfolio } from "@prisma/client";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "../ui/select";
import {
	closePlanWithoutExecution,
	deleteInvestmentPlan,
	executePlan,
} from "@/lib/actions/planner.actions";
import { cn, generateBondName } from "@/lib/utils";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SimpleSwitch } from "../ui/SimpleSwitchProps";
import { Slider } from "../ui/slider";
import { fetchMagicFillData } from "@/lib/actions/magic-actions";
import { toast } from "sonner";
import { useChartContext } from "../providers/ChartProvider";
import { useRouter } from "next/navigation";

// Extend the Plan type to include the related Portfolio name
type PlanWithPortfolio = InvestmentPlan & {
	portfolio?: Portfolio | null;
};

interface TransactionSummary {
	id: string;
	portfolioId: string;
	category: string;
	executedValue: number;
	assetName: string;
	ticker: string | null;
	executedAt: Date;
	originalPrice: number | null;
	originalCurrency: string | null;
	quantity: number;
}

interface PlanCardProps {
	plan: PlanWithPortfolio;
	isLocked: boolean;
	hasCashInPortfolio: boolean;
	allPortfoliosWithCash: {
		id: string;
		name: string;
		assets?: {
			id: string;
			name: string;
			ticker: string | null;
			category: string;
		}[];
	}[];
	isDemo?: boolean;
	currentMonthTransactions?: TransactionSummary[];
}

// Extract clean ticker (e.g. "EDO (10-letnie)" -> "EDO") for bonds
function getInitialTicker(plan: PlanWithPortfolio): string {
	if (plan.targetCategory === "BONDS") {
		const rawString = plan.ticker || plan.name || "";
		return rawString.split(" ")[0].toUpperCase();
	}
	return plan.ticker || "";
}

function getInitialName(plan: PlanWithPortfolio): string {
	return (
		plan.name ||
		`Zakup: ${CATEGORY_LABELS[plan.targetCategory as keyof typeof CATEGORY_LABELS] || plan.targetCategory}`
	);
}

// Format today's local date as YYYY-MM-DD for default purchase date input
function getLocalTodayIso(): string {
	const now = new Date();
	return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function PlanCard({
	plan,
	isLocked,
	allPortfoliosWithCash,
	isDemo,
	currentMonthTransactions = [],
}: PlanCardProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const router = useRouter();
	const [isOpen, setIsOpen] = useState(false);
	const [isPending, setIsPending] = useState(false);
	const [isCloseModalOpen, setIsCloseModalOpen] = useState(false);
	const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);

	const [finalTicker, setFinalTicker] = useState(() => getInitialTicker(plan));
	const [finalName, setFinalName] = useState(() => getInitialName(plan));
	const [selectedAssetId, setSelectedAssetId] = useState<string>("new");
	const [originalCurrency, setOriginalCurrency] = useState("PLN");
	const [exchangeRate, setExchangeRate] = useState(1);
	const [volume, setVolume] = useState<number | "">("");
	const [conviction, setConviction] = useState(plan.conviction ?? 50);

	const originalTarget = Number(plan.originalValue ?? plan.value) || 0;
	const currentPlanValue = Number(plan.value) || 0;

	const [finalValue, setFinalValue] = useState<number | string>(
		currentPlanValue,
	);
	const [purchasePrice, setPurchasePrice] = useState<number>(
		plan.targetCategory === "BONDS" ? 100 : 0,
	);
	const [purchaseDate, setPurchaseDate] = useState(() => getLocalTodayIso());
	const [isMagicLoading, setIsMagicLoading] = useState(false);
	const [interestRate, setInterestRate] = useState<string>("0");
	const [executionNote, setExecutionNote] = useState("");
	const [isBooked, setIsBooked] = useState(false);
	const [sourcePortfolioId, setSourcePortfolioId] = useState("");

	const isCash = plan.targetCategory === "CASH";
	const isBond = plan.targetCategory === "BONDS";

	// Assets matching the target category inside the destination portfolio
	const targetPortfolioAssets = useMemo(() => {
		const targetPortfolio = allPortfoliosWithCash.find(
			(p) => p.id === plan.portfolioId,
		);
		const assets = targetPortfolio?.assets || [];

		return assets.filter((a) => {
			if (a.category === "CASH" || a.category === "BONDS") return false;
			return a.category === plan.targetCategory;
		});
	}, [allPortfoliosWithCash, plan.portfolioId, plan.targetCategory]);

	// Detect already invested sum in current month (skipped for future locked plans to avoid false matches)
	const alreadyInvested = useMemo(() => {
		const planRecordSum = Math.max(0, originalTarget - currentPlanValue);
		if (isLocked) return planRecordSum;

		let historySum = 0;
		if (currentMonthTransactions.length > 0) {
			historySum = currentMonthTransactions
				.filter((tx) => {
					if (tx.portfolioId !== plan.portfolioId) return false;

					const activeTicker = (finalTicker || plan.ticker || "")
						.toUpperCase()
						.trim();
					const txTicker = (tx.ticker || "").toUpperCase();

					if (activeTicker) {
						if (isBond) return txTicker.includes(activeTicker);
						return txTicker === activeTicker;
					}

					return tx.category === plan.targetCategory;
				})
				.reduce((sum, tx) => sum + Math.abs(tx.executedValue), 0);
		}

		return Math.max(historySum, planRecordSum);
	}, [
		isLocked,
		currentMonthTransactions,
		plan.portfolioId,
		plan.targetCategory,
		plan.ticker,
		finalTicker,
		isBond,
		originalTarget,
		currentPlanValue,
	]);

	const isGoalMet =
		!isLocked && originalTarget > 0 && alreadyInvested >= originalTarget;
	const remainingToInvest = Math.max(0, originalTarget - alreadyInvested);

	// Auto-generate official Polish bond series name when ticker or purchase date changes
	useEffect(() => {
		if (isBond && finalTicker) {
			setFinalName(generateBondName(finalTicker, purchaseDate));
		}
	}, [purchaseDate, finalTicker, isBond, isOpen]);

	// Reset selected asset mode if no matching assets exist in the portfolio
	useEffect(() => {
		if (targetPortfolioAssets.length === 0 && selectedAssetId !== "new") {
			setSelectedAssetId("new");
		}
	}, [targetPortfolioAssets, selectedAssetId]);

	// Initialize remaining amount once when modal opens instead of overwriting user input while typing
	useEffect(() => {
		if (isOpen) {
			setFinalValue(alreadyInvested > 0 ? remainingToInvest : currentPlanValue);
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [isOpen]);

	const handleAssetModeChange = (nextAssetId: string) => {
		setSelectedAssetId(nextAssetId);
		if (nextAssetId !== "new") {
			const asset = targetPortfolioAssets.find((a) => a.id === nextAssetId);
			if (asset) {
				setFinalTicker(asset.ticker || "");
				setFinalName(asset.name);
			}
		} else {
			setFinalTicker(getInitialTicker(plan));
			setFinalName(getInitialName(plan));
		}
	};

	const parsedFinalValue = Number(finalValue);
	const bondUnitPrice = Number(purchasePrice) || 100;
	const isBondAmountInvalid =
		isBond &&
		(!Number.isFinite(parsedFinalValue) ||
			parsedFinalValue <= 0 ||
			Math.abs(parsedFinalValue % bondUnitPrice) > 0.001);

	const handleExecute = async () => {
		if (isLocked) {
			toast.error(`Ten plan jest zablokowany do ${plan.plannedDate}.`);
			return;
		}

		if (isDemo) {
			toast.info("Tryb Edukacyjny", {
				description:
					"W wersji demo nie można realizować planów. Funkcja ta automatycznie księguje zakup i odejmuje gotówkę z wybranego portfela.",
			});
			return;
		}

		const effectivePrice = isCash
			? 1
			: Number(purchasePrice) || (isBond ? 100 : 1);
		const parsedRate = parseFloat(String(interestRate).replace(",", "."));
		const rateAsFloat = Number.isFinite(parsedRate) ? parsedRate : 0;

		if (!Number.isFinite(parsedFinalValue) || parsedFinalValue <= 0) {
			toast.error("Kwota zakupu musi być większa od zera.");
			return;
		}

		if (effectivePrice < 0) {
			toast.error("Kurs zakupu nie może być ujemny.");
			return;
		}

		if (isBond && Math.abs(parsedFinalValue % effectivePrice) > 0.001) {
			toast.error(
				`Kwota obligacji musi być wielokrotnością ${effectivePrice} PLN.`,
			);
			return;
		}

		// Calculate effective FX rate from volume and unit price
		let effectiveExchangeRate = exchangeRate;
		if (!isCash && !isBond && volume && effectivePrice > 0) {
			effectiveExchangeRate =
				parsedFinalValue / (Number(volume) * effectivePrice);
		}

		setIsPending(true);
		try {
			// Pass all 12 arguments matching executePlan signature
			// Note: conviction slider value is currently kept local until executePlan accepts it
			const result = await executePlan(
				plan.id,
				parsedFinalValue,
				effectivePrice,
				isBooked,
				sourcePortfolioId,
				executionNote,
				finalName,
				purchaseDate,
				rateAsFloat,
				finalTicker,
				originalCurrency,
				effectiveExchangeRate,
				plan.targetCategory === "BOOSTER" ? conviction : undefined,
			);

			if (result.success) {
				toast.success("Plan zrealizowany pomyślnie!");
				setIsOpen(false);
				router.refresh();
			} else {
				toast.error(
					"Błąd: " +
						("error" in result ? String(result.error) : "Nieznany błąd"),
				);
			}
		} catch {
			toast.error("Błąd połączenia. Spróbuj ponownie.");
		} finally {
			setIsPending(false);
		}
	};

	const handleConfirmDelete = async () => {
		if (isDemo) {
			setIsDeleteModalOpen(false);
			toast.error("Akcja zablokowana", {
				description: "Usuwanie planów jest wyłączone w trybie podglądu.",
			});
			return;
		}

		setIsPending(true);
		try {
			const res = await deleteInvestmentPlan(plan.id);
			if (res.success) {
				toast.success("Plan został usunięty.");
				setIsDeleteModalOpen(false);
				router.refresh();
			} else {
				toast.error(
					"Błąd: " + ("error" in res ? String(res.error) : "Nieznany błąd"),
				);
			}
		} catch {
			toast.error("Błąd połączenia. Spróbuj ponownie.");
		} finally {
			setIsPending(false);
		}
	};

	const handleMagicFill = async () => {
		const currentTicker = finalTicker || plan.ticker;
		if (!currentTicker || isCash || isBond) {
			toast.error("Podaj ticker (np. AAPL.US), aby pobrać kurs.");
			return;
		}

		setIsMagicLoading(true);
		try {
			const result = await fetchMagicFillData(currentTicker, purchaseDate, 1);

			if (result.success && result.data) {
				setPurchasePrice(Number(result.data.originalPrice));
				setOriginalCurrency(result.data.originalCurrency);
				setExchangeRate(Number(result.data.exchangeRate));

				if (
					"name" in result.data &&
					(result.data as { name?: string }).name &&
					selectedAssetId === "new"
				) {
					setFinalName((result.data as { name: string }).name);
				}

				if (
					Number.isFinite(parsedFinalValue) &&
					parsedFinalValue > 0 &&
					Number(result.data.originalPrice) > 0 &&
					Number(result.data.exchangeRate) > 0
				) {
					const calcVol =
						parsedFinalValue /
						(Number(result.data.originalPrice) *
							Number(result.data.exchangeRate));
					setVolume(Number(calcVol.toFixed(6)));
				}

				toast.success(
					`Pobrano kurs: ${result.data.originalPrice.toFixed(2)} ${result.data.originalCurrency} (NBP: ${result.data.exchangeRate.toFixed(4)})`,
				);
			} else {
				toast.error(result.message);
			}
		} catch {
			toast.error("Wystąpił błąd komunikacji z API.");
		} finally {
			setIsMagicLoading(false);
		}
	};

	const handleCloseWithoutExecution = async () => {
		if (isDemo) {
			setIsCloseModalOpen(false);
			toast.error("Akcja zablokowana", {
				description: "Zamykanie planów jest wyłączone w trybie podglądu.",
			});
			return;
		}

		setIsPending(true);
		try {
			const res = await closePlanWithoutExecution(plan.id);
			if (res.success) {
				toast.success("Plan oznaczony jako zrealizowany!");
				setIsOpen(false);
				setIsCloseModalOpen(false);
				router.refresh();
			} else {
				toast.error(
					"Błąd: " + ("error" in res ? String(res.error) : "Nieznany błąd"),
				);
			}
		} catch {
			toast.error("Błąd połączenia. Spróbuj ponownie.");
		} finally {
			setIsPending(false);
		}
	};

	const displayTitle = getInitialName(plan);

	return (
		<div
			className={cn(
				"group relative rounded-2xl p-4 sm:p-5 transition-all duration-300 flex flex-col h-full w-full",
				"bg-t-bg-panel border border-t-border hover:border-theme-border/60 hover:shadow-md",
				isLocked && "opacity-80 hover:opacity-100",
			)}
		>
			<div className="flex flex-col flex-1 min-w-0">
				{/* CARD HEADER */}
				<div className="flex justify-between items-start gap-3">
					<div className="flex flex-col min-w-0 flex-1 gap-1.5">
						<div className="flex items-center gap-2 w-full min-w-0">
							{plan.isRecurring && (
								<div
									className="flex h-5 w-5 sm:h-6 sm:w-6 shrink-0 items-center justify-center rounded-full bg-blue-500/10 border border-blue-500/20"
									title="Plan cykliczny"
								>
									<RefreshCw className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-blue-500" />
								</div>
							)}

							<span
								className="h-2.5 w-2.5 rounded-full shrink-0"
								style={{
									backgroundColor:
										COLORS[plan.targetCategory as keyof typeof COLORS] ||
										"#94a3b8",
								}}
							/>

							<h3
								title={displayTitle}
								className="text-sm sm:text-base font-bold truncate text-t-text-primary flex-1 min-w-0"
							>
								{displayTitle}
							</h3>

							{plan.conviction !== null &&
								plan.conviction !== undefined &&
								plan.conviction > 0 && (
									<span className="text-[9px] sm:text-[10px] font-bold text-blue-500 bg-blue-500/10 px-1.5 py-0.5 rounded border border-blue-500/20 tabular-nums shrink-0">
										{plan.conviction}%
									</span>
								)}
						</div>

						{/* Sub-header: category, portfolio, optional ticker, and lock badge */}
						<div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
							<p className="text-[9px] sm:text-[10px] text-t-text-tertiary font-bold uppercase tracking-widest truncate">
								{CATEGORY_LABELS[
									plan.targetCategory as keyof typeof CATEGORY_LABELS
								] || plan.targetCategory}
								{plan.portfolio?.name ? ` • ${plan.portfolio.name}` : ""}
							</p>

							{plan.ticker && (
								<span className="text-[9px] font-mono font-bold text-t-text-secondary bg-black/5 dark:bg-white/5 px-1.5 py-0.5 rounded border border-t-border-subtle">
									{plan.ticker}
								</span>
							)}

							{isLocked && (
								<div className="flex items-center gap-1 bg-amber-500/10 border border-amber-500/20 px-1.5 py-0.5 rounded">
									<Clock className="w-3 h-3 text-amber-500" />
									<span className="text-[9px] font-bold text-amber-600 dark:text-amber-500 uppercase tracking-widest">
										Od {plan.plannedDate}
									</span>
								</div>
							)}
						</div>
					</div>

					{/* Action buttons remain subtly visible on desktop for discoverability and touch laptops */}
					<div className="flex items-center gap-1 shrink-0 opacity-100 lg:opacity-75 group-hover:opacity-100 transition-opacity">
						<button
							type="button"
							title={isLocked ? "Podejrzyj lub zamknij plan" : "Zrealizuj plan"}
							aria-label={
								isLocked ? "Podejrzyj lub zamknij plan" : "Zrealizuj plan"
							}
							onClick={() => setIsOpen(true)}
							className="p-2 sm:p-2.5 rounded-xl bg-black/5 dark:bg-white/5 text-t-text-secondary hover:bg-emerald-500/10 hover:text-emerald-500 transition-colors border border-transparent hover:border-emerald-500/20 cursor-pointer"
						>
							<CheckSquare className="w-4 h-4" />
						</button>

						<Button
							type="button"
							variant="ghost"
							size="icon"
							title="Usuń plan"
							aria-label="Usuń plan"
							onClick={() => setIsDeleteModalOpen(true)}
							className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl text-t-text-tertiary hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
						>
							<Trash2 className="h-4 w-4" />
						</Button>
					</div>
				</div>

				{/* KPI row */}
				<div className="grid grid-cols-2 gap-4 mt-4 pt-4 border-t border-t-border-subtle">
					<div className="flex flex-col gap-1 min-w-0">
						<p className="font-mono text-[9px] sm:text-[10px] text-t-text-tertiary uppercase tracking-widest">
							Planowana kwota
						</p>
						<p className="text-sm sm:text-base font-black tracking-tight text-t-text-primary truncate tabular-nums">
							{formatCurrency(convertPLN(currentPlanValue))}
							<span className="text-[9px] sm:text-[10px] font-bold text-t-text-tertiary ml-1 uppercase">
								{currencySymbol}
							</span>
						</p>
					</div>
					<div className="flex flex-col gap-1 items-end">
						<p className="font-mono text-[9px] sm:text-[10px] text-t-text-tertiary uppercase tracking-widest">
							Termin
						</p>
						<div className="inline-flex items-center gap-1.5 text-xs font-bold text-t-text-primary bg-t-bg-base px-2.5 py-0.5 rounded-md border border-t-border tabular-nums">
							<CalendarIcon size={12} className="text-blue-500" />
							{plan.plannedDate}
						</div>
					</div>
				</div>

				{/* Status banners & rationale pinned to card bottom */}
				<div className="mt-auto flex flex-col gap-2 pt-4">
					{isGoalMet ? (
						<div className="px-3 py-2 bg-emerald-500/10 border border-emerald-500/20 rounded-lg flex items-center justify-between gap-2 animate-in fade-in">
							<span className="text-[10px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
								Cel Osiągnięty
							</span>
							<span className="text-[11px] sm:text-xs font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
								{formatCurrency(convertPLN(alreadyInvested))} {currencySymbol}
							</span>
						</div>
					) : alreadyInvested > 0 ? (
						<div className="px-3 py-2 bg-amber-500/10 border border-amber-500/20 rounded-lg flex items-center justify-between gap-2 animate-in fade-in">
							<span className="text-[10px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-500">
								Zainwestowano
							</span>
							<span className="text-[11px] sm:text-xs font-black text-amber-600 dark:text-amber-500 tabular-nums">
								{formatCurrency(convertPLN(alreadyInvested))} {currencySymbol}
							</span>
						</div>
					) : null}

					{plan.rationale && (
						<div className="text-[10px] sm:text-[11px] text-t-text-secondary leading-relaxed italic border-l-2 border-blue-500/40 pl-3 py-1.5 bg-t-bg-base/50 rounded-r-lg">
							&quot;{plan.rationale}&quot;
						</div>
					)}
				</div>
			</div>

			{/* ======================= EXECUTION MODAL ======================= */}
			<Dialog open={isOpen} onOpenChange={setIsOpen}>
				<DialogContent className="max-w-4xl w-[95vw] bg-t-bg-panel/95 backdrop-blur-xl border-t-border shadow-2xl rounded-2xl p-6 md:p-8 max-h-[90vh] overflow-y-auto overflow-x-hidden">
					<form
						onSubmit={(e) => {
							e.preventDefault();
							handleExecute();
						}}
					>
						<DialogHeader className="space-y-3">
							<div className="h-12 w-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center mb-1">
								<RefreshCw className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
							</div>
							<DialogTitle className="text-2xl font-black tracking-tight text-t-text-primary">
								Potwierdź realizację
							</DialogTitle>
							<DialogDescription className="text-sm font-medium text-t-text-secondary">
								Uzupełnij ostateczne parametry transakcji rynkowej.
							</DialogDescription>
						</DialogHeader>

						{isLocked && (
							<div className="mt-4 px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center gap-2 text-xs text-amber-700 dark:text-amber-400">
								<Lock className="w-4 h-4 shrink-0" />
								<span>
									Plan zaplanowany na <strong>{plan.plannedDate}</strong> —
									księgowanie jest zablokowane, ale możesz zamknąć go ręcznie
									bez księgowania.
								</span>
							</div>
						)}

						<div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 py-5 overflow-x-hidden">
							{/* PURCHASE DATE */}
							<div className="col-span-1 space-y-2">
								<Label className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
									Data zakupu
								</Label>
								<Input
									type="date"
									value={purchaseDate}
									onChange={(e) => setPurchaseDate(e.target.value)}
									className={cn(inputStyles, "bg-t-bg-base border-t-border")}
								/>
							</div>

							{/* INTEREST RATE (BONDS ONLY) */}
							{isBond && (
								<div className="col-span-1 space-y-2">
									<Label className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
										Oprocentowanie (%)
									</Label>
									<Input
										type="text"
										inputMode="decimal"
										value={interestRate}
										onChange={(e) =>
											setInterestRate(e.target.value.replace(",", "."))
										}
										className={cn(inputStyles, "bg-t-bg-base border-t-border")}
									/>
								</div>
							)}

							{/* ASSET IDENTITY SECTION */}
							<div className="col-span-1 md:col-span-2 space-y-2">
								<Label className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
									Nazwa aktywa (seria)
								</Label>
								<div className="space-y-4 rounded-xl border border-t-border p-4 bg-t-bg-base/50">
									{!isCash && targetPortfolioAssets.length > 0 && (
										<div className="flex flex-wrap items-center gap-2 p-1.5 w-fit bg-t-bg-panel rounded-xl border border-t-border-subtle">
											<button
												type="button"
												onClick={() => handleAssetModeChange("new")}
												className={cn(
													"flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer",
													selectedAssetId === "new"
														? "bg-t-bg-base shadow-sm text-t-text-primary border border-t-border"
														: "text-t-text-tertiary border border-transparent hover:text-t-text-primary",
												)}
											>
												<PlusCircle size={14} /> Wprowadź ticker ręcznie
											</button>
											<button
												type="button"
												onClick={() =>
													handleAssetModeChange(targetPortfolioAssets[0].id)
												}
												className={cn(
													"flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer",
													selectedAssetId !== "new"
														? "bg-t-bg-base shadow-sm text-t-text-primary border border-t-border"
														: "text-t-text-tertiary border border-transparent hover:text-t-text-primary",
												)}
											>
												<Recycle size={14} /> Dokup z portfela
											</button>
										</div>
									)}

									{selectedAssetId !== "new" ? (
										<div className="space-y-2 animate-in fade-in">
											<Label className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
												Wybierz zasób z portfela (odziedziczy ticker i nazwę)
											</Label>
											<Select
												value={selectedAssetId}
												onValueChange={handleAssetModeChange}
											>
												<SelectTrigger className={inputStyles}>
													<SelectValue placeholder="Wybierz aktywo..." />
												</SelectTrigger>
												<SelectContent className="bg-t-bg-panel border border-t-border shadow-xl">
													{targetPortfolioAssets.map((asset) => (
														<SelectItem key={asset.id} value={asset.id}>
															{asset.name} {asset.ticker && `(${asset.ticker})`}
														</SelectItem>
													))}
												</SelectContent>
											</Select>
										</div>
									) : isBond ? (
										<div className="space-y-2">
											<Label className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary flex items-center justify-between">
												<span>Wybierz typ obligacji (wymagane)</span>
												<span className="text-amber-500">*</span>
											</Label>
											<Select
												value={finalTicker}
												onValueChange={(value) => setFinalTicker(value)}
											>
												<SelectTrigger
													className={cn(
														inputStyles,
														"bg-t-bg-base border-t-border",
													)}
												>
													<SelectValue placeholder="Wybierz serię (np. EDO, ROD)..." />
												</SelectTrigger>
												<SelectContent className="bg-t-bg-panel border border-t-border shadow-xl">
													{Object.entries(BOND_CONFIG).map(([key, config]) => (
														<SelectItem
															key={key}
															value={key}
															className="cursor-pointer"
														>
															<div className="flex items-center gap-2">
																<div
																	className={cn(
																		"w-2 h-2 rounded-full",
																		config.color,
																	)}
																/>
																<span className="font-medium">
																	{config.label}
																</span>
															</div>
														</SelectItem>
													))}
												</SelectContent>
											</Select>

											{finalTicker && (
												<p className="text-[10px] text-t-text-tertiary italic mt-1">
													Ostateczna seria i nazwa:{" "}
													<span className="font-bold text-emerald-500">
														{finalName}
													</span>
												</p>
											)}
										</div>
									) : (
										<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
											<div className="space-y-2">
												<Label className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary flex items-center justify-between">
													<span>Ostateczny ticker (wymagany)</span>
													{!isCash && <span className="text-amber-500">*</span>}
												</Label>
												<Input
													value={finalTicker}
													onChange={(e) =>
														setFinalTicker(e.target.value.toUpperCase())
													}
													className={cn(
														inputStyles,
														"bg-t-bg-base border-t-border font-mono",
													)}
													placeholder="Np. AAPL.US"
													required={!isCash}
												/>
											</div>
											<div className="space-y-2">
												<Label className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
													Oficjalna nazwa
												</Label>
												<Input
													value={finalName}
													onChange={(e) => setFinalName(e.target.value)}
													className={cn(
														inputStyles,
														"bg-t-bg-base border-t-border font-bold text-amber-600 dark:text-amber-500 uppercase",
													)}
													placeholder="Np. Apple Inc."
												/>
											</div>
										</div>
									)}
								</div>
							</div>

							{/* FINAL AMOUNT & SMART GOAL DETECTION */}
							<div className="col-span-1 md:col-span-2 flex flex-col sm:flex-row sm:items-start gap-4">
								<div className="space-y-2 w-full sm:w-56 shrink-0">
									<Label className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
										Kwota ostateczna (PLN)
									</Label>
									<Input
										type="number"
										inputMode="decimal"
										step="any"
										min="0"
										required
										value={finalValue}
										onChange={(e) =>
											setFinalValue(e.target.value.replace(",", "."))
										}
										className={cn(
											inputStyles,
											"bg-t-bg-base border-t-border font-mono tabular-nums",
										)}
									/>
									{isBondAmountInvalid && (
										<p className="text-[10px] font-bold text-rose-500 mt-1">
											Kwota musi być dodatnią wielokrotnością ceny za sztukę (
											{bondUnitPrice} PLN).
										</p>
									)}
								</div>

								{isGoalMet ? (
									<div className="flex-1 sm:mt-5 px-3 py-2.5 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-start gap-2 animate-in fade-in">
										<CheckSquare className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
										<div className="flex flex-col">
											<span className="text-[10px] font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
												Miesięczny plan zrealizowany
											</span>
											<span className="text-xs text-t-text-secondary mt-0.5 font-medium">
												Wykryto wpłaty na kwotę{" "}
												<b className="text-t-text-primary tabular-nums">
													{formatCurrency(convertPLN(alreadyInvested))}{" "}
													{currencySymbol}
												</b>
												. Możesz zamknąć ten plan bez ponownego księgowania.
											</span>
										</div>
									</div>
								) : alreadyInvested > 0 ? (
									<div className="flex-1 sm:mt-5 px-3 py-2.5 bg-amber-500/10 border border-amber-500/20 rounded-xl flex flex-col gap-1.5 animate-in fade-in">
										<span className="text-[10px] font-bold uppercase tracking-widest text-amber-600 dark:text-amber-500">
											Częściowa realizacja
										</span>
										<span className="text-xs text-t-text-secondary font-medium">
											Zainwestowano już{" "}
											<b className="text-t-text-primary tabular-nums">
												{formatCurrency(convertPLN(alreadyInvested))}{" "}
												{currencySymbol}
											</b>
											. Brakuje{" "}
											<b className="text-t-text-primary tabular-nums">
												{formatCurrency(convertPLN(remainingToInvest))}{" "}
												{currencySymbol}
											</b>
											.
										</span>
										<button
											type="button"
											onClick={() => setFinalValue(remainingToInvest)}
											className="w-fit text-[10px] font-bold uppercase tracking-widest text-amber-700 dark:text-amber-400 underline cursor-pointer"
										>
											Ustaw brakującą kwotę ({remainingToInvest.toFixed(2)} PLN)
										</button>
									</div>
								) : null}
							</div>

							{/* PRICE, CURRENCY & VOLUME */}
							<div className="col-span-1 md:col-span-2 space-y-4 rounded-xl border border-t-border p-4 bg-t-bg-base/50">
								<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
									<div className="space-y-2">
										<Label className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
											{isCash ? "Kurs wymiany" : "Cena za 1 sztukę"}
										</Label>
										<div className="flex gap-2">
											<Input
												type="number"
												step="any"
												min="0"
												value={isCash ? "1" : purchasePrice || ""}
												required={!isCash}
												onChange={(e) =>
													setPurchasePrice(
														Number.isFinite(e.target.valueAsNumber)
															? e.target.valueAsNumber
															: 0,
													)
												}
												disabled={isCash}
												placeholder="Np. 150.50"
												className={cn(
													inputStyles,
													"bg-t-bg-base border-t-border font-mono flex-1 tabular-nums",
													isCash &&
														"bg-black/5 dark:bg-white/5 opacity-50 cursor-not-allowed",
												)}
											/>
											<Select
												value={originalCurrency}
												onValueChange={setOriginalCurrency}
												disabled={isCash || isBond}
											>
												<SelectTrigger
													className={cn(
														inputStyles,
														"w-[90px] bg-t-bg-base border-t-border font-bold",
													)}
												>
													<SelectValue placeholder="PLN" />
												</SelectTrigger>
												<SelectContent className="bg-t-bg-panel border border-t-border shadow-xl">
													<SelectItem value="PLN">PLN</SelectItem>
													<SelectItem value="USD">USD</SelectItem>
													<SelectItem value="EUR">EUR</SelectItem>
													<SelectItem value="GBP">GBP</SelectItem>
												</SelectContent>
											</Select>
										</div>
									</div>

									{!isCash && !isBond ? (
										<div className="space-y-2 animate-in fade-in duration-300">
											<Label className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
												Wolumen (ilość sztuk)
											</Label>
											<Input
												type="number"
												step="any"
												min="0"
												required
												value={volume}
												onChange={(e) =>
													setVolume(
														Number.isFinite(e.target.valueAsNumber)
															? e.target.valueAsNumber
															: "",
													)
												}
												placeholder="Np. 17"
												className={cn(
													inputStyles,
													"bg-t-bg-base border-t-border font-mono border-indigo-500/30 tabular-nums",
												)}
											/>
										</div>
									) : (
										<div className="hidden sm:block" />
									)}
								</div>

								{!isCash && !isBond && (
									<button
										type="button"
										onClick={handleMagicFill}
										disabled={isMagicLoading}
										className="flex items-center justify-center w-full gap-2 py-2.5 text-[10px] font-bold uppercase tracking-widest text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/20 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
									>
										{isMagicLoading ? (
											<Loader2 className="w-3.5 h-3.5 animate-spin" />
										) : (
											<Wand2 className="w-3.5 h-3.5" />
										)}
										Pobierz kurs i przelicz wolumen z rynku
									</button>
								)}
							</div>

							{/* AUTO BOOKING SECTION */}
							<div className="col-span-1 md:col-span-2 space-y-4 rounded-xl border border-t-border p-5 bg-black/5 dark:bg-white/5">
								<div className="flex items-center justify-between gap-4">
									<div className="space-y-1">
										<Label className="text-sm font-bold text-t-text-primary">
											Księgowanie automatyczne
										</Label>
										<p className="text-[10px] text-t-text-secondary uppercase tracking-widest font-bold">
											Odejmij kwotę od zasobów CASH
										</p>
									</div>
									<SimpleSwitch checked={isBooked} onChange={setIsBooked} />
								</div>

								{isBooked && (
									<div className="animate-in fade-in slide-in-from-top-2 duration-300">
										<Label className="text-[10px] font-black uppercase tracking-widest text-t-text-tertiary ml-1 mb-2 block">
											Wybierz portfel źródłowy
										</Label>
										<Select
											value={sourcePortfolioId}
											onValueChange={setSourcePortfolioId}
										>
											<SelectTrigger
												className={cn(
													inputStyles,
													"bg-t-bg-panel border-t-border h-[42px]",
												)}
											>
												<SelectValue placeholder="Wybierz źródło środków" />
											</SelectTrigger>
											<SelectContent className="bg-t-bg-panel border border-t-border shadow-xl">
												{allPortfoliosWithCash.map((p) => (
													<SelectItem key={p.id} value={p.id}>
														{p.name} (CASH)
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									</div>
								)}
							</div>

							{/* EXECUTION NOTE */}
							<div className="col-span-1 md:col-span-2 space-y-2">
								<Label className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
									Notatka z transakcji
								</Label>
								<Input
									placeholder="Np. prowizja 5 PLN, kurs bankowy..."
									value={executionNote}
									onChange={(e) => setExecutionNote(e.target.value)}
									className={cn(inputStyles, "bg-t-bg-base border-t-border")}
								/>
							</div>

							{/* CONVICTION SLIDER (BOOSTER CATEGORY) */}
							{plan.targetCategory === "BOOSTER" && (
								<div className="col-span-1 md:col-span-2 space-y-3">
									<div className="flex justify-between items-center">
										<Label className="text-sm font-bold text-t-text-primary">
											Poziom przekonania
										</Label>
										<span className="text-xs font-black text-blue-600 dark:text-blue-400 bg-blue-500/10 px-2 py-1 rounded-lg border border-blue-500/20 tabular-nums">
											{conviction}%
										</span>
									</div>
									<Slider
										min={1}
										max={100}
										step={1}
										value={[conviction]}
										onValueChange={(vals) => setConviction(vals[0])}
										className="py-3"
									/>
									<p className="text-[10px] text-t-text-tertiary">
										Jak bardzo wierzysz w sukces tej tezy? (Skala 1–100%)
									</p>
								</div>
							)}
						</div>

						<DialogFooter className="flex flex-col sm:flex-row gap-2 pt-2">
							<Button
								type="button"
								variant="outline"
								onClick={() => setIsCloseModalOpen(true)}
								disabled={isPending}
								className="w-full sm:w-auto h-12 text-[10px] font-bold uppercase tracking-widest text-t-text-secondary border-t-border hover:bg-t-hover rounded-xl"
							>
								Zamknij bez księgowania (XTB)
							</Button>
							<Button
								type="submit"
								disabled={
									isPending ||
									(isBooked && !sourcePortfolioId) ||
									isLocked ||
									isBondAmountInvalid
								}
								className={cn(
									"w-full sm:flex-1 h-12 font-black uppercase tracking-widest text-xs rounded-xl transition-all duration-300",
									isLocked
										? "bg-t-bg-base text-t-text-tertiary border border-t-border shadow-none cursor-not-allowed"
										: "bg-emerald-600 hover:bg-emerald-500 text-white shadow-[0_0_20px_rgba(16,185,129,0.3)] border border-emerald-500/50",
								)}
							>
								{isPending ? (
									<Loader2 className="h-5 w-5 animate-spin" />
								) : (
									"Zatwierdź z księgowaniem"
								)}
							</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog>

			{/* ======================= CLOSE WITHOUT EXECUTION DIALOG ======================= */}
			<AlertDialog open={isCloseModalOpen} onOpenChange={setIsCloseModalOpen}>
				<AlertDialogContent className="bg-t-bg-panel border-t-border shadow-2xl rounded-2xl p-6 sm:p-8 max-w-md">
					<AlertDialogHeader className="space-y-3 text-left">
						<div className="p-3 bg-blue-500/10 rounded-2xl w-fit border border-blue-500/20">
							<CheckSquare className="h-6 w-6 text-blue-500" />
						</div>
						<AlertDialogTitle className="text-xl font-black tracking-tight text-t-text-primary">
							Zamknij bez księgowania
						</AlertDialogTitle>
						<AlertDialogDescription className="text-sm font-medium text-t-text-tertiary">
							Czy na pewno chcesz zamknąć ten plan? Aktywa i gotówka w portfelu
							pozostaną bez zmian. Opcja idealna, gdy transakcja została już
							zaimportowana z zewnętrznego pliku (np. XTB).
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter className="pt-4 border-t border-t-border-subtle mt-4">
						<Button
							type="button"
							variant="ghost"
							disabled={isPending}
							onClick={() => setIsCloseModalOpen(false)}
							className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary hover:bg-black/5 dark:hover:bg-white/5 rounded-xl h-11"
						>
							Anuluj
						</Button>
						<Button
							type="button"
							onClick={handleCloseWithoutExecution}
							disabled={isPending}
							className="bg-blue-600 hover:bg-blue-500 text-white font-bold tracking-widest uppercase text-[10px] rounded-xl shadow-md px-6 h-11"
						>
							{isPending ? (
								<Loader2 className="w-4 h-4 animate-spin" />
							) : (
								"Oznacz jako zrobione"
							)}
						</Button>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>

			{/* ======================= DELETE CONFIRMATION DIALOG ======================= */}
			<AlertDialog open={isDeleteModalOpen} onOpenChange={setIsDeleteModalOpen}>
				<AlertDialogContent className="bg-t-bg-panel border-t-border shadow-2xl rounded-2xl p-6 sm:p-8 max-w-md">
					<AlertDialogHeader className="space-y-3 text-left">
						<div className="p-3 bg-rose-500/10 rounded-2xl w-fit border border-rose-500/20">
							<Trash2 className="h-6 w-6 text-rose-500" />
						</div>
						<AlertDialogTitle className="text-xl font-black tracking-tight text-t-text-primary">
							Usuń plan inwestycyjny
						</AlertDialogTitle>
						<AlertDialogDescription className="text-sm font-medium text-t-text-tertiary">
							Czy na pewno chcesz usunąć plan{" "}
							<strong className="text-t-text-primary">{displayTitle}</strong>?
							Tej operacji nie można cofnąć.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter className="pt-4 border-t border-t-border-subtle mt-4">
						<Button
							type="button"
							variant="ghost"
							disabled={isPending}
							onClick={() => setIsDeleteModalOpen(false)}
							className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary hover:bg-black/5 dark:hover:bg-white/5 rounded-xl h-11"
						>
							Anuluj
						</Button>
						<Button
							type="button"
							onClick={handleConfirmDelete}
							disabled={isPending}
							className="bg-rose-600 hover:bg-rose-500 text-white font-bold tracking-widest uppercase text-[10px] rounded-xl shadow-md px-6 h-11"
						>
							{isPending ? (
								<Loader2 className="w-4 h-4 animate-spin" />
							) : (
								"Usuń plan"
							)}
						</Button>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
