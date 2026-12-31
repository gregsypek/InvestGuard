"use client";

import { Activity, Globe, RotateCcw, Save } from "lucide-react";
import { CATEGORY_LABELS, COLORS } from "@/lib/constants";
import { useId, useMemo, useState, useTransition } from "react";

import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { saveObservedMarkets } from "@/app/actions/observed-markets";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

// Static list of popular global indices
export const GLOBAL_INDICES = [
	{ id: "SP500", name: "S&P 500", ticker: "^GSPC", currency: "USD" },
	{ id: "NASDAQ", name: "NASDAQ 100", ticker: "^IXIC", currency: "USD" },
	{ id: "WIG20", name: "WIG20", ticker: "EPOL", currency: "USD" },
	{ id: "DAX", name: "DAX 40", ticker: "^GDAXI", currency: "EUR" },
	{ id: "GOLD", name: "Złoto (XAU/USD)", ticker: "GC=F", currency: "USD" },
	{ id: "BTC", name: "Bitcoin", ticker: "BTC-USD", currency: "USD" },
];

interface ObservedAssetItem {
	name: string;
	isObserved: boolean;
	category: string;
}

interface ObservedMarketsManagerProps {
	assets: ObservedAssetItem[];
	maxLimit: number;
	userIndices: string[];
}

const getCategoryLabel = (category: string): string =>
	CATEGORY_LABELS[category as keyof typeof CATEGORY_LABELS] || category;

const getCategoryColor = (category: string): string =>
	COLORS[category as keyof typeof COLORS] || COLORS.UNKNOWN;

const deduplicateRiskAssets = (
	assets: ObservedAssetItem[],
): ObservedAssetItem[] => {
	const map = new Map<string, ObservedAssetItem>();
	for (const asset of assets) {
		if (asset.category === "BONDS" || asset.category === "CASH") continue;
		const existing = map.get(asset.name);
		if (existing) {
			existing.isObserved = existing.isObserved || asset.isObserved;
		} else {
			map.set(asset.name, { ...asset });
		}
	}
	return Array.from(map.values()).sort((a, b) =>
		a.name.localeCompare(b.name, "pl"),
	);
};

const areStringSetsEqual = (a: string[], b: string[]): boolean => {
	const setA = new Set(a);
	const setB = new Set(b);
	if (setA.size !== setB.size) return false;
	return Array.from(setA).every((item) => setB.has(item));
};

