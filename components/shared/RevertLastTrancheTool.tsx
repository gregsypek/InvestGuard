"use client";

import { CATEGORY_LABELS, COLORS } from "@/lib/constants";
import { Calendar, Loader2, Undo2 } from "lucide-react";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	getAssetTransactions,
	revertSpecificTransaction,
} from "@/lib/actions/cleanup.actions";
import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import PremiumDeleteModal from "./PremiumDeleteModal";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/utils/format-currency";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

interface RevertToolProps {
	assets: {
		id: string;
		name: string;
		category: string;
		ticker: string | null;
		createdAt?: Date | string;
	}[];
}

interface TransactionItem {
	id: string;
	type: string;
	executedAt: Date | string;
	executedValue: number;
	quantity: number;
	rationale?: string | null;
}

const getCategoryLabel = (category: string): string =>
	CATEGORY_LABELS[category as keyof typeof CATEGORY_LABELS] || category;

const getDisplayTicker = (ticker: string | null): string | null =>
	ticker && !ticker.startsWith("MANUAL_") ? ticker : null;

const formatDatePl = (value: Date | string): string => {
	const d = new Date(value);
	if (Number.isNaN(d.getTime())) return "---";
	return d.toLocaleDateString("pl-PL", {
		day: "2-digit",
		month: "2-digit",
		year: "numeric",
	});
};

const formatQuantity = (qty: number): string =>
	Number.isFinite(qty)
		? qty.toLocaleString("pl-PL", { maximumFractionDigits: 4 })
		: String(qty);

const isCashLikeType = (type: string): boolean => {
	const upper = type.toUpperCase();
	return (
		upper === "DEPOSIT" ||
		upper === "WITHDRAWAL" ||
		upper === "INTEREST" ||
		upper === "DIVIDEND" ||
		upper === "TAX" ||
		upper === "FEE"
	);
};

const getTransactionMeta = (
	type: string,
	value: number,
): { label: string; badgeClass: string } => {
	const upper = type.toUpperCase();
	if (upper === "BUY") {
		return {
			label: "Kupno",
			badgeClass:
				"bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20",
		};
	}
	if (upper === "SELL") {
		return {
			label: "Sprzedaż",
			badgeClass:
				"bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20",
		};
	}
	if (upper === "DEPOSIT") {
		return {
			label: "Wpłata",
			badgeClass:
				"bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20",
		};
	}
	if (upper === "WITHDRAWAL") {
		return {
			label: "Wypłata",
			badgeClass:
				"bg-orange-500/10 text-orange-600 dark:text-orange-400 border border-orange-500/20",
		};
	}
	if (upper === "INTEREST") {
		return value < 0
			? {
					label: "Podatek",
					badgeClass:
						"bg-orange-500/10 text-orange-600 dark:text-orange-400 border border-orange-500/20",
				}
			: {
					label: "Dywidenda / Odsetki",
					badgeClass:
						"bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20",
				};
	}
	if (upper === "DIVIDEND") {
		return {
			label: "Dywidenda",
			badgeClass:
				"bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20",
		};
	}
	return {
		label: type,
		badgeClass:
			"bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20",
	};
};

