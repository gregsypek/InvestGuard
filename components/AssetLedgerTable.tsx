"use client";

import { Area, AreaChart, ResponsiveContainer, Tooltip } from "recharts";
import { Asset, TransactionHistory } from "@prisma/client";
import { AssetWithUI, PortfolioWithAssets } from "@/lib/types";
import { CATEGORY_LABELS, COLORS, PAGE_ITEMS } from "@/lib/constants";
import {
	ChevronDown,
	ExternalLink,
	HandCoins,
	LayoutGrid,
	LayoutList,
	MoreHorizontal,
	PlusCircle,
	Scale,
	Trash2,
	TrendingUp,
	X,
} from "lucide-react";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import React, { useMemo, useState, useTransition } from "react";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import {
	adjustAssetAction,
	sellAssetAction,
} from "@/lib/actions/asset-actions";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useRouter, useSearchParams } from "next/navigation";

import { AdjustAssetModal } from "./AdjustAssetModal";
import { AssetFilterPanel } from "./shared/AssetFilterPanel";
import { AssetHistoryChart } from "./history/AssetHistoryChart";
import { AssetLogo } from "./shared/AssetLogo";
import { ChartContainer } from "./shared/ChartContainer";
import Link from "next/link";
import PaginatedBar from "./shared/PaginatedBar";
import PremiumDeleteModal from "./shared/PremiumDeleteModal";
import { Progress } from "@/components/ui/progress";
import { QuickDepositForm } from "./ui/QuickDepositForm";
import { SellAssetModal } from "./SellAssetModal";
import { calculateAssetPL } from "@/lib/calculations";
import { cn } from "@/lib/utils";
import { deleteAsset } from "@/lib/actions/portfolio.actions";
import { toast } from "sonner";
import { useChartContext } from "@/components/providers/ChartProvider";
import { useSortedAssets } from "@/lib/hooks/useSortedAssets";

interface Props {
	portfolio: PortfolioWithAssets;
	isDemo?: boolean;
	allPortfoliosWithCash: { id: string; name: string }[];
	highlightedId?: string | null;
}

type ChartPoint = { date: string; amount: number };

// Clean up verbose ETF/asset names into a compact, readable format
function formatAssetName(rawName: string) {
	let cleanName = String(rawName || "Nieznane Aktywo");
	let provider: string | null = null;

	const providers = [
		"iShares",
		"Vanguard",
		"Amundi",
		"Xtrackers",
		"Invesco",
		"Lyxor",
	];
	for (const p of providers) {
		if (cleanName.startsWith(p)) {
			provider = p;
			cleanName = cleanName.replace(p, "").trim();
			break;
		}
	}

	cleanName = cleanName
		.replace(/UCITS/g, "")
		.replace(/ETF/g, "")
		.replace(/USD/g, "")
		.replace(/EUR/g, "")
		.replace(/GBP/g, "")
		.replace(/\(Acc\)/gi, "")
		.replace(/\(Dist\)/gi, "")
		.replace(/\(PLN Hedged\)/gi, "")
		.replace(/\s+/g, " ")
		.trim();

	if (cleanName.length === 0) {
		cleanName = rawName;
	}

	return { cleanName, provider };
}

// Format signed numbers with a proper typographic minus and no "-0.00" output
function formatSignedCurrency(amount: number, decimals = 2): string {
	const threshold = decimals > 0 ? 0.5 / Math.pow(10, decimals) : 0.5;
	const normalized = Math.abs(amount) < threshold ? 0 : amount;
	const sign = normalized > 0 ? "+" : normalized < 0 ? "\u2212" : "";
	return `${sign}${formatCurrency(Math.abs(normalized), decimals)}`;
}

function formatSignedPercent(value: number): string {
	const normalized = Math.abs(value) < 0.005 ? 0 : value;
	const sign = normalized > 0 ? "+" : normalized < 0 ? "\u2212" : "";
	return `${sign}${Math.abs(normalized).toFixed(2)}%`;
}

function getAssetTransactions(
	histories: TransactionHistory[],
	asset: { id: string; ticker: string | null; category: string },
): TransactionHistory[] {
	const isAggregatedBond = asset.id === "bonds-summary-id";
	return (
		isAggregatedBond
			? histories.filter((tx) => tx.category === "BONDS")
			: histories.filter(
					(tx) => tx.ticker === asset.ticker && tx.category === asset.category,
				)
	).sort(
		(a, b) =>
			new Date(b.executedAt).getTime() - new Date(a.executedAt).getTime(),
	);
}

