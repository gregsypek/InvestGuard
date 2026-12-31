"use client";

import { AlertTriangle, Calendar, Loader2, Trash2 } from "lucide-react";
import { CATEGORY_LABELS, COLORS } from "@/lib/constants";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import PremiumDeleteModal from "./PremiumDeleteModal";
import { hardDeleteAssetWithHistory } from "@/lib/actions/cleanup.actions";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

interface HardEraseToolProps {
	assets: {
		id: string;
		name: string;
		category: string;
		ticker: string | null;
		createdAt: Date | string;
	}[];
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

export function HardEraseTool({ assets }: HardEraseToolProps) {
	const router = useRouter();
	const [selectedAssetId, setSelectedAssetId] = useState<string>("");
	const [loading, setLoading] = useState(false);
	const [isModalOpen, setIsModalOpen] = useState(false);

	const sortedAssets = useMemo(
		() => [...assets].sort((a, b) => a.name.localeCompare(b.name, "pl")),
		[assets],
	);

	// Derive active selection from current assets so removed positions never stay selected
	const selectedAsset = useMemo(
		() => assets.find((a) => a.id === selectedAssetId),
		[assets, selectedAssetId],
	);
	const effectiveAssetId = selectedAsset ? selectedAsset.id : "";

	const handleErase = async () => {
		if (!selectedAsset || loading) return;

		setLoading(true);
		try {
			const res = await hardDeleteAssetWithHistory(selectedAsset.id);
			if (res.success) {
				toast.success("Aktywo zostało całkowicie wymazane z systemu.");
				setSelectedAssetId("");
				setIsModalOpen(false);
				router.refresh();
			} else {
				toast.error(res.error || "Nie udało się wymazać aktywa.");
			}
		} catch {
			toast.error("Wystąpił błąd krytyczny.");
		} finally {
			setLoading(false);
		}
	};

	const selectedTicker = selectedAsset
		? getDisplayTicker(selectedAsset.ticker)
		: null;

	return (
		<div className="bg-rose-500/5 border border-rose-500/20 rounded-2xl p-4 sm:p-6 space-y-5 shadow-sm">
			{/* Compact card header */}
			<div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-rose-500/15">
				<div className="flex items-center gap-3 min-w-0">
					<div className="p-2 bg-rose-500/15 border border-rose-500/20 rounded-xl shrink-0">
						<AlertTriangle className="w-4 h-4 text-rose-500" />
					</div>
					<div className="min-w-0">
						<h3 className="text-xs sm:text-sm font-black text-rose-600 dark:text-rose-400 uppercase tracking-widest leading-tight">
							Strefa ryzyka (Danger Zone)
						</h3>
						<p className="text-[11px] font-medium text-t-text-tertiary mt-0.5 leading-snug">
							Usuwa pozycję oraz wszystkie powiązane transakcje i przelicza TWR.
						</p>
					</div>
				</div>

				<span className="inline-flex items-center px-2.5 py-1 rounded-full bg-rose-500/10 border border-rose-500/20 text-[10px] font-bold uppercase tracking-widest text-rose-600 dark:text-rose-400 tabular-nums shrink-0">
					{assets.length} pozycji
				</span>
			</div>

			{/* Selector + action */}
			<div className="flex flex-col lg:flex-row lg:items-end gap-3 sm:gap-4">
				<div className="flex-1 min-w-0 flex flex-col gap-1.5">
					<label
						htmlFor="hard-erase-asset"
						className="text-[9px] font-black uppercase tracking-widest text-t-text-secondary leading-none"
					>
						Aktywo do trwałego usunięcia
					</label>
					<Select
						value={effectiveAssetId}
						onValueChange={setSelectedAssetId}
						disabled={loading || assets.length === 0}
					>
						<SelectTrigger
							id="hard-erase-asset"
							className="w-full h-11 bg-black/5 dark:bg-white/5 border-t-border-subtle hover:border-t-border focus:border-rose-500 text-t-text-primary rounded-xl"
						>
							<SelectValue
								placeholder={
									assets.length === 0
										? "Brak aktywów w portfelu"
										: "Wybierz aktywo do wymazania..."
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
												<div className="flex items-center gap-2 mt-0.5 text-[10px]">
													{ticker && (
														<span className="text-theme-primary font-mono uppercase tracking-wider">
															{ticker}
														</span>
													)}
													<span className="text-t-text-tertiary tabular-nums">
														Dodano: {formatDatePl(a.createdAt)}
													</span>
												</div>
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

				<Button
					type="button"
					onClick={() => setIsModalOpen(true)}
					disabled={loading || !selectedAsset}
					className="w-full lg:w-auto lg:min-w-[200px] h-11 px-6 rounded-xl font-black uppercase text-[10px] tracking-widest bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-45 shrink-0 cursor-pointer shadow-md transition-all"
				>
					{loading ? (
						<Loader2 className="w-4 h-4 animate-spin mr-2" />
					) : (
						<Trash2 className="w-4 h-4 mr-2" />
					)}
					Wymaż bezpowrotnie
				</Button>
			</div>

			{/* Selected asset preview strip */}
			{selectedAsset && (
				<div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs animate-in fade-in duration-200">
					<div className="flex flex-wrap items-center gap-2 min-w-0">
						<span className="text-[10px] font-black uppercase tracking-widest text-rose-600 dark:text-rose-400">
							Do usunięcia:
						</span>
						<span className="font-bold text-t-text-primary truncate">
							{selectedAsset.name}
						</span>
						{selectedTicker && (
							<span className="font-mono text-[11px] text-t-text-secondary uppercase">
								({selectedTicker})
							</span>
						)}
						<span className="text-[10px] font-bold uppercase tracking-wider text-t-text-tertiary">
							· {getCategoryLabel(selectedAsset.category)}
						</span>
					</div>
					<span className="inline-flex items-center gap-1.5 text-[10px] font-mono text-t-text-tertiary tabular-nums shrink-0">
						<Calendar className="w-3.5 h-3.5" />
						{formatDatePl(selectedAsset.createdAt)}
					</span>
				</div>
			)}

			<PremiumDeleteModal
				isOpen={isModalOpen}
				onClose={() => {
					if (!loading) setIsModalOpen(false);
				}}
				onConfirm={handleErase}
				title="Potwierdź całkowite wymazanie aktywa"
				description={
					selectedAsset
						? `Ta operacja nieodwracalnie usunie "${selectedAsset.name}"${selectedTicker ? ` (${selectedTicker})` : ""} wraz z całą jego historią transakcji. Wykresy i snapshoty portfela zostaną przeliczone na nowo.`
						: "Czy na pewno chcesz nieodwracalnie usunąć wybrane aktywo?"
				}
			/>
		</div>
	);
}
