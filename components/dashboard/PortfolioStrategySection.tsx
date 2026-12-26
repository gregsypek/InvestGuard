"use client";

import {
	AlertTriangle,
	ArrowDownRight,
	ArrowUpRight,
	CheckCircle2,
	Layers,
	LayoutGrid,
	LayoutList,
	Loader2,
	Lock,
	Plus,
	RotateCcw,
	Save,
	Target,
	Trash2,
	X,
} from "lucide-react";
import { CATEGORY_LABELS, COLORS } from "@/lib/constants";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useMemo, useState, useTransition } from "react";

import { AnimatedStat } from "@/components/shared/AnimatedStat";
import { CategoryStatus } from "@/lib/types";
import { Input } from "@/components/ui/input";
import { SectionLayout } from "@/components/shared/SectionLayout";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { updatePortfolioTargets } from "@/lib/actions/portfolio.actions";
import { useChartContext } from "@/components/providers/ChartProvider";
import { usePrivacyHidden } from "@/components/shared/AmountPrivacyToggle";

interface PortfolioStrategySectionProps {
	portfolioId: string;
	data: CategoryStatus[];
	isDemo?: boolean;
	className?: string;
}

type RadarMode = "ACTUAL" | "TARGET" | "DRIFT";
type ViewMode = "cards" | "table";

const FALLBACK_COLORS = [
	"#3b82f6",
	"#10b981",
	"#f59e0b",
	"#8b5cf6",
	"#06b6d4",
	"#ec4899",
	"#64748b",
];

const RING_RADIUS = 94;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const DRIFT_TOLERANCE_PP = 2;
const ACTION_THRESHOLD_PLN = 10;

function getCategoryColor(category: string, index: number): string {
	const palette = COLORS as Record<string, string>;
	return palette[category] ?? FALLBACK_COLORS[index % FALLBACK_COLORS.length];
}

function roundTo2(value: number): number {
	return Math.round(value * 100) / 100;
}

function formatWeight(value: number): string {
	return String(roundTo2(value));
}

function formatCategoriesLabel(count: number): string {
	if (count === 1) return "1 kategoria";
	if (count >= 2 && count <= 4) return `${count} kategorie`;
	return `${count} kategorii`;
}