const AssetLedgerTable = ({
	portfolio,
	allPortfoliosWithCash,
	isDemo,
	highlightedId: highlightedIdProp,
}: Props) => {
	const router = useRouter();
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);
	const { assets } = portfolio;
	const searchParams = useSearchParams();
	const highlightedId = highlightedIdProp ?? searchParams.get("newAssetId");

	const [showFullHistory, setShowFullHistory] = useState(false);
	const [expandedAssetId, setExpandedAssetId] = useState<string | null>(null);
	const [currentPage, setCurrentPage] = useState(1);
	const [filterCategory, setFilterCategory] = useState("ALL");
	const [viewMode, setViewMode] = useState<"table" | "cards">("table");
	const [hideClosed, setHideClosed] = useState(true);
	const [sortBy, setSortBy] = useState("ACTIVITY");

	const [assetToSell, setAssetToSell] = useState<AssetWithUI | null>(null);
	const [assetToAdjust, setAssetToAdjust] = useState<AssetWithUI | null>(null);
	const [assetToDelete, setAssetToDelete] = useState<AssetWithUI | null>(null);
	const [isDepositModalOpen, setIsDepositModalOpen] = useState(false);
	const [isPending, startTransition] = useTransition();

	// Reset pagination and collapsed state whenever filters or sorting change
	const handleToggleHideClosed = () => {
		setHideClosed((prev) => !prev);
		setCurrentPage(1);
		setExpandedAssetId(null);
	};

	const handleSortChange = (nextSort: string) => {
		setSortBy(nextSort);
		setCurrentPage(1);
		setExpandedAssetId(null);
	};

	const handleCategoryChange = (nextCategory: string) => {
		setFilterCategory(nextCategory);
		setCurrentPage(1);
		setExpandedAssetId(null);
	};

	const handlePageChange: React.Dispatch<React.SetStateAction<number>> = (
		value,
	) => {
		setCurrentPage(value);
		setExpandedAssetId(null);
		setShowFullHistory(false);
	};

	const assetsWithPL = useMemo(() => {
		const standardAssets = assets.filter((a) => a.category !== "BONDS");
		const bondAssets = assets.filter((a) => a.category === "BONDS");

		let aggregatedBonds: Asset | null = null;
		if (bondAssets.length > 0) {
			aggregatedBonds = {
				id: "bonds-summary-id",
				name: "Portfel Obligacji Skarbowych",
				ticker: "OBLIGACJE",
				category: "BONDS",
				quantity: bondAssets.length,
				investedCapital: bondAssets.reduce(
					(sum, b) => sum + (b.investedCapital || 0),
					0,
				),
				currentValue: bondAssets.reduce(
					(sum, b) => sum + (b.currentValue || 0),
					0,
				),
				dailyChange: bondAssets.reduce(
					(sum, b) => sum + (b.dailyChange || 0),
					0,
				),
				targetPercentage: 55,
				portfolioId: portfolio.id,
				createdAt: new Date(),
				updatedAt: new Date(),
				isObserved: false,
				purchaseDate: new Date(),
				nominalValue: null,
				interestRate: null,
				rateType: null,
				timeHorizon: null,
				expectedRoi: null,
				maturityDate: null,
				rationale: "Podsumowanie zbiorcze obligacji",
				conviction: null,
				riskLevel: null,
			};
		}

		const combined = aggregatedBonds
			? [...standardAssets, aggregatedBonds]
			: standardAssets;

		return combined.map((asset) => {
			const { profitAmount, profitPercent } = calculateAssetPL({
				investedCapital: asset.investedCapital ?? 0,
				currentValue: asset.currentValue ?? 0,
			});
			const cleanTicker = asset.ticker ? asset.ticker.split("_")[0] : "ASSET";
			const { cleanName, provider } = formatAssetName(asset.name || "");

			const avgPrice =
				asset.quantity > 0 ? (asset.investedCapital ?? 0) / asset.quantity : 0;
			const currentPrice =
				asset.quantity > 0 ? (asset.currentValue ?? 0) / asset.quantity : 0;
			const dailyChangePct = asset.dailyChange ?? 0;

			return {
				...asset,
				profitAmount,
				profitPercent,
				cleanTicker,
				cleanName,
				provider,
				avgPrice,
				currentPrice,
				dailyChangePct,
			};
		});
	}, [assets, portfolio.id]);

	const filteredAndSortedAssets = useSortedAssets(
		assetsWithPL,
		portfolio.transactionHistories,
		hideClosed,
		sortBy,
		filterCategory,
	);

	// Clamp active page so deleting items on the last page never leaves an empty view
	const totalPages = Math.max(
		1,
		Math.ceil(filteredAndSortedAssets.length / PAGE_ITEMS),
	);
	const safePage = Math.min(currentPage, totalPages);
	const startIndex = (safePage - 1) * PAGE_ITEMS;
	const endIndex = startIndex + PAGE_ITEMS;
	const paginatedAssets = filteredAndSortedAssets.slice(startIndex, endIndex);

	const totalPortfolioValue = useMemo(
		() => assets.reduce((sum, asset) => sum + asset.currentValue, 0),
		[assets],
	);

	const handleConfirmSell = (data: {
		quantity: number;
		price: number;
		targetId: string;
		note?: string;
	}) => {
		if (!assetToSell) return;
		const formData = new FormData();
		formData.append("assetId", assetToSell.id);
		formData.append("quantity", data.quantity.toString());
		formData.append("sellPrice", data.price.toString());
		formData.append("targetPortfolioId", data.targetId);
		formData.append("executedAt", new Date().toISOString());
		if (data.note) formData.append("note", data.note);
		startTransition(async () => {
			try {
				const response = await sellAssetAction(formData);
				if (response.success) {
					toast.success(`Sprzedano ${assetToSell.ticker}!`);
					setAssetToSell(null);
					router.refresh();
				}
			} catch {
				toast.error("Błąd podczas realizacji sprzedaży");
			}
		});
	};

	const handleConfirmAdjust = async (data: {
		newQuantity: number;
		newInvestedCapital: number;
		newCurrentValue: number;
		note: string;
	}) => {
		if (!assetToAdjust) return;
		const formData = new FormData();
		formData.append("assetId", assetToAdjust.id);
		formData.append("newQuantity", data.newQuantity.toString());
		formData.append("newInvestedCapital", data.newInvestedCapital.toString());
		formData.append("newCurrentValue", data.newCurrentValue.toString());
		if (data.note) formData.append("note", data.note);

		startTransition(async () => {
			const response = await adjustAssetAction(formData);
			if (response.success) {
				toast.success(`Zaktualizowano stan dla ${assetToAdjust.cleanTicker}!`);
				setAssetToAdjust(null);
				router.refresh();
			} else {
				toast.error(response.message || "Wystąpił błąd");
			}
		});
	};

	const activeCategories = useMemo(() => {
		const uniqueCats = Array.from(
			new Set(assets.map((a) => a.category).filter(Boolean)),
		) as string[];

		return uniqueCats.map((cat) => ({
			id: cat,
			label: CATEGORY_LABELS[cat as keyof typeof CATEGORY_LABELS] || cat,
		}));
	}, [assets]);

	const renderRowActions = (asset: AssetWithUI) => {
		const isAggregatedBond = asset.id === "bonds-summary-id";
		if (isAggregatedBond) {
			if (isDemo) return null;
			return (
				<Link
					href="/bond-reports"
					className="inline-flex items-center justify-center p-1.5 rounded-md text-t-text-tertiary hover:text-theme-primary hover:bg-theme-soft transition-colors"
					title="Raport obligacji"
				>
					<ExternalLink className="w-3.5 h-3.5" />
				</Link>
			);
		}

		return (
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<button
						type="button"
						aria-label={`Akcje dla ${asset.name ?? "aktywa"}`}
						className="inline-flex items-center justify-center p-1.5 rounded-md text-t-text-tertiary hover:text-t-text-primary hover:bg-t-hover transition-colors outline-none focus-visible:ring-2 focus-visible:ring-theme-primary/40 cursor-pointer"
					>
						<MoreHorizontal className="w-4 h-4" />
					</button>
				</DropdownMenuTrigger>
				<DropdownMenuContent
					align="end"
					className="w-44 bg-t-bg-panel border-t-border text-t-text-primary"
				>
					{asset.category === "CASH" && (
						<DropdownMenuItem
							className="cursor-pointer font-medium hover:bg-t-hover focus:bg-t-hover text-emerald-600 dark:text-emerald-400"
							onClick={(e) => {
								e.stopPropagation();
								if (isDemo) return toast.error("Akcja zablokowana");
								setIsDepositModalOpen(true);
							}}
						>
							<PlusCircle className="mr-2 h-4 w-4" />
							Zasil portfel
						</DropdownMenuItem>
					)}

					<DropdownMenuItem
						className="cursor-pointer font-medium hover:bg-t-hover focus:bg-t-hover"
						disabled={asset.quantity === 0 && asset.category !== "CASH"}
						onClick={(e) => {
							e.stopPropagation();
							if (isDemo) return toast.error("Akcja zablokowana");
							setAssetToSell(asset);
						}}
					>
						<HandCoins className="mr-2 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
						{asset.category === "CASH" ? "Wypłać gotówkę" : "Sprzedaj"}
					</DropdownMenuItem>

					{asset.category !== "CASH" && (
						<DropdownMenuItem
							className="cursor-pointer font-medium hover:bg-t-hover focus:bg-t-hover"
							disabled={asset.quantity === 0}
							onClick={(e) => {
								e.stopPropagation();
								if (isDemo) return toast.error("Akcja zablokowana");
								setAssetToAdjust(asset);
							}}
						>
							<Scale className="mr-2 h-4 w-4 text-theme-primary" />
							Korekta pozycji
						</DropdownMenuItem>
					)}

					{asset.category !== "CASH" && (
						<>
							<DropdownMenuSeparator className="bg-t-border-subtle" />
							<DropdownMenuItem
								className="cursor-pointer font-medium text-rose-600 dark:text-rose-400 focus:text-rose-600 dark:focus:text-rose-400 hover:bg-rose-500/10 focus:bg-rose-500/10"
								onClick={(e) => {
									e.stopPropagation();
									if (isDemo) return toast.error("Akcja zablokowana");
									setAssetToDelete(asset);
								}}
							>
								<Trash2 className="mr-2 h-4 w-4" />
								Usuń
							</DropdownMenuItem>
						</>
					)}
				</DropdownMenuContent>
			</DropdownMenu>
		);
	};

	const renderDailyBadge = (pct: number) => {
		const toneClass =
			pct > 0
				? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
				: pct < 0
					? "bg-rose-500/10 text-rose-600 dark:text-rose-400"
					: "bg-black/[0.04] dark:bg-white/[0.05] text-t-text-tertiary";

		return (
			<span
				className={cn(
					"inline-flex items-center justify-end px-1.5 py-0.5 rounded-md text-[11px] font-semibold tabular-nums leading-none whitespace-nowrap",
					toneClass,
				)}
			>
				{formatSignedPercent(pct)}
			</span>
		);
	};

	return (
		<>
			{/* Toolbar: filters + recessed segmented view toggle matching SectionTabs */}
			<div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between mb-3 w-full">
				<div className="flex-1 w-full min-w-0 overflow-x-auto no-scrollbar">
					<AssetFilterPanel
						hideClosed={hideClosed}
						onToggleHideClosed={handleToggleHideClosed}
						sortBy={sortBy}
						onSortChange={handleSortChange}
						sortOptions={[
							{ id: "ACTIVITY", label: "Ostatnia aktywność" },
							{ id: "PROFIT", label: "Zysk" },
							{ id: "PROFIT_PCT", label: "Zysk %" },
							{ id: "CATEGORY", label: "Kategoria" },
							{ id: "ALPHA", label: "A-Z" },
							{ id: "VALUE", label: "Wartość" },
						]}
						filterCategory={filterCategory}
						onCategoryChange={handleCategoryChange}
						availableCategories={activeCategories}
					/>
				</div>

				<div
					role="group"
					aria-label="Tryb widoku rejestru"
					className="self-end sm:self-auto inline-flex items-center gap-0.5 rounded-lg border border-t-border-subtle bg-black/5 dark:bg-white/5 p-0.5 shrink-0"
				>
					<button
						type="button"
						aria-pressed={viewMode === "table"}
						onClick={() => setViewMode("table")}
						className={cn(
							"inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer",
							viewMode === "table"
								? "bg-t-bg-panel text-theme-primary shadow-sm"
								: "text-t-text-tertiary hover:text-t-text-primary",
						)}
						title="Widok tabeli"
					>
						<LayoutList className="w-3.5 h-3.5 shrink-0" />
						<span className="hidden sm:inline">Tabela</span>
					</button>
					<button
						type="button"
						aria-pressed={viewMode === "cards"}
						onClick={() => setViewMode("cards")}
						className={cn(
							"inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer",
							viewMode === "cards"
								? "bg-t-bg-panel text-theme-primary shadow-sm"
								: "text-t-text-tertiary hover:text-t-text-primary",
						)}
						title="Widok kafelków"
					>
						<LayoutGrid className="w-3.5 h-3.5 shrink-0" />
						<span className="hidden sm:inline">Kafelki</span>
					</button>
				</div>
			</div>

			{/* VIEW MODE 1: CLEAN PANEL TABLE */}
			{viewMode === "table" && (
				<div className="rounded-xl border border-t-border-subtle bg-t-bg-panel overflow-hidden animate-in fade-in duration-200">
					<div className="w-full overflow-x-auto no-scrollbar">
						<Table className="min-w-[540px] lg:min-w-[780px] xl:min-w-full">
							<TableHeader>
								<TableRow className="border-b border-t-border-subtle bg-black/[0.02] dark:bg-white/[0.02] hover:bg-black/[0.02] dark:hover:bg-white/[0.02]">
									<TableHead className="sticky left-0 z-20 bg-t-bg-sticky border-r border-t-border-subtle/70 xl:border-r-0 min-w-[170px] sm:min-w-[230px] lg:min-w-[260px] h-10 px-3 text-[10px] font-semibold uppercase tracking-wider text-t-text-tertiary">
										Aktywo
									</TableHead>
									<TableHead className="hidden lg:table-cell h-10 px-3 text-right text-[10px] font-semibold uppercase tracking-wider text-t-text-tertiary w-32">
										Cena (Akt. / Śr.)
									</TableHead>
									<TableHead className="hidden sm:table-cell h-10 px-3 text-right text-[10px] font-semibold uppercase tracking-wider text-t-text-tertiary w-24">
										24h
									</TableHead>
									<TableHead className="h-10 px-3 text-right text-[10px] font-semibold uppercase tracking-wider text-t-text-tertiary w-24 sm:w-28">
										Udział
									</TableHead>
									<TableHead className="h-10 px-3 text-right text-[10px] font-semibold uppercase tracking-wider text-t-text-tertiary w-28 sm:w-32">
										Wynik P&amp;L
									</TableHead>
									<TableHead className="h-10 px-3 text-right text-[10px] font-semibold uppercase tracking-wider text-t-text-tertiary w-32 sm:w-36">
										Wartość
									</TableHead>
									<TableHead className="h-10 w-10 px-2" />
								</TableRow>
							</TableHeader>
							<TableBody>
								{paginatedAssets.length === 0 ? (
									<TableRow className="hover:bg-transparent border-none">
										<TableCell
											colSpan={7}
											className="text-center py-14 text-sm text-t-text-tertiary font-medium"
										>
											Portfel jest pusty lub brak wyników filtrowania.
										</TableCell>
									</TableRow>
								) : (
									paginatedAssets.map((asset, index) => {
										const isLastRow = index === paginatedAssets.length - 1;
										const isAggregatedBond = asset.id === "bonds-summary-id";
										const isCash = asset.category === "CASH";
										const isClosed =
											asset.quantity === 0 && !isAggregatedBond && !isCash;

										const assetHistory = getAssetTransactions(
											portfolio.transactionHistories,
											asset,
										);

										const chartData = [...assetHistory]
											.sort(
												(a, b) =>
													new Date(a.executedAt).getTime() -
													new Date(b.executedAt).getTime(),
											)
											.reduce((acc: ChartPoint[], tx) => {
												let valueToAdd = 0;

												// Track cash and aggregated bonds by monetary value, equities by unit quantity
												if (isAggregatedBond || isCash) {
													const isNegative =
														tx.type === "SELL" ||
														((tx.type === "INTEREST" || tx.type === "UPDATE") &&
															tx.executedValue < 0);
													valueToAdd = isNegative
														? -Math.abs(convertPLN(tx.executedValue))
														: Math.abs(convertPLN(tx.executedValue));
												} else if (tx.type === "UPDATE") {
													valueToAdd = tx.quantity;
												} else {
													const isNegative = tx.type === "SELL";
													valueToAdd = isNegative
														? -Math.abs(tx.quantity)
														: Math.abs(tx.quantity);
												}

												const lastAmount =
													acc.length > 0 ? acc[acc.length - 1].amount : 0;

												acc.push({
													date: new Date(tx.executedAt).toLocaleDateString(
														"pl-PL",
													),
													amount: lastAmount + valueToAdd,
												});
												return acc;
											}, []);

										const hasHistory = assetHistory.length > 0;
										const isExpanded =
											expandedAssetId === asset.id && hasHistory;
										const isHighlighted = asset.id === highlightedId;
										const visibleHistory = showFullHistory
											? assetHistory
											: assetHistory.slice(0, 3);

										const share =
											totalPortfolioValue <= 0
												? 0
												: Math.min(
														100,
														Math.max(
															0,
															Number(
																(
																	((asset.currentValue ?? 0) /
																		totalPortfolioValue) *
																	100
																).toFixed(1),
															),
														),
													);
										const categoryColor =
											COLORS[asset.category as keyof typeof COLORS] ||
											"#64748b";

										// Pass only actual trade/deposit events so UPDATE/INTEREST never plot as SELL
										const chartTransactions = assetHistory
											.filter(
												(tx) =>
													tx.type === "BUY" ||
													tx.type === "DEPOSIT" ||
													tx.type === "SELL",
											)
											.map((tx) => ({
												date: new Date(tx.executedAt)
													.toISOString()
													.split("T")[0],
												type: (tx.type === "SELL" ? "SELL" : "BUY") as
													| "BUY"
													| "SELL",
												price:
													tx.quantity !== 0
														? Math.abs(tx.executedValue / tx.quantity)
														: 0,
											}));

										return (
											<React.Fragment key={asset.id}>
												<TableRow
													className={cn(
														"border-t-border-subtle transition-colors group",
														isLastRow && !isExpanded
															? "border-b-0"
															: "border-b",
														hasHistory && "cursor-pointer hover:bg-t-hover/60",
														isExpanded && "bg-t-hover/40",
														isHighlighted && "bg-theme-soft/50",
														isClosed && "opacity-55 grayscale",
													)}
													onClick={() => {
														if (hasHistory) {
															setExpandedAssetId(
																isExpanded ? null : (asset.id as string),
															);
															setShowFullHistory(false);
														}
													}}
												>
													{/* Asset identity with reserved chevron slot so logos stay aligned */}
													<TableCell
														className={cn(
															"sticky left-0 z-10 py-2.5 px-3 border-r border-t-border-subtle/70 xl:border-r-0 transition-colors",
															"w-[170px] sm:w-[230px] lg:w-[260px] xl:w-[310px] max-w-[310px]",
															isExpanded
																? "bg-t-bg-sticky-hover"
																: isHighlighted
																	? "bg-t-bg-sticky-hover"
																	: "bg-t-bg-sticky group-hover:bg-t-bg-sticky-hover",
														)}
													>
														<div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
															<span className="w-4 shrink-0 flex items-center justify-center">
																{hasHistory && (
																	<ChevronDown
																		className={cn(
																			"h-3.5 w-3.5 text-t-text-tertiary group-hover:text-theme-primary transition-transform duration-200",
																			isExpanded &&
																				"rotate-180 text-theme-primary",
																		)}
																	/>
																)}
															</span>

															<AssetLogo
																ticker={asset.ticker || ""}
																className="w-7 h-7 shrink-0"
															/>

															<div className="flex flex-col min-w-0 flex-1 gap-0.5">
																<span
																	className="text-[13px] font-semibold text-t-text-primary truncate leading-tight"
																	title={asset.cleanName}
																>
																	{asset.cleanName}
																</span>
																<div className="flex items-center gap-1.5 min-w-0">
																	<span
																		className="w-1.5 h-1.5 rounded-full shrink-0"
																		style={{ backgroundColor: categoryColor }}
																	/>
																	{asset.provider && (
																		<span className="hidden xl:inline text-[10px] font-medium text-t-text-tertiary truncate">
																			{asset.provider}
																		</span>
																	)}
																	<span className="text-[10px] font-semibold font-mono text-t-text-secondary uppercase tracking-wide shrink-0">
																		{asset.cleanTicker}
																	</span>
																	<span className="text-[10px] text-t-text-tertiary tabular-nums truncate">
																		{isAggregatedBond
																			? "· Zbiorczy"
																			: isCash
																				? "· Gotówka"
																				: `· ${formatCurrency(asset.quantity ?? 0, 2)} szt.`}
																	</span>
																</div>
															</div>
														</div>
													</TableCell>

													{/* Current / Average price */}
													<TableCell className="hidden lg:table-cell py-2.5 px-3 text-right tabular-nums">
														{isAggregatedBond || isCash ? (
															<span className="text-xs text-t-text-tertiary">
																—
															</span>
														) : (
															<div className="flex flex-col items-end gap-0.5">
																<span className="text-xs font-semibold text-t-text-primary whitespace-nowrap">
																	{formatCurrency(
																		convertPLN(asset.currentPrice as number),
																		2,
																	)}{" "}
																	<span className="text-[10px] font-medium text-t-text-tertiary">
																		{currencySymbol}
																	</span>
																</span>
																<span className="text-[10px] text-t-text-tertiary whitespace-nowrap">
																	Śr.{" "}
																	{formatCurrency(
																		convertPLN(asset.avgPrice as number),
																		2,
																	)}
																</span>
															</div>
														)}
													</TableCell>

													{/* 24h change */}
													<TableCell className="hidden sm:table-cell py-2.5 px-3 text-right">
														{isAggregatedBond || isCash ? (
															<span className="text-xs text-t-text-tertiary">
																—
															</span>
														) : (
															renderDailyBadge(asset.dailyChangePct as number)
														)}
													</TableCell>

													{/* Allocation share */}
													<TableCell className="py-2.5 px-3 text-right">
														<div className="flex flex-col items-end gap-1 ml-auto max-w-[92px]">
															<span className="text-xs font-semibold text-t-text-primary tabular-nums leading-none">
																{share}%
															</span>
															<Progress
																value={share}
																indicatorColor={categoryColor}
																className="h-1 bg-black/[0.07] dark:bg-white/[0.08]"
															/>
														</div>
													</TableCell>

													{/* Profit / Loss */}
													<TableCell className="py-2.5 px-3 text-right tabular-nums">
														{isClosed ? (
															<span className="inline-flex items-center px-1.5 py-0.5 rounded-md border border-t-border-subtle text-[10px] font-semibold uppercase tracking-wide text-t-text-tertiary">
																Zamknięta
															</span>
														) : (
															<div
																className={cn(
																	"flex flex-col items-end gap-0.5 whitespace-nowrap",
																	asset.profitAmount >= 0
																		? "text-emerald-600 dark:text-emerald-400"
																		: "text-rose-600 dark:text-rose-400",
																)}
															>
																<span className="text-xs font-bold leading-tight">
																	{formatSignedCurrency(
																		convertPLN(asset.profitAmount),
																	)}
																</span>
																<span className="text-[10px] font-semibold opacity-80 leading-none">
																	{formatSignedPercent(asset.profitPercent)}
																</span>
															</div>
														)}
													</TableCell>

													{/* Market value */}
													<TableCell className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
														<span className="text-[13px] font-bold text-t-text-primary">
															{asset.currentValue
																? formatCurrency(convertPLN(asset.currentValue))
																: "0,00"}
														</span>
														<span className="ml-1 text-[10px] font-semibold text-t-text-tertiary uppercase">
															{currencySymbol}
														</span>
													</TableCell>

													{/* Row actions */}
													<TableCell
														className="py-2.5 px-2 text-right"
														onClick={(e) => e.stopPropagation()}
													>
														{renderRowActions(asset)}
													</TableCell>
												</TableRow>

												{/* Unified expanded panel: capital growth + order log + technical chart */}
												{isExpanded && (
													<TableRow
														className={cn(
															"bg-t-bg-base/50 hover:bg-t-bg-base/50 border-t-border-subtle",
															isLastRow ? "border-b-0" : "border-b",
														)}
													>
														<TableCell colSpan={7} className="p-0 border-none">
															<div className="divide-y divide-t-border-subtle animate-in fade-in slide-in-from-top-1 duration-200">
																{/* Top half: compact chart + order history */}
																<div className="grid grid-cols-1 lg:grid-cols-12 gap-4 p-3.5 sm:p-5">
																	<div className="lg:col-span-4 h-44 lg:h-auto min-h-[176px] rounded-xl border border-t-border-subtle bg-t-bg-panel p-3.5 flex flex-col">
																		<p className="text-[10px] font-semibold text-t-text-tertiary uppercase tracking-wider mb-3 flex items-center gap-1.5">
																			<TrendingUp className="w-3.5 h-3.5 text-theme-primary" />
																			Wzrost kapitału
																		</p>
																		<div className="flex flex-col flex-1 w-full min-h-[120px]">
																			<ChartContainer className="flex-1 w-full">
																				<ResponsiveContainer
																					width="100%"
																					height="100%"
																				>
																					<AreaChart data={chartData}>
																						<defs>
																							<linearGradient
																								id={`colorAmount-${asset.id}`}
																								x1="0"
																								y1="0"
																								x2="0"
																								y2="1"
																							>
																								<stop
																									offset="5%"
																									stopColor={categoryColor}
																									stopOpacity={0.35}
																								/>
																								<stop
																									offset="95%"
																									stopColor={categoryColor}
																									stopOpacity={0}
																								/>
																							</linearGradient>
																						</defs>
																						<Tooltip
																							contentStyle={{
																								backgroundColor:
																									"var(--t-bg-panel)",
																								border:
																									"1px solid var(--t-border)",
																								borderRadius: "8px",
																								fontSize: "11px",
																								fontWeight: "600",
																								color: "var(--t-text-primary)",
																							}}
																							itemStyle={{
																								color: categoryColor,
																							}}
																							formatter={(value) => {
																								const num = Number(value ?? 0);
																								return isAggregatedBond ||
																									isCash
																									? [
																											`${formatCurrency(num)} ${currencySymbol}`,
																											"Wartość",
																										]
																									: [
																											`${formatCurrency(num, 4)} szt.`,
																											"Ilość",
																										];
																							}}
																						/>
																						<Area
																							type="stepAfter"
																							dataKey="amount"
																							stroke={categoryColor}
																							fillOpacity={1}
																							fill={`url(#colorAmount-${asset.id})`}
																							strokeWidth={2}
																							dot={{
																								r: 2.5,
																								fill: categoryColor,
																								stroke: "var(--t-bg-panel)",
																								strokeWidth: 1.5,
																							}}
																						/>
																					</AreaChart>
																				</ResponsiveContainer>
																			</ChartContainer>
																		</div>
																	</div>

																	<div className="lg:col-span-8 flex flex-col gap-2.5 min-w-0">
																		<div className="flex items-center justify-between gap-2 px-0.5">
																			<p className="text-[10px] font-semibold text-t-text-tertiary uppercase tracking-wider">
																				{isAggregatedBond
																					? "Historia transz obligacji"
																					: "Rejestr zleceń"}
																			</p>

																			{assetHistory.length > 3 && (
																				<label className="inline-flex items-center gap-1.5 cursor-pointer group">
																					<input
																						type="checkbox"
																						checked={showFullHistory}
																						onChange={() =>
																							setShowFullHistory(
																								!showFullHistory,
																							)
																						}
																						className="w-3 h-3 rounded border-t-border accent-current text-theme-primary"
																					/>
																					<span className="text-[10px] font-semibold text-t-text-tertiary uppercase tracking-wider group-hover:text-t-text-primary transition-colors">
																						Cała historia ({assetHistory.length}
																						)
																					</span>
																				</label>
																			)}
																		</div>

																		<div className="max-h-60 overflow-y-auto rounded-xl border border-t-border-subtle bg-t-bg-panel divide-y divide-t-border-subtle custom-scrollbar">
																			{visibleHistory.map(
																				(t: TransactionHistory) => {
																					const isBuy =
																						t.type === "BUY" ||
																						t.type === "DEPOSIT";
																					const isCorrection =
																						t.type === "UPDATE";
																					const isInterest =
																						t.type === "INTEREST";

																					return (
																						<div
																							key={t.id}
																							className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2.5 text-xs hover:bg-t-hover/40 transition-colors"
																						>
																							<div className="flex items-center gap-2.5 min-w-0">
																								<span className="text-[11px] text-t-text-tertiary font-mono tabular-nums shrink-0">
																									{new Date(
																										t.executedAt,
																									).toLocaleDateString("pl-PL")}
																								</span>
																								<span
																									className={cn(
																										"px-1.5 py-0.5 rounded-md font-semibold text-[10px] uppercase tracking-wide border whitespace-nowrap shrink-0",
																										isCorrection
																											? "bg-theme-soft text-theme-primary border-theme-border"
																											: isBuy
																												? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
																												: isInterest
																													? t.executedValue > 0
																														? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20"
																														: "bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20"
																													: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
																									)}
																								>
																									{isCorrection
																										? "Korekta"
																										: isBuy
																											? t.type === "DEPOSIT"
																												? "Wpłata"
																												: "Kupno"
																											: isInterest
																												? t.executedValue > 0
																													? "Dywidenda"
																													: "Podatek"
																												: "Sprzedaż"}
																								</span>
																								{isAggregatedBond && (
																									<span className="text-[11px] font-medium text-t-text-secondary truncate">
																										{t.assetName || "Seria"}
																									</span>
																								)}
																							</div>

																							<div className="flex items-center justify-between sm:justify-end gap-5 tabular-nums text-right">
																								<div className="flex flex-col items-end">
																									<span
																										className={cn(
																											"font-semibold text-xs",
																											isCorrection
																												? t.executedValue >= 0
																													? "text-theme-primary"
																													: "text-rose-600 dark:text-rose-400"
																												: isBuy
																													? "text-emerald-600 dark:text-emerald-400"
																													: isInterest
																														? t.executedValue >
																															0
																															? "text-purple-600 dark:text-purple-400"
																															: "text-orange-600 dark:text-orange-400"
																														: "text-rose-600 dark:text-rose-400",
																										)}
																									>
																										{isCorrection
																											? t.executedValue > 0
																												? "+"
																												: t.executedValue < 0
																													? "\u2212"
																													: ""
																											: isBuy
																												? "+"
																												: isInterest
																													? t.executedValue > 0
																														? "+"
																														: "\u2212"
																													: "\u2212"}
																										{formatCurrency(
																											convertPLN(
																												Math.abs(
																													t.executedValue,
																												),
																											),
																										)}{" "}
																										{currencySymbol}
																									</span>

																									{!isCorrection &&
																										!isInterest && (
																											<span className="text-[10px] text-t-text-tertiary">
																												@
																												{formatCurrency(
																													convertPLN(
																														t.quantity !== 0
																															? Math.abs(
																																	t.executedValue /
																																		t.quantity,
																																)
																															: 0,
																													),
																													4,
																												)}{" "}
																												{currencySymbol} / szt.
																												{t.originalCurrency &&
																													t.originalCurrency !==
																														"PLN" && (
																														<span className="ml-1 text-t-text-secondary">
																															(
																															{formatCurrency(
																																t.originalPrice ??
																																	0,
																																4,
																															)}{" "}
																															{
																																t.originalCurrency
																															}
																															)
																														</span>
																													)}
																											</span>
																										)}
																								</div>

																								{!isInterest && (
																									<span className="min-w-[78px] text-[11px] font-semibold text-t-text-secondary">
																										{isCorrection
																											? "0,0000"
																											: (isBuy
																													? "+"
																													: "\u2212") +
																												Math.abs(
																													t.quantity,
																												).toFixed(4)}
																										<span className="text-[10px] font-normal text-t-text-tertiary ml-1">
																											szt.
																										</span>
																									</span>
																								)}
																							</div>
																						</div>
																					);
																				},
																			)}

																			{!showFullHistory &&
																				assetHistory.length > 3 && (
																					<button
																						type="button"
																						onClick={(e) => {
																							e.stopPropagation();
																							setShowFullHistory(true);
																						}}
																						className="w-full py-2 text-[10px] font-semibold uppercase tracking-wider text-t-text-tertiary hover:text-theme-primary hover:bg-t-hover/40 transition-colors cursor-pointer"
																					>
																						Pokaż pozostałe (
																						{assetHistory.length - 3})
																					</button>
																				)}
																		</div>
																	</div>
																</div>

																{/* Bottom half: advanced technical chart (preserved) */}
																{asset.ticker &&
																	!isAggregatedBond &&
																	!isCash && (
																		<div className="p-3.5 sm:p-5">
																			<div className="mb-3">
																				<h4 className="text-[10px] font-semibold uppercase tracking-wider text-t-text-tertiary">
																					Analiza techniczna:{" "}
																					<span className="text-theme-primary">
																						{asset.ticker}
																					</span>
																				</h4>
																				<p className="text-xs text-t-text-tertiary mt-0.5">
																					Wykres rynkowy z naniesionymi punktami
																					wejścia i wyjścia z Twojej bazy.
																				</p>
																			</div>
																			<AssetHistoryChart
																				ticker={asset.ticker}
																				transactions={chartTransactions}
																			/>
																		</div>
																	)}
															</div>
														</TableCell>
													</TableRow>
												)}
											</React.Fragment>
										);
									})
								)}
							</TableBody>
						</Table>
					</div>

					{/* Subtle category legend anchored inside the table card footer */}
					{activeCategories.length > 0 && (
						<div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-t-border-subtle bg-black/[0.015] dark:bg-white/[0.015] px-3.5 py-2.5">
							<span className="text-[10px] font-semibold uppercase tracking-wider text-t-text-tertiary">
								Kategorie:
							</span>
							{activeCategories.map((cat) => (
								<div key={cat.id} className="flex items-center gap-1.5">
									<span
										className="w-1.5 h-1.5 rounded-full shrink-0"
										style={{
											backgroundColor:
												COLORS[cat.id as keyof typeof COLORS] || "#64748b",
										}}
									/>
									<span className="text-[10px] font-semibold text-t-text-secondary uppercase tracking-wide">
										{cat.label}
									</span>
								</div>
							))}
						</div>
					)}
				</div>
			)}

			{/* VIEW MODE 2: CLEAN RESPONSIVE GRID CARDS */}
			{viewMode === "cards" && (
				<div className="flex flex-col gap-3 w-full animate-in fade-in duration-200">
					{paginatedAssets.length === 0 && (
						<div className="rounded-xl border border-t-border-subtle bg-t-bg-panel py-14 text-center text-sm text-t-text-tertiary font-medium">
							Portfel jest pusty lub brak wyników filtrowania.
						</div>
					)}

					<div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
						{paginatedAssets.map((asset) => {
							const isAggregatedBond = asset.id === "bonds-summary-id";
							const isCash = asset.category === "CASH";
							const isClosed =
								asset.quantity === 0 && !isAggregatedBond && !isCash;
							const isHighlighted = asset.id === highlightedId;
							const hasHistory =
								getAssetTransactions(portfolio.transactionHistories, asset)
									.length > 0;
							const share =
								totalPortfolioValue <= 0
									? 0
									: Math.min(
											100,
											Math.max(
												0,
												Number(
													(
														((asset.currentValue ?? 0) / totalPortfolioValue) *
														100
													).toFixed(1),
												),
											),
										);
							const categoryColor =
								COLORS[asset.category as keyof typeof COLORS] || "#64748b";
							const lastActivity = asset.lastActivityDate
								? new Date(asset.lastActivityDate)
								: null;
							const hasValidActivityDate =
								lastActivity !== null && !Number.isNaN(lastActivity.getTime());

							return (
								<div
									key={asset.id}
									className={cn(
										"relative flex flex-col bg-t-bg-panel border rounded-xl overflow-hidden transition-colors",
										isHighlighted
											? "border-theme-border ring-1 ring-theme-border"
											: "border-t-border-subtle hover:border-t-border",
										hasHistory && "cursor-pointer",
										isClosed && "opacity-60 grayscale",
									)}
									onClick={() => {
										if (hasHistory) {
											setExpandedAssetId(
												expandedAssetId === asset.id
													? null
													: (asset.id as string),
											);
										}
									}}
								>
									{isHighlighted && (
										<span className="absolute left-2 top-2 z-10 flex h-2 w-2">
											<span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-theme-primary opacity-75" />
											<span className="relative inline-flex rounded-full h-2 w-2 bg-theme-primary" />
										</span>
									)}

									{/* Header */}
									<div className="flex justify-between items-start gap-2 px-3.5 py-3 border-b border-t-border-subtle bg-black/[0.015] dark:bg-white/[0.015]">
										<div className="flex items-center gap-2.5 min-w-0">
											<AssetLogo
												ticker={asset.ticker || ""}
												className="w-7 h-7 shrink-0"
											/>
											<div className="flex flex-col min-w-0 gap-0.5">
												<span
													className="font-semibold text-[13px] text-t-text-primary truncate leading-tight"
													title={asset.cleanName}
												>
													{asset.cleanName}
												</span>
												<div className="flex items-center gap-1.5 min-w-0">
													<span className="text-[10px] font-semibold text-t-text-secondary font-mono uppercase tracking-wide shrink-0">
														{asset.cleanTicker}
													</span>
													{hasValidActivityDate && (
														<span className="text-[10px] text-t-text-tertiary tabular-nums border-l border-t-border-subtle pl-1.5 truncate">
															{lastActivity.toLocaleDateString("pl-PL", {
																day: "2-digit",
																month: "short",
																year: "numeric",
															})}
														</span>
													)}
												</div>
											</div>
										</div>

										<div onClick={(e) => e.stopPropagation()}>
											{renderRowActions(asset)}
										</div>
									</div>

									{/* Body */}
									<div className="px-3.5 py-3 flex flex-col gap-3 flex-1">
										<div className="flex justify-between items-end gap-2">
											<div className="flex flex-col gap-0.5">
												<span className="text-[10px] font-semibold text-t-text-tertiary uppercase tracking-wider flex items-center gap-1.5">
													<span
														className="w-1.5 h-1.5 rounded-full shrink-0"
														style={{ backgroundColor: categoryColor }}
													/>
													{asset.category
														? CATEGORY_LABELS[asset.category]
														: ""}
												</span>
												<span className="text-xs font-semibold text-t-text-primary tabular-nums">
													{isAggregatedBond
														? "Zbiorczy"
														: isCash
															? "Gotówka"
															: `${formatCurrency(asset.quantity ?? 0, 4)} szt.`}
												</span>
											</div>

											{!isAggregatedBond && !isCash && (
												<div className="flex flex-col items-end gap-0.5 tabular-nums">
													<span className="text-xs font-semibold text-t-text-primary">
														{formatCurrency(
															convertPLN(asset.currentPrice as number),
															2,
														)}{" "}
														<span className="text-[10px] font-medium text-t-text-tertiary">
															{currencySymbol}
														</span>
													</span>
													<span className="text-[10px] text-t-text-tertiary">
														Śr.{" "}
														{formatCurrency(
															convertPLN(asset.avgPrice as number),
															2,
														)}
													</span>
												</div>
											)}
										</div>

										<div className="flex flex-col gap-1">
											<div className="flex justify-between items-center text-[10px] uppercase tracking-wider">
												<span className="font-semibold text-t-text-tertiary">
													Udział
												</span>
												<span className="font-semibold text-t-text-primary tabular-nums">
													{share}%
												</span>
											</div>
											<Progress
												value={share}
												indicatorColor={categoryColor}
												className="h-1 bg-black/[0.07] dark:bg-white/[0.08]"
											/>
										</div>
									</div>

									{/* Footer */}
									<div className="px-3.5 py-3 bg-black/[0.015] dark:bg-white/[0.015] border-t border-t-border-subtle flex justify-between items-end gap-2 tabular-nums">
										<div className="flex flex-col gap-1">
											{isAggregatedBond || isCash ? (
												<span className="text-[10px] text-t-text-tertiary">
													—
												</span>
											) : (
												renderDailyBadge(asset.dailyChangePct as number)
											)}

											{isClosed ? (
												<span className="text-[10px] font-semibold text-t-text-tertiary uppercase tracking-wide">
													Zamknięta
												</span>
											) : (
												<div
													className={cn(
														"text-xs font-bold",
														asset.profitAmount >= 0
															? "text-emerald-600 dark:text-emerald-400"
															: "text-rose-600 dark:text-rose-400",
													)}
												>
													{formatSignedCurrency(convertPLN(asset.profitAmount))}{" "}
													<span className="text-[10px] font-semibold opacity-80">
														({formatSignedPercent(asset.profitPercent)})
													</span>
												</div>
											)}
										</div>

										<div className="flex flex-col items-end">
											<span className="text-[10px] font-semibold text-t-text-tertiary uppercase tracking-wider mb-0.5">
												Wartość
											</span>
											<span className="text-sm font-black text-t-text-primary tracking-tight leading-none">
												{formatCurrency(convertPLN(asset.currentValue ?? 0))}
												<span className="text-[10px] font-semibold text-t-text-tertiary ml-1 uppercase">
													{currencySymbol}
												</span>
											</span>
										</div>
									</div>

									{expandedAssetId === asset.id && hasHistory && (
										<button
											type="button"
											onClick={(e) => {
												e.stopPropagation();
												setShowFullHistory(false);
												setViewMode("table");
											}}
											className="px-3.5 py-2 bg-theme-soft border-t border-theme-border text-center text-[10px] font-bold uppercase tracking-wider text-theme-primary hover:opacity-90 transition-opacity cursor-pointer"
										>
											Otwórz wykres i historię w tabeli →
										</button>
									)}
								</div>
							);
						})}
					</div>
				</div>
			)}

			<PaginatedBar
				items={filteredAndSortedAssets}
				currentPage={safePage}
				onClick={handlePageChange}
			/>

			{/* MODALS */}
			{assetToSell && (
				<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 dark:bg-t-bg-base/80 backdrop-blur-sm p-4">
					<SellAssetModal
						asset={assetToSell}
						portfoliosWithCash={allPortfoliosWithCash}
						currentPortfolioId={portfolio.id}
						onConfirm={handleConfirmSell}
						onClose={() => setAssetToSell(null)}
						isLoading={isPending}
					/>
				</div>
			)}

			{assetToAdjust && (
				<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 dark:bg-t-bg-base/80 backdrop-blur-sm p-4">
					<AdjustAssetModal
						asset={assetToAdjust}
						onConfirm={handleConfirmAdjust}
						onClose={() => setAssetToAdjust(null)}
						isLoading={isPending}
					/>
				</div>
			)}

			{assetToDelete && (
				<PremiumDeleteModal
					isOpen={!!assetToDelete}
					onClose={() => setAssetToDelete(null)}
					isDemo={isDemo}
					title="Usuwanie Aktywa"
					description={`Czy na pewno chcesz bezpowrotnie usunąć aktywo ${assetToDelete?.name}?`}
					onConfirm={async () => {
						const result = await deleteAsset(assetToDelete.id);
						if (result && result.success) {
							toast.success("Usunięto pomyślnie!");
							setAssetToDelete(null);
						} else {
							throw new Error(result?.error || "Nie można usunąć aktywa");
						}
					}}
				/>
			)}

			{isDepositModalOpen && (
				<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 dark:bg-t-bg-base/80 backdrop-blur-sm p-4">
					<div className="bg-t-bg-panel border border-t-border rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-200">
						<div className="flex items-center justify-between px-5 py-4 border-b border-t-border-subtle bg-t-bg-panel">
							<div>
								<h2 className="text-base font-black text-t-text-primary tracking-tight">
									Zasilenie gotówkowe
								</h2>
								<p className="text-[10px] text-t-text-tertiary uppercase tracking-wider font-semibold mt-0.5">
									{portfolio.name}
								</p>
							</div>
							<button
								type="button"
								onClick={() => setIsDepositModalOpen(false)}
								className="p-1.5 text-t-text-tertiary hover:text-rose-500 hover:bg-rose-500/10 rounded-full transition-colors cursor-pointer"
							>
								<X className="h-4 w-4" />
							</button>
						</div>
						<div className="p-2 sm:p-4 bg-t-bg-base/30 dark:bg-black/20">
							<QuickDepositForm portfolioId={portfolio.id} />
						</div>
					</div>
				</div>
			)}
		</>
	);
};

export default AssetLedgerTable;
