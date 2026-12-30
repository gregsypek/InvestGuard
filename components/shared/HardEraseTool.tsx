"use client";

import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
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
// import { hardDeleteAssetWithHistory } from "@/app/actions/cleanup.actions";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

interface HardEraseToolProps {
	assets: {
		id: string;
		name: string;
		category: string;
		ticker: string | null;
		createdAt: Date;
	}[];
}

const getCategoryLabel = (category: string): string =>
	CATEGORY_LABELS[category as keyof typeof CATEGORY_LABELS] || category;

export function HardEraseTool({ assets }: HardEraseToolProps) {
	const router = useRouter();
	const [selectedAssetId, setSelectedAssetId] = useState<string>("");
	const [loading, setLoading] = useState(false);
	const [isModalOpen, setIsModalOpen] = useState(false);

	const selectedAsset = useMemo(
		() => assets.find((a) => a.id === selectedAssetId),
		[assets, selectedAssetId],
	);

	const handleErase = async () => {
		if (!selectedAssetId) return;

		setLoading(true);
		try {
			const res = await hardDeleteAssetWithHistory(selectedAssetId);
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

	return (
		<div className="bg-rose-500/5 border border-rose-500/20 rounded-2xl p-4 sm:p-6 space-y-4 shadow-sm relative overflow-hidden">
			<div className="flex items-center gap-3">
				<div className="p-2 bg-rose-500/15 rounded-lg shrink-0">
					<AlertTriangle className="w-5 h-5 text-rose-500" />
				</div>
				<div>
					<h3 className="text-sm font-black text-rose-600 dark:text-rose-400 uppercase tracking-widest">
						Całkowite wymazanie (Danger Zone)
					</h3>
					<p className="text-[10px] font-bold text-t-text-tertiary mt-1 uppercase tracking-widest leading-relaxed">
						Usuwa aktywo i jego historię. Wykresy zostaną przeliczone na nowo.
					</p>
				</div>
			</div>

			<div className="flex flex-col xl:flex-row gap-3 sm:gap-4 pt-2">
				<div className="flex-1 min-w-0">
					<Select
						value={selectedAssetId}
						onValueChange={setSelectedAssetId}
						disabled={loading || assets.length === 0}
					>
						<SelectTrigger className="w-full h-11 bg-black/5 dark:bg-white/5 border-t-border-subtle focus:border-rose-500 text-t-text-primary rounded-xl">
							<SelectValue
								placeholder={
									assets.length === 0
										? "Brak aktywów w portfelu"
										: "Wybierz aktywo do wymazania..."
								}
							/>
						</SelectTrigger>
						<SelectContent className="bg-t-bg-panel border border-t-border shadow-xl">
							{assets.map((a) => {
								const dateStr = new Date(a.createdAt).toLocaleDateString(
									"pl-PL",
								);
								const categoryColor =
									COLORS[a.category as keyof typeof COLORS] || COLORS.UNKNOWN;

								return (
									<SelectItem
										key={a.id}
										value={a.id}
										className="cursor-pointer"
									>
										<div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-left">
											<span
												className="w-2 h-2 rounded-full shrink-0"
												style={{ backgroundColor: categoryColor }}
											/>
											<span className="font-bold text-t-text-primary">
												{a.name}
											</span>
											{a.ticker && !a.ticker.startsWith("MANUAL_") && (
												<span className="text-theme-primary font-mono text-[10px]">
													[{a.ticker}]
												</span>
											)}
											<span className="text-t-text-tertiary text-[10px] uppercase">
												({getCategoryLabel(a.category)})
											</span>
											<span className="text-t-text-tertiary text-[10px]">
												· {dateStr}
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
					disabled={loading || !selectedAssetId}
					className="w-full xl:w-auto h-11 px-6 rounded-xl font-black uppercase text-[10px] tracking-widest bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50 shrink-0 cursor-pointer"
				>
					{loading ? (
						<Loader2 className="w-4 h-4 animate-spin mr-2" />
					) : (
						<Trash2 className="w-4 h-4 mr-2" />
					)}
					Wymaż bezpowrotnie
				</Button>
			</div>

			<PremiumDeleteModal
				isOpen={isModalOpen}
				onClose={() => {
					if (!loading) setIsModalOpen(false);
				}}
				onConfirm={handleErase}
				title="Potwierdź całkowite wymazanie aktywa"
				description={
					selectedAsset
						? `Ta operacja nieodwracalnie usunie "${selectedAsset.name}"${selectedAsset.ticker && !selectedAsset.ticker.startsWith("MANUAL_") ? ` (${selectedAsset.ticker})` : ""} wraz z całą jego historią transakcji. Wykresy i snapshoty portfela zostaną przeliczone na nowo.`
						: "Czy na pewno chcesz nieodwracalnie usunąć wybrane aktywo?"
				}
			/>
		</div>
	);
}