export function RevertLastTrancheTool({ assets }: RevertToolProps) {
	const router = useRouter();
	const [selectedAssetId, setSelectedAssetId] = useState<string>("");
	const [selectedTransactionId, setSelectedTransactionId] =
		useState<string>("");
	const [transactions, setTransactions] = useState<TransactionItem[]>([]);
	const [loadingTx, setLoadingTx] = useState(false);
	const [isReverting, setIsReverting] = useState(false);
	const [isModalOpen, setIsModalOpen] = useState(false);

	const sortedAssets = useMemo(
		() => [...assets].sort((a, b) => a.name.localeCompare(b.name, "pl")),
		[assets],
	);

	// Derive active selection from current assets so deletions in sibling tools clear stale state
	const selectedAsset = useMemo(
		() => assets.find((a) => a.id === selectedAssetId),
		[assets, selectedAssetId],
	);
	const effectiveAssetId = selectedAsset ? selectedAsset.id : "";

	const activeAssetIdRef = useRef(effectiveAssetId);
	useEffect(() => {
		activeAssetIdRef.current = effectiveAssetId;
	}, [effectiveAssetId]);

	useEffect(() => {
		if (!effectiveAssetId) {
			setTransactions([]);
			setSelectedTransactionId("");
			setLoadingTx(false);
			return;
		}

		// Ignore stale responses if the user switches assets before the previous request settles
		let cancelled = false;

		async function fetchTransactions() {
			setLoadingTx(true);
			setTransactions([]);
			setSelectedTransactionId("");
			try {
				const res = await getAssetTransactions(effectiveAssetId);
				if (cancelled) return;

				if (res.success && res.transactions) {
					setTransactions(res.transactions);
				} else {
					toast.error(res.error || "Błąd wczytywania transakcji.");
					setTransactions([]);
				}
			} catch {
				if (cancelled) return;
				toast.error("Błąd połączenia podczas pobierania transakcji.");
				setTransactions([]);
			} finally {
				if (!cancelled) setLoadingTx(false);
			}
		}

		fetchTransactions();

		return () => {
			cancelled = true;
		};
	}, [effectiveAssetId]);

	const selectedTransaction = useMemo(
		() => transactions.find((t) => t.id === selectedTransactionId),
		[transactions, selectedTransactionId],
	);

	const handleRevert = async () => {
		if (!selectedTransactionId || isReverting) return;

		const deletedId = selectedTransactionId;
		const targetAssetId = effectiveAssetId;
		setIsReverting(true);

		try {
			const res = await revertSpecificTransaction(deletedId);
			if (!res.success) {
				toast.error(res.error || "Nie udało się cofnąć transakcji.");
				return;
			}

			toast.success(res.message || "Transakcja została cofnięta.");
			setSelectedTransactionId("");
			setIsModalOpen(false);

			// Update local list immediately so a follow-up refetch error cannot masquerade as a delete failure
			setTransactions((prev) => {
				const remaining = prev.filter((t) => t.id !== deletedId);
				if (remaining.length === 0) {
					setSelectedAssetId("");
				}
				return remaining;
			});

			router.refresh();

			if (targetAssetId) {
				try {
					const updated = await getAssetTransactions(targetAssetId);
					if (
						activeAssetIdRef.current === targetAssetId &&
						updated.success &&
						updated.transactions
					) {
						setTransactions(updated.transactions);
						if (updated.transactions.length === 0) {
							setSelectedAssetId("");
						}
					}
				} catch {
					// Deletion already succeeded and router.refresh() updates server data
				}
			}
		} catch {
			toast.error("Wystąpił błąd krytyczny podczas wycofywania transakcji.");
		} finally {
			setIsReverting(false);
		}
	};

	const selectedTicker = selectedAsset
		? getDisplayTicker(selectedAsset.ticker)
		: null;
	const selectedTxMeta = selectedTransaction
		? getTransactionMeta(
				selectedTransaction.type,
				selectedTransaction.executedValue,
			)
		: null;

	return (
		<div className="bg-amber-500/5 border border-amber-500/20 rounded-2xl p-4 sm:p-6 space-y-5 shadow-sm">
			{/* Compact card header */}
			<div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-amber-500/15">
				<div className="flex items-center gap-3 min-w-0">
					<div className="p-2 bg-amber-500/15 border border-amber-500/20 rounded-xl shrink-0">
						<Undo2 className="w-4 h-4 text-amber-500" />
					</div>
					<div className="min-w-0">
						<h3 className="text-xs sm:text-sm font-black text-amber-600 dark:text-amber-400 uppercase tracking-widest leading-tight">
							Menedżer korekty transakcji
						</h3>
						<p className="text-[11px] font-medium text-t-text-tertiary mt-0.5 leading-snug">
							Wybierz aktywo i wskaż pojedynczą operację do usunięcia z
							historii.
						</p>
					</div>
				</div>

				{effectiveAssetId && !loadingTx && (
					<span className="inline-flex items-center px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-[10px] font-bold uppercase tracking-widest text-amber-600 dark:text-amber-400 tabular-nums shrink-0">
						{transactions.length} operacji
					</span>
				)}
			</div>

			{/* Two-step selectors + action */}
			<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-3 sm:gap-4 items-end">
				{/* Step 1: Asset selector */}
				<div className="lg:col-span-5 min-w-0 flex flex-col gap-1.5">
					<label
						htmlFor="revert-asset-select"
						className="text-[9px] font-black uppercase tracking-widest text-t-text-secondary leading-none"
					>
						1. Wybierz aktywo
					</label>
					<Select
						value={effectiveAssetId}
						onValueChange={setSelectedAssetId}
						disabled={isReverting || assets.length === 0}
					>
						<SelectTrigger
							id="revert-asset-select"
							className="w-full h-11 bg-black/5 dark:bg-white/5 border-t-border-subtle hover:border-t-border focus:border-amber-500 text-t-text-primary rounded-xl"
						>
							<SelectValue
								placeholder={
									assets.length === 0
										? "Brak aktywów w portfelu"
										: "Wybierz walor..."
								}
							>
								{selectedAsset ? (
									<span className="flex items-center gap-2 min-w-0 truncate">
										<span
											className="w-2 h-2 rounded-full shrink-0"
											style={{
												backgroundColor:
													COLORS[
														selectedAsset.category as keyof typeof COLORS
													] || COLORS.UNKNOWN,
											}}
										/>
										<span className="font-bold truncate">
											{selectedAsset.name}
										</span>
										{selectedTicker && (
											<span className="text-theme-primary font-mono text-[11px] uppercase shrink-0">
												{selectedTicker}
											</span>
										)}
									</span>
								) : null}
							</SelectValue>
						</SelectTrigger>
						<SelectContent className="bg-t-bg-panel border border-t-border shadow-xl max-h-72">
							{sortedAssets.map((a) => {
								const ticker = getDisplayTicker(a.ticker);
								const categoryColor =
									COLORS[a.category as keyof typeof COLORS] || COLORS.UNKNOWN;

								return (
									<SelectItem
										key={a.id}
										value={a.id}
										className="py-2.5 cursor-pointer"
									>
										<div className="flex items-center justify-between w-full gap-3">
											<div className="flex flex-col text-left min-w-0">
												<span className="font-bold text-t-text-primary text-sm leading-tight truncate">
													{a.name}
												</span>
												{ticker && (
													<span className="text-theme-primary font-mono text-[10px] uppercase tracking-wider mt-0.5">
														{ticker}
													</span>
												)}
											</div>
											<span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-black/5 dark:bg-white/5 border border-t-border-subtle text-t-text-tertiary text-[9px] uppercase tracking-wider font-bold shrink-0">
												<span
													className="w-1.5 h-1.5 rounded-full shrink-0"
													style={{ backgroundColor: categoryColor }}
												/>
												{getCategoryLabel(a.category)}
											</span>
										</div>
									</SelectItem>
								);
							})}
						</SelectContent>
					</Select>
				</div>

				{/* Step 2: Transaction selector */}
				<div className="lg:col-span-5 min-w-0 flex flex-col gap-1.5">
					<label
						htmlFor="revert-tx-select"
						className="flex items-center gap-2 text-[9px] font-black uppercase tracking-widest text-t-text-secondary leading-none"
					>
						<span>2. Wybierz transakcję</span>
						{loadingTx && (
							<Loader2 className="w-3 h-3 animate-spin text-amber-500" />
						)}
					</label>
					<Select
						value={selectedTransactionId}
						onValueChange={setSelectedTransactionId}
						disabled={
							!effectiveAssetId ||
							loadingTx ||
							isReverting ||
							transactions.length === 0
						}
					>
						<SelectTrigger
							id="revert-tx-select"
							className="w-full h-11 bg-black/5 dark:bg-white/5 border-t-border-subtle hover:border-t-border focus:border-amber-500 text-t-text-primary rounded-xl disabled:opacity-45"
						>
							<SelectValue
								placeholder={
									!effectiveAssetId
										? "Najpierw wybierz aktywo..."
										: loadingTx
											? "Pobieranie historii..."
											: transactions.length === 0
												? "Brak transakcji w historii"
												: "Wybierz transakcję z listy..."
								}
							>
								{selectedTransaction && selectedTxMeta ? (
									<span className="flex items-center gap-2 min-w-0 truncate">
										<span
											className={cn(
												"px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider shrink-0",
												selectedTxMeta.badgeClass,
											)}
										>
											{selectedTxMeta.label}
										</span>
										<span className="font-mono text-xs text-t-text-secondary tabular-nums shrink-0">
											{formatDatePl(selectedTransaction.executedAt)}
										</span>
										<span className="font-mono text-xs font-bold text-t-text-primary tabular-nums truncate">
											{formatCurrency(selectedTransaction.executedValue)} PLN
										</span>
									</span>
								) : null}
							</SelectValue>
						</SelectTrigger>
						<SelectContent className="bg-t-bg-panel border border-t-border shadow-xl max-h-72">
							{transactions.map((t) => {
								const meta = getTransactionMeta(t.type, t.executedValue);
								const showQty = t.quantity !== 0 && !isCashLikeType(t.type);

								return (
									<SelectItem
										key={t.id}
										value={t.id}
										className="py-2.5 cursor-pointer"
									>
										<div className="flex items-center justify-between w-full gap-3">
											<div className="flex items-center gap-2 min-w-0">
												<span
													className={cn(
														"px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider shrink-0",
														meta.badgeClass,
													)}
												>
													{meta.label}
												</span>
												<span className="font-mono text-xs text-t-text-secondary font-bold tabular-nums shrink-0">
													{formatDatePl(t.executedAt)}
												</span>
											</div>
											<div className="flex items-center gap-2.5 shrink-0">
												{showQty && (
													<span className="text-[10px] text-t-text-tertiary font-medium tabular-nums">
														{formatQuantity(t.quantity)} szt.
													</span>
												)}
												<span className="font-mono font-bold text-xs text-t-text-primary tabular-nums">
													{formatCurrency(t.executedValue)} PLN
												</span>
											</div>
										</div>
									</SelectItem>
								);
							})}
						</SelectContent>
					</Select>
				</div>

				{/* Action button */}
				<div className="lg:col-span-2 md:col-span-2">
					<Button
						type="button"
						onClick={() => setIsModalOpen(true)}
						disabled={!selectedTransaction || isReverting}
						className="w-full h-11 rounded-xl font-black uppercase text-[10px] tracking-widest bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-45 shadow-md transition-all cursor-pointer"
					>
						{isReverting ? (
							<Loader2 className="w-4 h-4 animate-spin mr-1.5" />
						) : (
							<Undo2 className="w-4 h-4 mr-1.5" />
						)}
						Cofnij
					</Button>
				</div>
			</div>

			{/* Selected transaction preview strip */}
			{selectedAsset && selectedTransaction && selectedTxMeta && (
				<div className="flex flex-col gap-1.5 px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs animate-in fade-in duration-200">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex flex-wrap items-center gap-2 min-w-0">
							<span className="text-[10px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-400">
								Wybrana operacja:
							</span>
							<span
								className={cn(
									"px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider",
									selectedTxMeta.badgeClass,
								)}
							>
								{selectedTxMeta.label}
							</span>
							<span className="font-mono font-bold text-t-text-primary tabular-nums">
								{formatCurrency(selectedTransaction.executedValue)} PLN
							</span>
							{selectedTransaction.quantity !== 0 &&
								!isCashLikeType(selectedTransaction.type) && (
									<span className="text-t-text-tertiary tabular-nums">
										({formatQuantity(selectedTransaction.quantity)} szt.)
									</span>
								)}
						</div>
						<span className="inline-flex items-center gap-1.5 text-[10px] font-mono text-t-text-tertiary tabular-nums shrink-0">
							<Calendar className="w-3.5 h-3.5" />
							{formatDatePl(selectedTransaction.executedAt)}
						</span>
					</div>
					{selectedTransaction.rationale && (
						<p className="text-[11px] text-t-text-secondary italic truncate">
							Notatka: {selectedTransaction.rationale}
						</p>
					)}
				</div>
			)}

			<PremiumDeleteModal
				isOpen={isModalOpen}
				onClose={() => {
					if (!isReverting) setIsModalOpen(false);
				}}
				onConfirm={handleRevert}
				title="Potwierdź cofnięcie transakcji"
				description={
					selectedAsset && selectedTransaction && selectedTxMeta
						? `Czy na pewno chcesz usunąć operację "${selectedTxMeta.label}" z dnia ${formatDatePl(selectedTransaction.executedAt)} na kwotę ${formatCurrency(selectedTransaction.executedValue)} PLN dla aktywa "${selectedAsset.name}"? Odpowiadający jej kapitał zostanie wycofany ze wszystkich historycznych zrzutów.`
						: "Czy na pewno chcesz usunąć wybraną transakcję?"
				}
			/>
		</div>
	);
}
