"use client";

import { ArrowRight, CheckSquare, Loader2, Search, Square } from "lucide-react";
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
import type { Category } from "@prisma/client";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { migrateAssetCategoriesBatch } from "@/lib/actions/cleanup.actions";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

interface SimpleAsset {
	id: string;
	name: string;
	category: Category;
	ticker: string | null;
}

interface BulkMigrationToolProps {
	assets: SimpleAsset[];
	categories: Category[];
	portfolioId: string;
}

const getCategoryLabel = (category: Category): string =>
	CATEGORY_LABELS[category as keyof typeof CATEGORY_LABELS] || category;

const getCleanTicker = (ticker: string | null): string | null => {
	if (!ticker || ticker.startsWith("MANUAL_")) return null;
	return ticker.split("_")[0].trim();
};

const formatAssetCount = (count: number): string => {
	if (count === 1) return "1 aktywo";
	const mod10 = count % 10;
	const mod100 = count % 100;
	if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) {
		return `${count} aktywa`;
	}
	return `${count} aktywów`;
};

export function BulkMigrationTool({
	assets,
	categories,
	portfolioId,
}: BulkMigrationToolProps) {
	const router = useRouter();
	const [selectedIds, setSelectedIds] = useState<string[]>([]);
	const [searchQuery, setSearchQuery] = useState("");
	const [targetCat, setTargetCat] = useState<Category>(() =>
		categories.includes("BOOSTER")
			? "BOOSTER"
			: (categories[0] ?? ("BOOSTER" as Category)),
	);
	const [loading, setLoading] = useState(false);

	const filteredAssets = useMemo(() => {
		const q = searchQuery.trim().toLowerCase();
		if (!q) return assets;
		return assets.filter((asset) => {
			const cleanTicker = getCleanTicker(asset.ticker)?.toLowerCase() ?? "";
			return (
				asset.name.toLowerCase().includes(q) ||
				cleanTicker.includes(q) ||
				getCategoryLabel(asset.category).toLowerCase().includes(q)
			);
		});
	}, [assets, searchQuery]);

	// Only assets whose category differs from the target are eligible for migration
	const eligibleFilteredAssets = useMemo(
		() => filteredAssets.filter((a) => a.category !== targetCat),
		[filteredAssets, targetCat],
	);

	const actionableSelectedIds = useMemo(
		() =>
			selectedIds.filter((id) => {
				const asset = assets.find((a) => a.id === id);
				return Boolean(asset && asset.category !== targetCat);
			}),
		[selectedIds, assets, targetCat],
	);

	const allEligibleSelected =
		eligibleFilteredAssets.length > 0 &&
		eligibleFilteredAssets.every((a) => selectedIds.includes(a.id));

	const toggleAsset = (id: string) => {
		setSelectedIds((prev) =>
			prev.includes(id) ? prev.filter((aId) => aId !== id) : [...prev, id],
		);
	};

	const toggleSelectAllEligible = () => {
		if (eligibleFilteredAssets.length === 0) return;
		const eligibleIds = eligibleFilteredAssets.map((a) => a.id);
		if (allEligibleSelected) {
			setSelectedIds((prev) => prev.filter((id) => !eligibleIds.includes(id)));
		} else {
			setSelectedIds((prev) => Array.from(new Set([...prev, ...eligibleIds])));
		}
	};

	const handleTargetCategoryChange = (value: string) => {
		const nextCategory = value as Category;
		setTargetCat(nextCategory);
		// Drop selections that already belong to the newly chosen category
		setSelectedIds((prev) =>
			prev.filter((id) => {
				const asset = assets.find((a) => a.id === id);
				return Boolean(asset && asset.category !== nextCategory);
			}),
		);
	};

	const handleMigrate = async () => {
		if (actionableSelectedIds.length === 0) {
			toast.error("Zaznacz minimum jedno aktywo o innej kategorii docelowej.");
			return;
		}

		setLoading(true);

		try {
			// Run all selected migrations in one server action so sync/rebuild execute once
			const result = await migrateAssetCategoriesBatch(
				actionableSelectedIds,
				targetCat,
				portfolioId,
			);

			const successCount = result.migratedIds.length;
			const failedIds = result.failedIds;

			if (result.needsRefresh) {
				toast.warning(
					result.error ||
						`Zmigrowano ${formatAssetCount(successCount)}, ale przeliczenie historii wymaga ponownego odświeżenia.`,
				);
				setSelectedIds(failedIds);
				router.refresh();
			} else if (successCount > 0 && failedIds.length === 0) {
				toast.success(`Zmigrowano ${formatAssetCount(successCount)}.`);
				setSelectedIds([]);
				router.refresh();
			} else if (successCount > 0 && failedIds.length > 0) {
				toast.warning(
					`Zmigrowano ${formatAssetCount(successCount)}, błędy dla: ${failedIds.length}. Nieudane pozycje pozostały zaznaczone.`,
				);
				setSelectedIds(failedIds);
				router.refresh();
			} else {
				toast.error(
					result.error || "Migracja nie powiodła się dla zaznaczonych pozycji.",
				);
			}
		} catch {
			toast.error("Migracja nie powiodła się dla zaznaczonych pozycji.");
		} finally {
			setLoading(false);
		}
	};

	return (
		<div className="bg-t-bg-panel border border-t-border rounded-2xl p-4 sm:p-6 space-y-5 shadow-sm">
			{/* Top header and bulk selection control */}
			<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
				<div>
					<h3 className="text-sm font-bold text-t-text-primary uppercase tracking-widest flex items-center gap-2">
						<ArrowRight className="w-4 h-4 text-theme-primary shrink-0" />
						Masowa migracja kategorii
					</h3>
					<p className="text-xs text-t-text-tertiary mt-1">
						Zaznacz pozycje, aby przenieść je do kategorii{" "}
						<span className="font-semibold text-t-text-secondary">
							{getCategoryLabel(targetCat)}
						</span>
						.
					</p>
				</div>

				{eligibleFilteredAssets.length > 0 && (
					<button
						type="button"
						onClick={toggleSelectAllEligible}
						className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary hover:text-t-text-primary transition-colors cursor-pointer self-start sm:self-auto"
					>
						{allEligibleSelected
							? "Odznacz widoczne"
							: `Zaznacz widoczne (${eligibleFilteredAssets.length})`}
					</button>
				)}
			</div>

			{/* Search bar shown when there are enough assets to benefit from filtering */}
			{assets.length > 5 && (
				<div className="relative">
					<Search className="w-4 h-4 text-t-text-tertiary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
					<Input
						type="text"
						value={searchQuery}
						onChange={(e) => setSearchQuery(e.target.value)}
						placeholder="Szukaj po nazwie, tickerze lub kategorii..."
						className="h-10 pl-10 rounded-xl bg-black/5 dark:bg-white/5 border-t-border-subtle focus:border-theme-primary text-xs text-t-text-primary"
					/>
				</div>
			)}

			{/* Accessible list of assets */}
			<div className="max-h-80 overflow-y-auto pr-1 space-y-1.5 custom-scrollbar">
				{filteredAssets.length === 0 ? (
					<p className="text-xs text-t-text-tertiary italic py-6 text-center">
						{assets.length === 0
							? "Brak aktywów do migracji."
							: "Brak pozycji pasujących do wyszukiwania."}
					</p>
				) : (
					filteredAssets.map((asset) => {
						const isSameCategory = asset.category === targetCat;
						const isSelected =
							!isSameCategory && selectedIds.includes(asset.id);
						const cleanTicker = getCleanTicker(asset.ticker);
						const categoryColor =
							COLORS[asset.category as keyof typeof COLORS] || COLORS.UNKNOWN;
						const targetColor =
							COLORS[targetCat as keyof typeof COLORS] || COLORS.UNKNOWN;

						return (
							<button
								key={asset.id}
								type="button"
								disabled={isSameCategory || loading}
								aria-pressed={isSelected}
								onClick={() => toggleAsset(asset.id)}
								className={cn(
									"w-full text-left flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 p-3 rounded-xl border transition-colors",
									isSameCategory
										? "bg-black/[0.02] dark:bg-white/[0.02] border-t-border-subtle opacity-55 cursor-not-allowed"
										: isSelected
											? "bg-theme-soft border-theme-border cursor-pointer"
											: "bg-black/[0.02] dark:bg-white/[0.03] border-t-border-subtle hover:border-t-border cursor-pointer",
								)}
							>
								<div className="flex items-center gap-3 min-w-0">
									{isSelected ? (
										<CheckSquare className="w-4 h-4 text-theme-primary shrink-0" />
									) : (
										<Square className="w-4 h-4 text-t-text-tertiary shrink-0" />
									)}
									<div className="flex items-center gap-2 min-w-0">
										<span className="text-sm font-bold text-t-text-primary truncate">
											{asset.name}
										</span>
										{cleanTicker && (
											<span className="text-[10px] font-mono font-semibold text-t-text-tertiary px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/5 shrink-0">
												{cleanTicker}
											</span>
										)}
									</div>
								</div>

								<div className="flex items-center gap-2 shrink-0 pl-7 sm:pl-0">
									<div className="flex items-center gap-1.5">
										<span
											className="w-2 h-2 rounded-full shrink-0"
											style={{ backgroundColor: categoryColor }}
										/>
										<span className="text-[10px] font-bold text-t-text-tertiary uppercase tracking-wider">
											{getCategoryLabel(asset.category)}
										</span>
									</div>

									{isSameCategory ? (
										<span className="text-[9px] font-bold uppercase tracking-wider text-t-text-tertiary border border-t-border-subtle rounded px-1.5 py-0.5">
											Już przypisana
										</span>
									) : (
										isSelected && (
											<>
												<ArrowRight className="w-3 h-3 text-t-text-tertiary shrink-0" />
												<div className="flex items-center gap-1.5">
													<span
														className="w-2 h-2 rounded-full shrink-0"
														style={{ backgroundColor: targetColor }}
													/>
													<span className="text-[10px] font-bold text-theme-primary uppercase tracking-wider">
														{getCategoryLabel(targetCat)}
													</span>
												</div>
											</>
										)
									)}
								</div>
							</button>
						);
					})
				)}
			</div>

			{/* Action bar */}
			<div className="flex flex-col md:flex-row gap-3 sm:gap-4 items-stretch md:items-center pt-4 border-t border-t-border-subtle">
				<div className="flex-1 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
					<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary whitespace-nowrap">
						Nowa kategoria:
					</span>
					<Select
						value={targetCat}
						onValueChange={handleTargetCategoryChange}
						disabled={loading || categories.length === 0}
					>
						<SelectTrigger className="w-full h-10 bg-black/5 dark:bg-white/5 border-t-border-subtle focus:border-theme-primary text-t-text-primary font-bold text-xs rounded-xl">
							<SelectValue />
						</SelectTrigger>
						<SelectContent className="bg-t-bg-panel border border-t-border shadow-xl">
							{categories.map((c) => (
								<SelectItem key={c} value={c}>
									<div className="flex items-center gap-2">
										<span
											className="w-2 h-2 rounded-full shrink-0"
											style={{
												backgroundColor:
													COLORS[c as keyof typeof COLORS] || COLORS.UNKNOWN,
											}}
										/>
										<span className="text-xs font-bold uppercase tracking-wider">
											{getCategoryLabel(c)}
										</span>
									</div>
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>

				<Button
					type="button"
					onClick={handleMigrate}
					disabled={loading || actionableSelectedIds.length === 0}
					className="w-full md:w-auto h-10 px-6 rounded-xl font-black uppercase text-[10px] tracking-widest bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-50 cursor-pointer shrink-0"
				>
					{loading && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
					Zmigruj ({actionableSelectedIds.length})
				</Button>
			</div>
		</div>
	);
}
