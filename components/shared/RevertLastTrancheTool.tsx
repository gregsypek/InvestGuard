"use client";

import { CATEGORY_LABELS, COLORS } from "@/lib/constants";
import { Loader2, Undo2 } from "lucide-react";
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
// import {
// 	getAssetTransactions,
// 	revertSpecificTransaction,
// } from "@/app/actions/cleanup.actions";
import { useEffect, useMemo, useState } from "react";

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
		createdAt?: Date;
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

const getTransactionBadgeClass = (type: string): string => {
	const upper = type.toUpperCase();
	if (
		upper === "BUY" ||
		upper === "DEPOSIT" ||
		upper === "INTEREST" ||
		upper === "DIVIDEND"
	) {
		return "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20";
	}
	if (upper === "SELL" || upper === "WITHDRAWAL") {
		return "bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20";
	}
	return "bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20";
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

	useEffect(() => {
		if (!selectedAssetId) {
			setTransactions([]);
			setSelectedTransactionId("");
			return;
		}

		// Ignore stale responses if the user switches assets before the previous request settles
		let cancelled = false;

		async function fetchTransactions() {
			setLoadingTx(true);
			setSelectedTransactionId("");
			const res = await getAssetTransactions(selectedAssetId);
			if (cancelled) return;

			if (res.success && res.transactions) {
				setTransactions(res.transactions);
			} else {
				toast.error(res.error || "Błąd wczytywania transakcji");
				setTransactions([]);
			}
			setLoadingTx(false);
		}

		fetchTransactions();

		return () => {
			cancelled = true;
		};
	}, [selectedAssetId]);

	const selectedAsset = useMemo(
		() => assets.find((a) => a.id === selectedAssetId),
		[assets, selectedAssetId],
	);

	const selectedTransaction = useMemo(
		() => transactions.find((t) => t.id === selectedTransactionId),
		[transactions, selectedTransactionId],
	);

	const handleRevert = async () => {
		if (!selectedTransactionId) return;

		setIsReverting(true);
		try {
			const res = await revertSpecificTransaction(selectedTransactionId);
			if (res.success) {
				toast.success(res.message || "Transakcja została cofnięta.");
				setSelectedTransactionId("");
				setIsModalOpen(false);

				const updated = await getAssetTransactions(selectedAssetId);
				if (updated.success && updated.transactions) {
					setTransactions(updated.transactions);
					if (updated.transactions.length === 0) {
						setSelectedAssetId("");
					}
				}
				router.refresh();
			} else {
				toast.error(res.error || "Nie udało się cofnąć transakcji.");
			}
		} catch {
			toast.error("Wystąpił błąd krytyczny podczas wycofywania transakcji.");
		} finally {
			setIsReverting(false);
		}
	};

	return (
		<div className="bg-amber-500/5 border border-amber-500/20 rounded-2xl p-4 sm:p-6 space-y-4 shadow-sm relative overflow-hidden">
			<div className="flex items-center gap-3">
				<div className="p-2 bg-amber-500/15 rounded-lg shrink-0">
					<Undo2 className="w-5 h-5 text-amber-500" />
				</div>
				<div>
					<h3 className="text-sm font-black text-amber-600 dark:text-amber-400 uppercase tracking-widest">
						Menedżer korekty transakcji
					</h3>
					<p className="text-[10px] font-bold text-t-text-tertiary mt-1 uppercase tracking-widest leading-relaxed">
						Wybierz aktywo, a następnie wskaż konkretną transakcję do wymazania
						z historii.
					</p>
				</div>
			</div>

			<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-3 sm:gap-4 pt-2">
				{/* Step 1: Asset selector */}
				<div className="lg:col-span-5 min-w-0">
					<label className="block text-[9px] font-black uppercase tracking-widest text-t-text-secondary mb-1.5">
						1. Wybierz aktywo
					</label>
					<Select
						value={selectedAssetId}
						onValueChange={setSelectedAssetId}
						disabled={isReverting || assets.length === 0}
					>
						<SelectTrigger className="w-full h-11 bg-black/5 dark:bg-white/5 border-t-border-subtle focus:border-amber-500 text-t-text-primary rounded-xl">
							<SelectValue
								placeholder={
									assets.length === 0
										? "Brak aktywów w portfelu"
										: "Szukaj waloru..."
								}
							/>
						</SelectTrigger>
						<SelectContent className="bg-t-bg-panel border border-t-border shadow-xl">
							{assets.map((a) => {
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
												{a.ticker && !a.ticker.startsWith("MANUAL_") && (
													<span className="text-theme-primary font-mono text-[10px] uppercase tracking-wider mt-0.5">
														{a.ticker}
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
				<div className="lg:col-span-5 min-w-0">
					<label className="flex items-center gap-2 text-[9px] font-black uppercase tracking-widest text-t-text-secondary mb-1.5">
						<span>2. Wybierz transakcję</span>
						{loadingTx && (
							<Loader2 className="w-3 h-3 animate-spin text-theme-primary" />
						)}
					</label>
					<Select
						value={selectedTransactionId}
						onValueChange={setSelectedTransactionId}
						disabled={
							!selectedAssetId ||
							loadingTx ||
							isReverting ||
							transactions.length === 0
						}
					>
						<SelectTrigger className="w-full h-11 bg-black/5 dark:bg-white/5 border-t-border-subtle focus:border-amber-500 text-t-text-primary rounded-xl disabled:opacity-45">
							<SelectValue
								placeholder={
									!selectedAssetId
										? "Najpierw wybierz aktywo..."
										: loadingTx
											? "Pobieranie historii..."
											: transactions.length === 0
												? "Brak transakcji w historii"
												: "Wybierz transakcję z listy..."
								}
							/>
						</SelectTrigger>
						<SelectContent className="bg-t-bg-panel border border-t-border shadow-xl">
							{transactions.map((t) => {
								const dateStr = new Date(t.executedAt).toLocaleDateString(
									"pl-PL",
									{
										day: "2-digit",
										month: "2-digit",
										year: "numeric",
									},
								);
								return (
									<SelectItem
										key={t.id}
										value={t.id}
										className="py-2.5 cursor-pointer"
									>
										<div className="flex flex-wrap items-center justify-between w-full gap-3">
											<div className="flex items-center gap-2">
												<span
													className={cn(
														"px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider",
														getTransactionBadgeClass(t.type),
													)}
												>
													{t.type}
												</span>
												<span className="font-mono text-xs text-t-text-secondary font-bold">
													{dateStr}
												</span>
											</div>
											<div className="flex items-center gap-3">
												{t.quantity !== 0 && (
													<span className="text-[10px] text-t-text-tertiary font-medium tabular-nums">
														{t.quantity} szt.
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
				<div className="lg:col-span-2 flex items-end">
					<Button
						type="button"
						onClick={() => setIsModalOpen(true)}
						disabled={!selectedTransactionId || isReverting}
						className="w-full h-11 rounded-xl font-black uppercase text-[10px] tracking-widest bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-45 shadow-md transition-all cursor-pointer"
					>
						{isReverting ? (
							<Loader2 className="w-4 h-4 animate-spin mr-1.5" />
						) : (
							<Undo2 className="w-4 h-4 mr-1.5" />
						)}
						Wymaż
					</Button>
				</div>
			</div>

			<PremiumDeleteModal
				isOpen={isModalOpen}
				onClose={() => {
					if (!isReverting) setIsModalOpen(false);
				}}
				onConfirm={handleRevert}
				title="Potwierdź usunięcie transakcji"
				description={
					selectedAsset && selectedTransaction
						? `Czy na pewno chcesz usunąć transakcję (${selectedTransaction.type}) z dnia ${new Date(selectedTransaction.executedAt).toLocaleDateString("pl-PL")} na kwotę ${formatCurrency(selectedTransaction.executedValue)} PLN dla aktywa "${selectedAsset.name}"? Odpowiadający jej kapitał zostanie wycofany ze wszystkich historycznych zrzutów.`
						: "Czy na pewno chcesz usunąć wybraną transakcję?"
				}
			/>
		</div>
	);
}