export function ObservedMarketsManager({
	assets,
	maxLimit,
	userIndices,
}: ObservedMarketsManagerProps) {
	const router = useRouter();
	const baseId = useId();
	const [isPending, startTransition] = useTransition();

	const riskAssets = useMemo(() => deduplicateRiskAssets(assets), [assets]);

	// Track last saved snapshot directly so hasChanges resets without useEffect
	const [baseline, setBaseline] = useState(() => ({
		assets: riskAssets.filter((a) => a.isObserved).map((a) => a.name),
		indices: Array.from(new Set(userIndices || [])),
	}));

	const [selectedAssets, setSelectedAssets] = useState<string[]>(
		() => baseline.assets,
	);
	const [selectedGlobalIndices, setSelectedGlobalIndices] = useState<string[]>(
		() => baseline.indices,
	);

	const hasChanges =
		!areStringSetsEqual(selectedAssets, baseline.assets) ||
		!areStringSetsEqual(selectedGlobalIndices, baseline.indices);

	const isAtLimit = selectedAssets.length >= maxLimit;
	const progressPct =
		maxLimit > 0
			? Math.min(100, Math.round((selectedAssets.length / maxLimit) * 100))
			: 0;

	const handleAssetToggle = (assetName: string) => {
		if (isPending) return;

		if (selectedAssets.includes(assetName)) {
			setSelectedAssets((prev) => prev.filter((name) => name !== assetName));
			return;
		}

		// Keep toast side effect outside state updater to prevent double firing in Strict Mode
		if (selectedAssets.length >= maxLimit) {
			toast.error(
				`Możesz obserwować maksymalnie ${maxLimit} rynków z portfela.`,
			);
			return;
		}

		setSelectedAssets((prev) => [...prev, assetName]);
	};

	const handleIndexToggle = (indexId: string) => {
		if (isPending) return;
		setSelectedGlobalIndices((prev) =>
			prev.includes(indexId)
				? prev.filter((id) => id !== indexId)
				: [...prev, indexId],
		);
	};

	const handleReset = () => {
		if (isPending) return;
		setSelectedAssets(baseline.assets);
		setSelectedGlobalIndices(baseline.indices);
	};

	const handleSave = () => {
		if (!hasChanges || isPending) return;

		const nextAssets = [...selectedAssets];
		const nextIndices = [...selectedGlobalIndices];

		startTransition(async () => {
			try {
				const result = await saveObservedMarkets(nextAssets, nextIndices);
				if (result?.success) {
					setBaseline({ assets: nextAssets, indices: nextIndices });
					toast.success("Zapisano preferencje rynkowe.");
					router.refresh();
				} else {
					toast.error(
						result?.error || "Nie udało się zapisać preferencji rynkowych.",
					);
				}
			} catch {
				toast.error("Wystąpił błąd połączenia podczas zapisu.");
			}
		});
	};

	return (
		<div className="bg-t-bg-panel border border-t-border-subtle rounded-2xl p-4 sm:p-6 space-y-6 shadow-sm">
			{/* Card header */}
			<div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-t-border-subtle">
				<div className="flex items-center gap-3 min-w-0">
					<div className="p-2 bg-theme-primary/10 border border-theme-border rounded-xl shrink-0">
						<Activity className="w-4 h-4 text-theme-primary" />
					</div>
					<div className="min-w-0">
						<h3 className="text-sm font-black tracking-tight text-t-text-primary leading-tight">
							Obserwowane rynki
						</h3>
						<p className="text-xs font-medium text-t-text-tertiary mt-0.5 leading-snug">
							Wybierz aktywa z portfela oraz globalne indeksy wyświetlane na
							radarze.
						</p>
					</div>
				</div>

				<div className="flex items-center gap-2 shrink-0">
					<span className="px-2.5 py-1 rounded-full bg-black/5 dark:bg-white/5 border border-t-border-subtle text-[10px] font-bold uppercase tracking-wider text-t-text-secondary tabular-nums">
						Indeksy: {selectedGlobalIndices.length} / {GLOBAL_INDICES.length}
					</span>
				</div>
			</div>

			<div className="space-y-7">
				{/* Section 1: Portfolio assets (compact 2-column grid) */}
				<div className="space-y-3">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<h4 className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
							Aktywa w portfelu
						</h4>

						<div className="flex items-center gap-2.5">
							<div className="hidden sm:block w-20 h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
								<div
									className={cn(
										"h-full rounded-full transition-all duration-300",
										isAtLimit ? "bg-amber-500" : "bg-theme-primary",
									)}
									style={{ width: `${progressPct}%` }}
								/>
							</div>
							<span
								className={cn(
									"text-[10px] font-bold px-2.5 py-0.5 rounded-full border tabular-nums",
									isAtLimit
										? "bg-amber-500/10 border-amber-500/25 text-amber-600 dark:text-amber-400"
										: "bg-black/5 dark:bg-white/5 border-t-border-subtle text-t-text-secondary",
								)}
							>
								{selectedAssets.length} / {maxLimit}
							</span>
						</div>
					</div>

					{riskAssets.length === 0 ? (
						<p className="text-xs font-medium text-t-text-tertiary py-4 px-3 rounded-xl border border-dashed border-t-border-subtle text-center">
							Brak aktywów ryzykownych do obserwacji w portfelu.
						</p>
					) : (
						<div className="grid grid-cols-1 md:grid-cols-2 gap-2">
							{riskAssets.map((asset, idx) => {
								const isSelected = selectedAssets.includes(asset.name);
								const switchId = `${baseId}-asset-${idx}`;
								const isMutedByLimit = !isSelected && isAtLimit;

								return (
									<label
										key={asset.name}
										htmlFor={switchId}
										title={asset.name}
										className={cn(
											"flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-colors min-w-0",
											isPending ? "cursor-wait opacity-60" : "cursor-pointer",
											isSelected
												? "border-theme-primary/40 bg-theme-primary/10"
												: isMutedByLimit
													? "border-t-border-subtle bg-black/[0.02] dark:bg-white/[0.02] opacity-70 hover:border-t-border"
													: "border-t-border-subtle hover:border-theme-primary/35 hover:bg-black/[0.02] dark:hover:bg-white/[0.02]",
										)}
									>
										<span className="flex items-center gap-2.5 min-w-0">
											<span
												className="w-2 h-2 rounded-full shrink-0"
												style={{
													backgroundColor: getCategoryColor(asset.category),
												}}
											/>
											<span className="flex flex-col min-w-0">
												<span
													className={cn(
														"text-xs sm:text-[13px] font-bold truncate leading-snug",
														isSelected
															? "text-theme-primary"
															: "text-t-text-primary",
													)}
												>
													{asset.name}
												</span>
												<span className="text-[9px] font-bold uppercase tracking-wider text-t-text-tertiary leading-tight mt-0.5">
													{getCategoryLabel(asset.category)}
												</span>
											</span>
										</span>

										<Switch
											id={switchId}
											checked={isSelected}
											disabled={isPending}
											onCheckedChange={() => handleAssetToggle(asset.name)}
											className="shrink-0"
										/>
									</label>
								);
							})}
						</div>
					)}
				</div>

				{/* Section 2: Global indices */}
				<div className="space-y-3">
					<h4 className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary flex items-center gap-1.5">
						<Globe className="w-3.5 h-3.5 text-amber-500 shrink-0" />
						<span>Popularne wskaźniki</span>
					</h4>

					<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
						{GLOBAL_INDICES.map((index) => {
							const isSelected = selectedGlobalIndices.includes(index.id);
							const switchId = `${baseId}-index-${index.id}`;

							return (
								<label
									key={index.id}
									htmlFor={switchId}
									className={cn(
										"flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-colors min-w-0",
										isPending ? "cursor-wait opacity-60" : "cursor-pointer",
										isSelected
											? "border-amber-500/35 bg-amber-500/10"
											: "border-t-border-subtle hover:border-amber-500/30 hover:bg-black/[0.02] dark:hover:bg-white/[0.02]",
									)}
								>
									<span className="flex flex-col min-w-0">
										<span
											className={cn(
												"text-xs sm:text-[13px] font-bold truncate leading-snug",
												isSelected
													? "text-amber-600 dark:text-amber-400"
													: "text-t-text-primary",
											)}
										>
											{index.name}
										</span>
										<span className="text-[9px] font-mono font-bold uppercase tracking-wider text-t-text-tertiary mt-0.5 tabular-nums">
											{index.ticker} · {index.currency}
										</span>
									</span>

									<Switch
										id={switchId}
										checked={isSelected}
										disabled={isPending}
										onCheckedChange={() => handleIndexToggle(index.id)}
										className="shrink-0"
									/>
								</label>
							);
						})}
					</div>
				</div>

				{/* Footer action bar */}
				<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-t-border-subtle">
					<p className="text-[11px] font-medium text-t-text-tertiary">
						{hasChanges ? (
							<span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-bold">
								<span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
								Masz niezapisane zmiany
							</span>
						) : (
							"Wszystkie preferencje rynkowe są aktualne."
						)}
					</p>

					<div className="flex items-center gap-2 w-full sm:w-auto">
						{hasChanges && (
							<button
								type="button"
								onClick={handleReset}
								disabled={isPending}
								className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-xl border border-t-border-subtle bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 text-xs font-bold text-t-text-secondary transition-colors cursor-pointer disabled:opacity-50"
							>
								<RotateCcw className="w-3.5 h-3.5" />
								Cofnij
							</button>
						)}

						<button
							type="button"
							onClick={handleSave}
							disabled={!hasChanges || isPending}
							className={cn(
								"flex-1 sm:flex-initial flex items-center justify-center gap-2 h-10 px-5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all",
								hasChanges && !isPending
									? "bg-theme-primary text-white hover:opacity-90 shadow-md cursor-pointer"
									: "bg-black/5 dark:bg-white/5 text-t-text-tertiary cursor-not-allowed opacity-50",
							)}
						>
							<Save className="w-3.5 h-3.5" />
							{isPending ? "Zapisywanie..." : "Zapisz zmiany"}
						</button>
					</div>
				</div>
			</div>
		</div>
	);
}