function parseLocalizedNumber(raw: string): number {
	const normalized = raw.replace(",", ".").trim();
	if (!normalized) return 0;
	const parsed = Number(normalized);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function getCategoryLabel(item: CategoryStatus): string {
	if (item.name) return item.name;
	const labelKey = item.category as keyof typeof CATEGORY_LABELS;
	return CATEGORY_LABELS[labelKey] || item.category;
}

export function PortfolioStrategySection({
	portfolioId,
	data,
	isDemo = false,
	className,
}: PortfolioStrategySectionProps) {
	const isHidden = usePrivacyHidden();
	const { convertPLN, currency } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);
	const [isPending, startTransition] = useTransition();

	const [radarMode, setRadarMode] = useState<RadarMode>("ACTUAL");
	const [viewMode, setViewMode] = useState<ViewMode>("table");
	const [activeCategory, setActiveCategory] = useState<string | null>(null);
	const [extraCashInput, setExtraCashInput] = useState<string>("");
	const [extraVisible, setExtraVisible] = useState<Set<string>>(new Set());

	const initialWeights = useMemo(() => {
		const init: Record<string, number> = {};
		data.forEach((d) => {
			init[d.category] = Number(d.weight || 0);
		});
		return init;
	}, [data]);

	// Stabilny klucz prymitywny chroni wpisane zmiany przed cyklicznym odświeżaniem cen
	const initialWeightsKey = useMemo(
		() =>
			data
				.map((d) => `${d.category}:${Number(d.weight || 0)}`)
				.sort()
				.join("|"),
		[data],
	);

	const contextKey = `${portfolioId}::${initialWeightsKey}`;
	const [weights, setWeights] =
		useState<Record<string, number>>(initialWeights);
	const [prevContextKey, setPrevContextKey] = useState(contextKey);
	const [prevPortfolioId, setPrevPortfolioId] = useState(portfolioId);

	if (portfolioId !== prevPortfolioId) {
		setPrevPortfolioId(portfolioId);
		setExtraCashInput("");
		setActiveCategory(null);
	}

	if (contextKey !== prevContextKey) {
		setPrevContextKey(contextKey);
		setWeights(initialWeights);
		setExtraVisible(new Set());
	}

	const sortedBaseData = useMemo(
		() =>
			[...data].sort((a, b) => {
				const diffVal =
					Number(b.actualAmount || 0) - Number(a.actualAmount || 0);
				if (diffVal !== 0) return diffVal;
				const diffW = Number(b.weight || 0) - Number(a.weight || 0);
				if (diffW !== 0) return diffW;
				return getCategoryLabel(a).localeCompare(getCategoryLabel(b), "pl");
			}),
		[data],
	);

	const extraCashDisplay = parseLocalizedNumber(extraCashInput);
	const onePlnInDisplay = convertPLN(1);
	const extraCashPLN =
		onePlnInDisplay > 0 ? extraCashDisplay / onePlnInDisplay : extraCashDisplay;

	const summary = useMemo(() => {
		const totalCurrentValue = sortedBaseData.reduce(
			(sum, item) => sum + Number(item.actualAmount || 0),
			0,
		);
		const targetTotalValue = totalCurrentValue + extraCashPLN;

		const rawTotalWeight = sortedBaseData.reduce(
			(sum, item) => sum + Number(weights[item.category] ?? 0),
			0,
		);
		const totalWeight = roundTo2(rawTotalWeight);
		const isWeightValid = Math.abs(totalWeight - 100) < 0.001;

		const items = sortedBaseData.map((item, idx) => {
			const actualAmount = Number(item.actualAmount || 0);
			const targetWeight = Number(weights[item.category] ?? 0);
			const actualPct =
				totalCurrentValue > 0 ? (actualAmount / totalCurrentValue) * 100 : 0;
			const targetAmount = (targetWeight / 100) * targetTotalValue;
			const diffPLN = targetAmount - actualAmount;
			const diffWeight = actualPct - targetWeight;
			const isSignificant = Math.abs(diffWeight) > DRIFT_TOLERANCE_PP;
			const needsAction = Math.abs(diffPLN) >= ACTION_THRESHOLD_PLN;

			return {
				category: item.category,
				label: getCategoryLabel(item),
				actualAmount,
				actualPct,
				targetWeight,
				targetAmount,
				diffPLN,
				diffWeight,
				isSignificant,
				needsAction,
				color: getCategoryColor(item.category, idx),
			};
		});

		const activeItems = items.filter(
			(item) =>
				item.targetWeight > 0 ||
				item.actualAmount > 0 ||
				extraVisible.has(item.category),
		);
		const inactiveItems = items.filter(
			(item) =>
				item.targetWeight <= 0 &&
				item.actualAmount <= 0 &&
				!extraVisible.has(item.category),
		);

		const maxAbsDrift = Math.max(
			...activeItems.map((i) => Math.abs(i.diffWeight)),
			5,
		);
		const maxBarPct = Math.max(
			...activeItems.map((i) => Math.max(i.actualPct, i.targetWeight)),
			20,
		);
		const barScaleMax = Math.min(100, Math.ceil((maxBarPct * 1.15) / 10) * 10);
		const significantDriftCount = activeItems.filter(
			(i) => i.isSignificant,
		).length;
		const rebalanceVolumePLN = activeItems.reduce(
			(sum, i) => sum + (i.diffPLN > 0 && i.needsAction ? i.diffPLN : 0),
			0,
		);

		return {
			items,
			activeItems,
			inactiveItems,
			totalCurrentValue,
			targetTotalValue,
			totalWeight,
			isWeightValid,
			maxAbsDrift,
			barScaleMax,
			significantDriftCount,
			rebalanceVolumePLN,
		};
	}, [sortedBaseData, weights, extraCashPLN, extraVisible]);

	const hasChanges = useMemo(() => {
		const allKeys = new Set([
			...Object.keys(initialWeights),
			...Object.keys(weights),
		]);
		for (const key of allKeys) {
			if (Math.abs((initialWeights[key] ?? 0) - (weights[key] ?? 0)) > 0.001) {
				return true;
			}
		}
		return false;
	}, [initialWeights, weights]);

	const hoveredItem = activeCategory
		? (summary.activeItems.find((i) => i.category === activeCategory) ?? null)
		: null;

	const donutMode = radarMode === "ACTUAL" || radarMode === "TARGET";
	const donutSegments = useMemo(() => {
		if (!donutMode) return [];
		const targetDenom = Math.max(100, summary.totalWeight);

		const source = summary.activeItems
			.map((item) => ({
				...item,
				ringPct:
					radarMode === "ACTUAL"
						? item.actualPct
						: (item.targetWeight / targetDenom) * 100,
			}))
			.filter((item) => item.ringPct > 0);

		const isCompleteRing =
			radarMode === "ACTUAL" || Math.abs(summary.totalWeight - 100) < 0.001;
		const gap = source.length > 1 || !isCompleteRing ? 4 : 0;
		let offset = 0;

		return source.map((item) => {
			const rawLength = (item.ringPct / 100) * RING_CIRCUMFERENCE;
			const dash = Math.max(
				0,
				rawLength > gap + 2 ? rawLength - gap : rawLength,
			);
			const segment = {
				category: item.category,
				label: item.label,
				dash,
				offset,
				color: item.color,
			};
			offset += rawLength;
			return segment;
		});
	}, [donutMode, radarMode, summary.activeItems, summary.totalWeight]);

	const handleWeightChange = (category: string, raw: string) => {
		const normalized = raw.replace(",", ".").trim();
		if (normalized === "") {
			setWeights((prev) => ({ ...prev, [category]: 0 }));
			return;
		}
		const num = Number(normalized);
		if (!Number.isFinite(num)) return;
		const clamped = Math.min(100, Math.max(0, num));
		setWeights((prev) => ({ ...prev, [category]: clamped }));
	};

	const handleRemoveCategory = (category: string) => {
		setWeights((prev) => ({ ...prev, [category]: 0 }));
		setExtraVisible((prev) => {
			if (!prev.has(category)) return prev;
			const next = new Set(prev);
			next.delete(category);
			return next;
		});
		if (activeCategory === category) setActiveCategory(null);
	};

	const handleRestoreCategory = (category: string) => {
		setExtraVisible((prev) => {
			const next = new Set(prev);
			next.add(category);
			return next;
		});
	};

	const handleReset = () => {
		setWeights(initialWeights);
		setExtraVisible(new Set());
	};

	const handleSaveTargets = () => {
		if (isDemo) {
			toast.info(
				"Tryb demo: zmiany działają wyłącznie jako symulacja i nie są zapisywane.",
			);
			return;
		}
		if (!summary.isWeightValid) {
			toast.error("Suma wag musi wynosić dokładnie 100%");
			return;
		}

		startTransition(async () => {
			try {
				const res = await updatePortfolioTargets(portfolioId, weights);
				if (res.success) {
					toast.success("Nowe cele portfela zostały zapisane");
				} else {
					toast.error(res.error || "Wystąpił błąd przy zapisie");
				}
			} catch {
				toast.error("Nie udało się zapisać zmian. Spróbuj ponownie.");
			}
		});
	};

	const toggleSelectedCategory = (category: string) => {
		setActiveCategory((prev) => (prev === category ? null : category));
	};

	const centerLabel = hoveredItem
		? hoveredItem.label
		: radarMode === "TARGET"
			? "Plan docelowy"
			: "Łączna wartość";

	const centerValue = (() => {
		if (radarMode === "TARGET") {
			const val = hoveredItem
				? hoveredItem.targetAmount
				: summary.targetTotalValue;
			return formatCurrency(convertPLN(val), 0);
		}
		const val = hoveredItem
			? hoveredItem.actualAmount
			: summary.totalCurrentValue;
		return formatCurrency(convertPLN(val), 0);
	})();

	const centerSublabel = (() => {
		if (hoveredItem) {
			if (radarMode === "TARGET") {
				return `${formatWeight(hoveredItem.targetWeight)}% celu · teraz ${hoveredItem.actualPct.toFixed(1)}%`;
			}
			return `${hoveredItem.actualPct.toFixed(1)}% · cel ${formatWeight(hoveredItem.targetWeight)}%`;
		}
		if (radarMode === "TARGET") {
			if (!summary.isWeightValid) {
				return `Suma wag: ${formatWeight(summary.totalWeight)}%`;
			}
			if (extraCashPLN > 0) {
				return isHidden
					? "z wpłatą: +••• •••"
					: `z wpłatą: +${formatCurrency(convertPLN(extraCashPLN), 0)} ${currencySymbol}`;
			}
			return "100% rozdzielone";
		}
		return formatCategoriesLabel(summary.activeItems.length);
	})();

	const weightDelta = roundTo2(100 - summary.totalWeight);
	const toleranceHalfPct = (DRIFT_TOLERANCE_PP / summary.maxAbsDrift) * 48;
	const showAddInGridSlot =
		viewMode === "cards" &&
		summary.activeItems.length > 1 &&
		summary.activeItems.length % 2 === 1 &&
		summary.inactiveItems.length > 0;

	if (data.length === 0) {
		return (
			<SectionLayout
				title="Strategia Alokacji"
				titleIcon={Layers}
				subtitle="Alokacja i rebalancing"
				description="Modelowa alokacja kategorii w zestawieniu z rzeczywistym stanem portfela."
				// className={className}
			>
				<div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-t-border bg-t-bg-panel py-12 px-4 text-center">
					<div className="flex h-11 w-11 items-center justify-center rounded-full border border-t-border bg-t-bg-base">
						<Target className="h-5 w-5 text-t-text-tertiary" />
					</div>
					<p className="text-sm font-bold text-t-text-primary">
						Brak kategorii do analizy
					</p>
					<p className="text-xs text-t-text-tertiary max-w-[260px]">
						Dodaj aktywa do portfela, aby zobaczyć rozkład alokacji i symulator
						rebalancingu.
					</p>
				</div>
			</SectionLayout>
		);
	}

	return (
		<SectionLayout
			title="Strategia Alokacji"
			titleIcon={Layers}
			subtitle="Alokacja i rebalancing"
			description="Porównuj rzeczywisty udział kategorii z modelem, edytuj cele wagowe i symuluj podział nowej wpłaty w jednym miejscu."
			// className={className}
			action={
				<div className="flex items-center gap-2 w-full sm:w-auto justify-end">
					{hasChanges ? (
						<>
							<button
								type="button"
								onClick={handleReset}
								disabled={isPending}
								className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-t-border bg-t-bg-base text-xs font-semibold text-t-text-secondary hover:text-t-text-primary hover:bg-t-hover transition-colors cursor-pointer disabled:opacity-50"
							>
								<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
								<span>Resetuj</span>
							</button>
							<button
								type="button"
								onClick={handleSaveTargets}
								disabled={isPending || (!isDemo && !summary.isWeightValid)}
								title={
									isDemo
										? "Tryb demo — zapis zablokowany"
										: summary.isWeightValid
											? "Zapisz nowe cele portfela"
											: "Suma wag musi wynosić dokładnie 100%"
								}
								className={cn(
									"inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-xs font-bold transition-opacity cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
									isDemo
										? "border border-t-border bg-t-bg-base text-t-text-secondary hover:text-t-text-primary"
										: "bg-t-text-primary text-t-bg-base hover:opacity-90",
								)}
							>
								{isPending ? (
									<Loader2
										className="w-3.5 h-3.5 animate-spin"
										aria-hidden="true"
									/>
								) : isDemo ? (
									<Lock className="w-3.5 h-3.5" aria-hidden="true" />
								) : (
									<Save className="w-3.5 h-3.5" aria-hidden="true" />
								)}
								<span>{isDemo ? "Zapisz (demo)" : "Zapisz cele"}</span>
							</button>
						</>
					) : !summary.isWeightValid ? (
						<span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-amber-500/25 bg-amber-500/10 text-[11px] font-bold text-amber-600 dark:text-amber-400 font-mono num">
							<AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
							Suma wag: {formatWeight(summary.totalWeight)}%
						</span>
					) : summary.significantDriftCount === 0 ? (
						<span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-emerald-500/25 bg-emerald-500/10 text-[11px] font-bold text-gain">
							<CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
							Portfel zbalansowany
						</span>
					) : (
						<span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-t-border bg-t-bg-base text-[11px] font-bold text-t-text-secondary">
							Odchylenia poza ±{DRIFT_TOLERANCE_PP} pp:{" "}
							<span className="text-loss font-mono num">
								{summary.significantDriftCount}
							</span>
						</span>
					)}
				</div>
			}
		>
			<div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
				{/* =========================================
					LEFT: STICKY RADAR INSTRUMENT
				========================================= */}
				<div className="relative overflow-hidden lg:col-span-5 xl:col-span-4 lg:sticky lg:top-24 rounded-2xl border border-t-border bg-t-bg-panel p-4 sm:p-5 flex flex-col gap-4">
					{/* Przełącznik trybu radaru */}
					<div className="relative z-10 flex items-center justify-between gap-2">
						<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
							Widok radaru
						</span>
						<div className="inline-flex items-center gap-0.5 rounded-lg border border-t-border-subtle bg-black/5 dark:bg-white/5 p-0.5">
							{(
								[
									{ id: "ACTUAL", label: "Aktualna" },
									{ id: "TARGET", label: "Docelowa" },
									{ id: "DRIFT", label: "Odchylenie" },
								] as const
							).map((tab) => {
								const isActive = radarMode === tab.id;
								return (
									<button
										key={tab.id}
										type="button"
										onClick={() => {
											setRadarMode(tab.id);
											setActiveCategory(null);
										}}
										className={cn(
											"px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer",
											isActive
												? "bg-t-bg-panel text-theme-primary shadow-sm"
												: "text-t-text-tertiary hover:text-t-text-primary",
										)}
									>
										{tab.label}
									</button>
								);
							})}
						</div>
					</div>

					{/* Centralna wizualizacja */}
					<div className="relative z-10 flex items-center justify-center py-2">
						{donutMode && (
							<div className="relative w-full max-w-[280px] aspect-square flex items-center justify-center">
								{/* Pierścienie i sweep osadzone bezpośrednio za donutom */}
								<div
									aria-hidden="true"
									className="pointer-events-none absolute inset-[-12px] select-none flex items-center justify-center"
								>
									<div
										className="absolute inset-0 rounded-full"
										style={{
											background:
												"radial-gradient(circle, color-mix(in oklab, var(--theme-primary) 11%, transparent) 0%, transparent 68%)",
										}}
									/>
									<div
										className="absolute inset-[4px] rounded-full border"
										style={{
											borderColor:
												"color-mix(in oklab, var(--theme-primary) 14%, transparent)",
										}}
									/>
									<div
										className="ig-radar-sweep absolute inset-[10px] rounded-full opacity-35"
										style={{
											background:
												"conic-gradient(from 0deg, transparent 0deg, transparent 318deg, color-mix(in oklab, var(--theme-primary) 18%, transparent) 359deg, transparent 360deg)",
										}}
									/>
								</div>

								<svg
									viewBox="0 0 240 240"
									className="relative z-10 h-full w-full overflow-visible"
									role="img"
									aria-label={
										radarMode === "ACTUAL"
											? "Wykres aktualnej alokacji kategorii"
											: "Wykres docelowej alokacji kategorii"
									}
								>
									<line
										x1="120"
										y1="10"
										x2="120"
										y2="230"
										stroke="var(--t-border-subtle)"
										strokeWidth="1"
										strokeDasharray="2 4"
									/>
									<line
										x1="10"
										y1="120"
										x2="230"
										y2="120"
										stroke="var(--t-border-subtle)"
										strokeWidth="1"
										strokeDasharray="2 4"
									/>

									<circle
										cx="120"
										cy="120"
										r={RING_RADIUS}
										fill="none"
										stroke="var(--t-border)"
										strokeWidth="16"
										strokeOpacity="0.4"
									/>

									<g transform="rotate(-90 120 120)">
										{donutSegments.map((seg) => {
											const isActive = activeCategory === seg.category;
											const isDimmed = activeCategory !== null && !isActive;
											return (
												<circle
													key={seg.category}
													cx="120"
													cy="120"
													r={RING_RADIUS}
													fill="none"
													stroke={seg.color}
													strokeWidth={isActive ? 22 : 16}
													strokeLinecap="butt"
													strokeDasharray={`${seg.dash} ${RING_CIRCUMFERENCE}`}
													strokeDashoffset={-seg.offset}
													onMouseEnter={() => setActiveCategory(seg.category)}
													onMouseLeave={() => setActiveCategory(null)}
													onClick={() => toggleSelectedCategory(seg.category)}
													className="transition-all duration-300 cursor-pointer"
													style={{ opacity: isDimmed ? 0.25 : 1 }}
												/>
											);
										})}
									</g>
								</svg>

								<div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center px-6 text-center">
									<span className="text-[9px] font-bold uppercase tracking-widest text-t-text-tertiary truncate max-w-[148px]">
										{centerLabel}
									</span>
									<span className="mt-1 font-mono num text-xl sm:text-2xl font-black tracking-tight text-t-text-primary leading-tight">
										<AnimatedStat
											animationKey={`strat-center-${radarMode}-${activeCategory ?? "ALL"}`}
											unitKey={currencySymbol}
											sensitive={true}
											maskText="••• •••"
										>
											{centerValue}
										</AnimatedStat>
									</span>
									<span
										className={cn(
											"mt-1 text-[10px] font-mono num",
											radarMode === "TARGET" &&
												!hoveredItem &&
												!summary.isWeightValid
												? "text-amber-600 dark:text-amber-400 font-bold"
												: "text-t-text-tertiary",
										)}
									>
										{centerSublabel}
									</span>
								</div>
							</div>
						)}

						{/* Tryb Odchylenie */}
						{radarMode === "DRIFT" && (
							<div className="w-full flex flex-col gap-3 py-2">
								<div className="flex items-center justify-between text-[9px] font-bold uppercase tracking-wider text-t-text-tertiary">
									<span>← Niedowaga (kup)</span>
									<span className="font-mono num text-gain">
										±{DRIFT_TOLERANCE_PP} pp
									</span>
									<span>Nadwaga (sprzedaj) →</span>
								</div>

								{summary.activeItems.map((item) => {
									const isOver = item.diffWeight > 0;
									const barPct = Math.max(
										1.5,
										(Math.abs(item.diffWeight) / summary.maxAbsDrift) * 48,
									);
									const isActive = activeCategory === item.category;
									return (
										<div
											key={item.category}
											onMouseEnter={() => setActiveCategory(item.category)}
											onMouseLeave={() => setActiveCategory(null)}
											onClick={() => toggleSelectedCategory(item.category)}
											className={cn(
												"flex flex-col gap-1 transition-opacity cursor-pointer",
												activeCategory !== null && !isActive && "opacity-40",
											)}
										>
											<div className="flex items-center justify-between text-[11px] font-medium">
												<span className="inline-flex items-center gap-1.5 min-w-0">
													<span
														className="h-2 w-2 rounded-full shrink-0"
														style={{ backgroundColor: item.color }}
													/>
													<span className="truncate text-t-text-primary">
														{item.label}
													</span>
												</span>
												<span
													className={cn(
														"font-mono num font-bold shrink-0 ml-2",
														item.isSignificant ? "text-loss" : "text-gain",
													)}
												>
													{item.diffWeight > 0 ? "+" : ""}
													{item.diffWeight.toFixed(1)} pp
												</span>
											</div>
											<div className="relative h-2 w-full rounded-full bg-t-border-subtle overflow-hidden">
												<span
													aria-hidden="true"
													className="absolute top-0 bottom-0 bg-emerald-500/10 border-x border-dashed border-emerald-500/30"
													style={{
														left: `${Math.max(0, 50 - toleranceHalfPct)}%`,
														width: `${Math.min(100, toleranceHalfPct * 2)}%`,
													}}
												/>
												<span
													aria-hidden="true"
													className="absolute left-1/2 top-0 bottom-0 w-px bg-t-text-tertiary/60 z-10"
												/>
												<div
													className={cn(
														"absolute top-0 bottom-0 rounded-full transition-all duration-500",
														item.isSignificant
															? "bg-rose-500/80"
															: "bg-emerald-500/75",
														isOver ? "left-1/2" : "right-1/2",
													)}
													style={{ width: `${barPct}%` }}
												/>
											</div>
										</div>
									);
								})}
							</div>
						)}
					</div>

					{/* Pionowa legenda-podsumowanie */}
					<ul className="relative z-10 flex flex-col gap-0.5 pt-3 border-t border-t-border-subtle">
						{summary.activeItems.map((item) => {
							const isActive = activeCategory === item.category;
							const isDimmed = activeCategory !== null && !isActive;

							return (
								<li key={item.category}>
									<button
										type="button"
										onMouseEnter={() => setActiveCategory(item.category)}
										onMouseLeave={() => setActiveCategory(null)}
										onClick={() => toggleSelectedCategory(item.category)}
										className={cn(
											"w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-[11px] transition-all cursor-pointer",
											isActive ? "bg-t-hover" : "hover:bg-t-hover/60",
											isDimmed && "opacity-45",
										)}
									>
										<span className="flex items-center gap-2 min-w-0">
											<span
												className="h-2.5 w-2.5 rounded-full shrink-0"
												style={{ backgroundColor: item.color }}
											/>
											<span className="truncate font-semibold text-t-text-primary">
												{item.label}
											</span>
										</span>
										<span className="flex items-center gap-2 font-mono num shrink-0">
											<span className="text-t-text-tertiary">
												{item.actualPct.toFixed(1)}%{" "}
												<span className="opacity-50">/</span>{" "}
												{formatWeight(item.targetWeight)}%
											</span>
											<span
												className={cn(
													"w-12 text-right font-bold",
													item.isSignificant ? "text-loss" : "text-gain",
												)}
											>
												{item.diffWeight > 0 ? "+" : ""}
												{item.diffWeight.toFixed(1)}
											</span>
										</span>
									</button>
								</li>
							);
						})}
					</ul>

					{/* Stopka bilansu */}
					<div className="relative z-10 flex items-center justify-between gap-2 pt-3 border-t border-t-border-subtle text-[11px] font-mono num">
						<span className="text-t-text-tertiary">
							Suma celów:{" "}
							<strong
								className={cn(
									"font-black",
									summary.isWeightValid
										? "text-gain"
										: "text-amber-600 dark:text-amber-400",
								)}
							>
								{formatWeight(summary.totalWeight)}%
							</strong>
						</span>
						<span className="text-t-text-tertiary">
							{extraCashPLN > 0 ? "Do dokupienia: " : "Do realokacji: "}
							<strong className="font-black text-t-text-primary">
								<AnimatedStat
									animationKey={`strat-rebal-vol-${extraCashPLN > 0 ? "cash" : "rot"}`}
									unitKey={currencySymbol}
									maskText="••• •••"
								>
									{formatCurrency(convertPLN(summary.rebalanceVolumePLN), 0)}
								</AnimatedStat>{" "}
								{currencySymbol}
							</strong>
						</span>
					</div>
				</div>

				{/* =========================================
					RIGHT: SIMULATOR + COMPACT CARDS / TABLE
				========================================= */}
				<div className="lg:col-span-7 xl:col-span-8 flex flex-col gap-3 min-w-0">
					{/* Pasek narzędzi */}
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
						<div className="flex items-center justify-between sm:justify-start gap-2.5">
							<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary whitespace-nowrap">
								Kategorie ({summary.activeItems.length})
							</span>

							<div className="flex sm:hidden items-center gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-lg border border-t-border-subtle shrink-0">
								<button
									type="button"
									onClick={() => setViewMode("cards")}
									className={cn(
										"p-1.5 rounded-md transition-all flex items-center justify-center cursor-pointer",
										viewMode === "cards"
											? "bg-t-bg-panel text-theme-primary shadow-sm"
											: "text-t-text-tertiary hover:text-t-text-primary",
									)}
									title="Widok Kafelków"
									aria-label="Widok Kafelków"
								>
									<LayoutGrid size={15} />
								</button>
								<button
									type="button"
									onClick={() => setViewMode("table")}
									className={cn(
										"p-1.5 rounded-md transition-all flex items-center justify-center cursor-pointer",
										viewMode === "table"
											? "bg-t-bg-panel text-theme-primary shadow-sm"
											: "text-t-text-tertiary hover:text-t-text-primary",
									)}
									title="Widok Tabeli"
									aria-label="Widok Tabeli"
								>
									<LayoutList size={15} />
								</button>
							</div>
						</div>

						<div className="flex items-center gap-2 w-full sm:w-auto justify-end">
							<label
								htmlFor={`rebalance-cash-${portfolioId}`}
								className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary whitespace-nowrap"
							>
								Planowana wpłata
							</label>
							<div className="relative flex-1 sm:flex-none sm:w-36">
								<Input
									id={`rebalance-cash-${portfolioId}`}
									type="number"
									inputMode="decimal"
									min={0}
									step="any"
									value={extraCashInput}
									onChange={(e) => setExtraCashInput(e.target.value)}
									placeholder="0"
									className={cn(
										"h-8 text-right font-mono num font-bold text-xs bg-t-bg-panel border-t-border focus-visible:ring-theme-primary",
										extraCashInput ? "pr-12" : "pr-8",
									)}
								/>
								{extraCashInput && (
									<button
										type="button"
										onClick={() => setExtraCashInput("")}
										aria-label="Wyczyść planowaną wpłatę"
										className="absolute right-7 top-1/2 -translate-y-1/2 text-t-text-tertiary hover:text-t-text-primary p-0.5 cursor-pointer"
									>
										<X className="w-3 h-3" />
									</button>
								)}
								<span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-t-text-tertiary font-bold">
									{currencySymbol}
								</span>
							</div>

							<div className="hidden sm:flex items-center gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-lg border border-t-border-subtle shrink-0">
								<button
									type="button"
									onClick={() => setViewMode("cards")}
									className={cn(
										"p-1.5 rounded-md transition-all flex items-center justify-center cursor-pointer",
										viewMode === "cards"
											? "bg-t-bg-panel text-theme-primary shadow-sm"
											: "text-t-text-tertiary hover:text-t-text-primary",
									)}
									title="Widok Kafelków"
									aria-label="Widok Kafelków"
								>
									<LayoutGrid size={16} />
								</button>
								<button
									type="button"
									onClick={() => setViewMode("table")}
									className={cn(
										"p-1.5 rounded-md transition-all flex items-center justify-center cursor-pointer",
										viewMode === "table"
											? "bg-t-bg-panel text-theme-primary shadow-sm"
											: "text-t-text-tertiary hover:text-t-text-primary",
									)}
									title="Widok Tabeli"
									aria-label="Widok Tabeli"
								>
									<LayoutList size={16} />
								</button>
							</div>
						</div>
					</div>

					{/* WIDOK 1: KOMPAKTOWE KAFELKI */}
					{viewMode === "cards" && (
						<div
							className={cn(
								"grid gap-3 animate-in fade-in duration-300",
								summary.activeItems.length === 1
									? "grid-cols-1"
									: "grid-cols-1 sm:grid-cols-2",
							)}
						>
							{summary.activeItems.map((item) => {
								const isActive = activeCategory === item.category;
								const actualBarPct = Math.min(
									100,
									(item.actualPct / summary.barScaleMax) * 100,
								);
								const targetMarkerPct = Math.min(
									100,
									(item.targetWeight / summary.barScaleMax) * 100,
								);
								const formattedAmount = formatCurrency(
									convertPLN(item.actualAmount),
									0,
								);
								const formattedDiff = formatCurrency(
									convertPLN(Math.abs(item.diffPLN)),
									0,
								);

								return (
									<div
										key={item.category}
										onMouseEnter={() => setActiveCategory(item.category)}
										onMouseLeave={() => setActiveCategory(null)}
										className={cn(
											"flex flex-col bg-t-bg-panel border rounded-2xl shadow-sm overflow-hidden transition-colors",
											isActive
												? "border-theme-border"
												: "border-t-border hover:border-theme-border/80",
										)}
									>
										{/* Górne pasmo */}
										<div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-t-border-subtle bg-black/5 dark:bg-white/5">
											<div className="flex items-center gap-2.5 min-w-0">
												<span
													className="h-2.5 w-2.5 rounded-full shrink-0"
													style={{ backgroundColor: item.color }}
													aria-hidden="true"
												/>
												<div className="min-w-0">
													<p className="font-bold text-sm text-t-text-primary truncate leading-tight">
														{item.label}
													</p>
													<span className="text-[10px] font-mono num font-bold text-t-text-tertiary">
														<AnimatedStat
															animationKey={`strat-card-cur-${item.category}`}
															unitKey={currencySymbol}
															maskText="••• •••"
														>
															{formattedAmount}
														</AnimatedStat>{" "}
														{currencySymbol}
													</span>
												</div>
											</div>
											<button
												type="button"
												onClick={() => handleRemoveCategory(item.category)}
												title="Usuń cel dla tej kategorii"
												aria-label={`Usuń cel dla ${item.label}`}
												className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-t-border bg-t-bg-base text-t-text-tertiary hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-500 transition-colors cursor-pointer"
											>
												<Trash2 className="h-3.5 w-3.5" />
											</button>
										</div>

										{/* Środkowe pasmo: udział + odchylenie w jednej linii nad paskiem */}
										<div className="px-3.5 py-2.5 flex flex-col gap-1.5">
											<div className="flex justify-between items-center text-[10px] font-mono num">
												<span className="font-bold text-t-text-primary">
													{item.actualPct.toFixed(1)}%{" "}
													<span className="text-t-text-tertiary font-medium">
														/ cel {formatWeight(item.targetWeight)}%
													</span>
												</span>
												<span
													className={cn(
														"font-bold",
														item.isSignificant ? "text-loss" : "text-gain",
													)}
												>
													{item.diffWeight > 0 ? "+" : ""}
													{item.diffWeight.toFixed(1)} pp
												</span>
											</div>
											<div
												className="relative h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800"
												title={`Aktualnie ${item.actualPct.toFixed(1)}% · Cel ${formatWeight(item.targetWeight)}%`}
											>
												<div
													className="h-full rounded-full transition-all duration-500"
													style={{
														width: `${actualBarPct}%`,
														backgroundColor: item.color,
													}}
												/>
												{item.targetWeight > 0 && (
													<span
														aria-hidden="true"
														className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3.5 w-0.5 rounded-full bg-t-text-primary shadow-xs"
														style={{ left: `${targetMarkerPct}%` }}
													/>
												)}
											</div>
										</div>

										{/* Dolne pasmo: edytowalny cel + akcja */}
										<div className="px-3.5 py-2.5 bg-t-bg-base/30 dark:bg-black/20 border-t border-t-border-subtle flex items-center justify-between gap-3">
											<div className="flex items-center gap-2">
												<label
													htmlFor={`card-weight-${item.category}`}
													className="text-[9px] font-bold uppercase tracking-widest text-t-text-tertiary"
												>
													Cel
												</label>
												<div className="relative w-[74px]">
													<Input
														id={`card-weight-${item.category}`}
														type="number"
														inputMode="decimal"
														min={0}
														max={100}
														step="any"
														value={
															item.targetWeight === 0 && item.actualAmount === 0
																? ""
																: item.targetWeight
														}
														placeholder="0"
														onChange={(e) =>
															handleWeightChange(item.category, e.target.value)
														}
														className="h-8 pr-6 text-center font-mono num text-xs font-bold bg-t-bg-base border-t-border focus-visible:ring-theme-primary"
													/>
													<span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-t-text-tertiary">
														%
													</span>
												</div>
											</div>

											<div className="flex flex-col items-end gap-0.5">
												{!item.needsAction ? (
													<div className="inline-flex items-center gap-1 text-t-text-tertiary">
														<CheckCircle2 className="h-3.5 w-3.5" />
														<span className="text-[10px] font-bold uppercase tracking-widest">
															Idealnie
														</span>
													</div>
												) : item.diffPLN > 0 ? (
													<>
														<span
															data-sensitive-tone="badge"
															className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-emerald-500/10 text-gain text-[9px] font-bold uppercase tracking-widest leading-none"
														>
															<ArrowUpRight className="h-2.5 w-2.5 shrink-0" />
															Kup
														</span>
														<span
															data-sensitive-tone="text"
															className="text-xs font-black font-mono num text-gain"
														>
															<AnimatedStat
																animationKey={`strat-card-act-${item.category}`}
																unitKey={currencySymbol}
																maskText="••• •••"
															>
																{formattedDiff}
															</AnimatedStat>{" "}
															<span className="text-[10px] opacity-75">
																{currencySymbol}
															</span>
														</span>
													</>
												) : (
													<>
														<span
															data-sensitive-tone="badge"
															className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-rose-500/10 text-loss text-[9px] font-bold uppercase tracking-widest leading-none"
														>
															<ArrowDownRight className="h-2.5 w-2.5 shrink-0" />
															Sprzedaj
														</span>
														<span
															data-sensitive-tone="text"
															className="text-xs font-black font-mono num text-loss"
														>
															<AnimatedStat
																animationKey={`strat-card-act-${item.category}`}
																unitKey={currencySymbol}
																maskText="••• •••"
															>
																{formattedDiff}
															</AnimatedStat>{" "}
															<span className="text-[10px] opacity-75">
																{currencySymbol}
															</span>
														</span>
													</>
												)}
											</div>
										</div>
									</div>
								);
							})}

							{/* Wypełnienie wolnego slotu przy nieparzystej liczbie kart */}
							{showAddInGridSlot && (
								<div className="flex flex-col justify-center gap-2.5 rounded-2xl border border-dashed border-t-border bg-t-bg-panel/60 p-3.5">
									<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
										Dodaj kategorię
									</span>
									<div className="flex flex-wrap gap-1.5">
										{summary.inactiveItems.map((item) => (
											<button
												key={item.category}
												type="button"
												onClick={() => handleRestoreCategory(item.category)}
												className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-t-border bg-t-bg-base text-[11px] font-semibold text-t-text-secondary hover:border-theme-border hover:text-theme-primary transition-colors cursor-pointer"
											>
												<span
													className="h-2 w-2 rounded-full shrink-0"
													style={{ backgroundColor: item.color }}
												/>
												<Plus className="w-3 h-3 shrink-0" aria-hidden="true" />
												<span>{item.label}</span>
											</button>
										))}
									</div>
								</div>
							)}
						</div>
					)}

					{/* WIDOK 2: TABELA */}
					{viewMode === "table" && (
						<div className="w-full overflow-x-auto no-scrollbar rounded-2xl border border-t-border bg-t-bg-panel animate-in fade-in duration-300">
							<Table className="min-w-[540px]">
								<TableHeader>
									<TableRow className="border-b border-t-border-subtle hover:bg-transparent">
										<TableHead className="sticky left-0 z-20 rounded-tl-2xl bg-t-bg-sticky min-w-[140px] text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary py-3.5 shadow-[4px_0_12px_-4px_rgba(0,0,0,0.1)] dark:shadow-[4px_0_12px_-4px_rgba(0,0,0,0.5)] border-none">
											Kategoria
										</TableHead>
										<TableHead className="w-36 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary text-center border-none">
											Alokacja / Cel
										</TableHead>
										<TableHead className="w-24 text-center text-[10px] font-bold uppercase tracking-widest text-theme-primary border-none">
											Cel (%)
										</TableHead>
										<TableHead className="w-20 text-right text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-none">
											Odchyl.
										</TableHead>
										<TableHead className="text-right text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary border-none pr-2">
											Akcja / Kwota
										</TableHead>
										<TableHead className="w-10 border-none px-0" />
									</TableRow>
								</TableHeader>
								<TableBody>
									{summary.activeItems.map((item, idx) => {
										const isLast = idx === summary.activeItems.length - 1;
										const isActive = activeCategory === item.category;
										const actualBarPct = Math.min(
											100,
											(item.actualPct / summary.barScaleMax) * 100,
										);
										const targetMarkerPct = Math.min(
											100,
											(item.targetWeight / summary.barScaleMax) * 100,
										);
										const formattedAmount = formatCurrency(
											convertPLN(item.actualAmount),
											0,
										);
										const formattedDiff = formatCurrency(
											convertPLN(Math.abs(item.diffPLN)),
											0,
										);

										return (
											<TableRow
												key={item.category}
												onMouseEnter={() => setActiveCategory(item.category)}
												onMouseLeave={() => setActiveCategory(null)}
												className={cn(
													"border-b border-t-border-subtle last:border-b-0 transition-colors group",
													isActive ? "bg-t-hover" : "hover:bg-t-hover",
												)}
											>
												<TableCell
													className={cn(
														"sticky left-0 z-10 py-3 bg-t-bg-sticky group-hover:bg-t-bg-sticky-hover shadow-[4px_0_12px_-4px_rgba(0,0,0,0.1)] dark:shadow-[4px_0_12px_-4px_rgba(0,0,0,0.5)] border-none transition-colors",
														isLast && "rounded-bl-2xl",
													)}
												>
													<div className="flex items-center gap-2.5 pl-1 min-w-0">
														<span
															className="h-2.5 w-2.5 rounded-full shrink-0"
															style={{ backgroundColor: item.color }}
														/>
														<div className="min-w-0">
															<span className="block font-bold text-xs md:text-sm text-t-text-primary truncate">
																{item.label}
															</span>
															<span className="text-[10px] font-mono num font-bold text-t-text-tertiary">
																<AnimatedStat
																	animationKey={`strat-tbl-cur-${item.category}`}
																	unitKey={currencySymbol}
																	maskText="••• •••"
																>
																	{formattedAmount}
																</AnimatedStat>{" "}
																{currencySymbol}
															</span>
														</div>
													</div>
												</TableCell>

												<TableCell className="border-none px-2">
													<div className="space-y-1.5">
														<div className="flex justify-center text-[10px] font-bold font-mono num text-t-text-primary">
															{item.actualPct.toFixed(1)}%
														</div>
														<div
															className="relative h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800"
															title={`Aktualnie ${item.actualPct.toFixed(1)}% · Cel ${formatWeight(item.targetWeight)}%`}
														>
															<div
																className="h-full rounded-full transition-all duration-500"
																style={{
																	width: `${actualBarPct}%`,
																	backgroundColor: item.color,
																}}
															/>
															{item.targetWeight > 0 && (
																<span
																	aria-hidden="true"
																	className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3.5 w-0.5 rounded-full bg-t-text-primary shadow-xs"
																	style={{ left: `${targetMarkerPct}%` }}
																/>
															)}
														</div>
													</div>
												</TableCell>

												<TableCell className="border-none px-1.5 text-center">
													<Input
														type="number"
														inputMode="decimal"
														min={0}
														max={100}
														step="any"
														aria-label={`Cel procentowy dla ${item.label}`}
														value={
															item.targetWeight === 0 && item.actualAmount === 0
																? ""
																: item.targetWeight
														}
														placeholder="0"
														onChange={(e) =>
															handleWeightChange(item.category, e.target.value)
														}
														className="w-16 h-8 mx-auto text-center px-1 font-mono num text-xs font-bold bg-t-bg-base border-t-border focus-visible:ring-theme-primary"
													/>
												</TableCell>

												<TableCell
													className={cn(
														"text-right border-none px-2 font-mono num text-xs font-bold whitespace-nowrap",
														item.isSignificant ? "text-loss" : "text-gain",
													)}
												>
													{item.diffWeight > 0 ? "+" : ""}
													{item.diffWeight.toFixed(1)}
													<span className="text-[9px] text-t-text-tertiary ml-0.5">
														pp
													</span>
												</TableCell>

												<TableCell className="text-right border-none pr-2">
													{!item.needsAction ? (
														<span className="inline-flex items-center gap-1 text-t-text-tertiary text-[10px] font-bold uppercase tracking-widest">
															<CheckCircle2 className="h-3.5 w-3.5" />
															OK
														</span>
													) : (
														<div className="flex flex-col items-end gap-0.5">
															<span
																data-sensitive-tone="badge"
																className={cn(
																	"inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm text-[9px] font-bold uppercase tracking-widest leading-none",
																	item.diffPLN > 0
																		? "bg-emerald-500/10 text-gain"
																		: "bg-rose-500/10 text-loss",
																)}
															>
																{item.diffPLN > 0 ? (
																	<ArrowUpRight className="h-2.5 w-2.5 shrink-0" />
																) : (
																	<ArrowDownRight className="h-2.5 w-2.5 shrink-0" />
																)}
																{item.diffPLN > 0 ? "Kup" : "Sprzedaj"}
															</span>
															<span
																data-sensitive-tone="text"
																className={cn(
																	"text-xs font-black font-mono num whitespace-nowrap",
																	item.diffPLN > 0 ? "text-gain" : "text-loss",
																)}
															>
																<AnimatedStat
																	animationKey={`strat-tbl-act-${item.category}`}
																	unitKey={currencySymbol}
																	maskText="••• •••"
																>
																	{formattedDiff}
																</AnimatedStat>{" "}
																<span className="text-[10px] opacity-75">
																	{currencySymbol}
																</span>
															</span>
														</div>
													)}
												</TableCell>

												<TableCell className="border-none px-1 pr-2 text-center">
													<button
														type="button"
														onClick={() => handleRemoveCategory(item.category)}
														title="Usuń cel dla tej kategorii"
														aria-label={`Usuń cel dla ${item.label}`}
														className="inline-flex h-7 w-7 items-center justify-center rounded-md text-t-text-tertiary hover:bg-rose-500/10 hover:text-rose-500 transition-colors cursor-pointer"
													>
														<Trash2 className="h-3.5 w-3.5" />
													</button>
												</TableCell>
											</TableRow>
										);
									})}
								</TableBody>
							</Table>
						</div>
					)}

					{/* Pasek przywracania kategorii (gdy nie siedzi już w wolnym slocie siatki) */}
					{!showAddInGridSlot && summary.inactiveItems.length > 0 && (
						<div className="flex flex-wrap items-center gap-1.5 px-1">
							<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary mr-1">
								Dodaj kategorię:
							</span>
							{summary.inactiveItems.map((item) => (
								<button
									key={item.category}
									type="button"
									onClick={() => handleRestoreCategory(item.category)}
									className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-dashed border-t-border bg-t-bg-panel text-[11px] font-semibold text-t-text-secondary hover:border-theme-border hover:text-theme-primary transition-colors cursor-pointer"
								>
									<span
										className="h-2 w-2 rounded-full shrink-0"
										style={{ backgroundColor: item.color }}
									/>
									<Plus className="w-3 h-3" aria-hidden="true" />
									<span>{item.label}</span>
								</button>
							))}
						</div>
					)}

					{/* Pasek ostrzeżenia przy sumie wag ≠ 100% */}
					<div
						className={cn(
							"grid transition-all duration-300 ease-in-out",
							!summary.isWeightValid
								? "grid-rows-[1fr] opacity-100"
								: "grid-rows-[0fr] opacity-0",
						)}
					>
						<div className="overflow-hidden">
							<div className="rounded-xl px-3.5 py-2.5 bg-amber-500/10 border border-amber-500/20 flex flex-wrap items-center justify-between gap-2 text-amber-600 dark:text-amber-400 text-xs font-semibold">
								<div className="flex items-center gap-2">
									<AlertTriangle className="w-4 h-4 shrink-0" />
									<span>
										Suma wag wynosi{" "}
										<span className="font-black font-mono num">
											{formatWeight(summary.totalWeight)}%
										</span>{" "}
										(
										{weightDelta > 0
											? `brakuje ${weightDelta}%`
											: `nadwyżka ${Math.abs(weightDelta)}%`}
										). Dostosuj cele do 100%, aby zapisać.
									</span>
								</div>
								{hasChanges && (
									<button
										type="button"
										onClick={handleReset}
										className="text-[11px] font-bold underline hover:opacity-80 cursor-pointer"
									>
										Przywróć poprzednie
									</button>
								)}
							</div>
						</div>
					</div>
				</div>
			</div>
		</SectionLayout>
	);
}
