"use client";

import * as z from "zod";

import { CATEGORY_LABELS, COLORS } from "@/lib/constants";
import {
	Form,
	FormControl,
	FormField,
	FormItem,
	FormLabel,
	FormMessage,
} from "@/components/ui/form";
import {
	Info,
	Landmark,
	Loader2,
	PlusCircle,
	Recycle,
	TrendingUp,
	Wand2,
	X,
} from "lucide-react";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { useEffect, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { AddAssetSchema } from "@/lib/validations/asset";
import AddBondForm from "./AddBondForm";
import { AssetCategory } from "@/lib/types";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { SubmitButton } from "../SubmitButton";
import { Textarea } from "@/components/ui/textarea";
import { addAssetAction } from "@/lib/actions/asset-actions";
import { cn } from "@/lib/utils";
import { fetchMagicFillData } from "@/lib/actions/magic-actions";
import { toast } from "sonner";
import { zodResolver } from "@hookform/resolvers/zod";

type AddAssetFormValues = z.infer<typeof AddAssetSchema>;

interface MagicFillMeta {
	originalPrice: number;
	originalCurrency: string;
	exchangeRate: number;
}

const getTodayLocalDate = (): string => {
	const now = new Date();
	const offsetMs = now.getTimezoneOffset() * 60_000;
	return new Date(now.getTime() - offsetMs).toISOString().split("T")[0];
};

const isManualCategory = (category: string): boolean =>
	category === "REAL_ESTATE" || category === "CUSTOM";

export default function AddAssetForm({
	portfolioId,
	allowedCategories = [],
	existingAssets = [],
}: {
	portfolioId: string;
	allowedCategories?: AssetCategory[];
	existingAssets?: Array<{
		id: string;
		name: string;
		ticker: string | null;
		category: string;
	}>;
	userRole: "ADMIN" | "SUBSCRIBER" | "REGULAR";
}) {
	const searchParams = useSearchParams();
	const pathname = usePathname();
	const router = useRouter();

	const [isPending, setIsPending] = useState(false);
	const [isMagicLoading, setIsMagicLoading] = useState(false);
	const [applySpread, setApplySpread] = useState(false);
	const [spreadValue, setSpreadValue] = useState(0.5);
	const [rawMagicValue, setRawMagicValue] = useState<number | null>(null);
	const [magicMeta, setMagicMeta] = useState<MagicFillMeta | null>(null);
	// Populate after mount to avoid SSR/client midnight timezone mismatch
	const [transactionDate, setTransactionDate] = useState("");

	const filteredCategories = useMemo(
		() => allowedCategories.filter((cat) => cat !== "BONDS"),
		[allowedCategories],
	);
	const filteredExistingAssets = useMemo(
		() => existingAssets.filter((a) => a.category !== "BONDS"),
		[existingAssets],
	);

	const initialCategory = useMemo(() => {
		const catFromUrl = searchParams.get("cat");
		// Use .some() so string comparison avoids narrowing conflicts with Exclude<AssetCategory, "BONDS">
		if (catFromUrl && filteredCategories.some((cat) => cat === catFromUrl)) {
			return catFromUrl;
		}
		return filteredCategories[0] || "";
	}, [searchParams, filteredCategories]);

	const form = useForm({
		resolver: zodResolver(AddAssetSchema),
		defaultValues: {
			portfolioId,
			category: initialCategory,
			existingAssetId: "new",
			ticker:
				initialCategory === "CASH"
					? "CASH"
					: isManualCategory(initialCategory)
						? `MANUAL_${Date.now()}`
						: "",
			name: initialCategory === "CASH" ? "Gotówka" : "",
			quantity: isManualCategory(initialCategory) ? 1 : 0,
			investedCapital: 0,
			conviction: 50,
			rationale: "",
		},
	});

	const selectedCategory = useWatch({
		control: form.control,
		name: "category",
	});
	const selectedAssetId = useWatch({
		control: form.control,
		name: "existingAssetId",
	});
	const quantityValue = useWatch({
		control: form.control,
		name: "quantity",
	}) as number | string | undefined;
	const investedCapitalValue = useWatch({
		control: form.control,
		name: "investedCapital",
	}) as number | string | undefined;

	const isAddingNew = selectedAssetId === "new";
	const isCash = selectedCategory === "CASH";
	const isBooster = selectedCategory === "BOOSTER";
	const isManualAsset = isManualCategory(selectedCategory);
	const isBondOnly =
		allowedCategories.includes("BONDS") && filteredCategories.length === 0;

	const isBondSource =
		searchParams.get("source") === "bonds" ||
		searchParams.get("cat") === "BONDS";
	const viewMode =
		searchParams.get("view") === "bond" || isBondSource || isBondOnly
			? "bond"
			: "asset";

	const clearMagicFill = () => {
		setRawMagicValue(null);
		setMagicMeta(null);
	};

	useEffect(() => {
		setTransactionDate((prev) => prev || getTodayLocalDate());
	}, []);

	useEffect(() => {
		if (isCash) {
			form.setValue("investedCapital", Number(quantityValue) || 0, {
				shouldValidate: false,
			});
		}
	}, [isCash, quantityValue, form]);

	useEffect(() => {
		if (rawMagicValue !== null) {
			const finalValue = applySpread
				? rawMagicValue * (1 + spreadValue / 100)
				: rawMagicValue;
			form.setValue("investedCapital", Number(finalValue.toFixed(2)), {
				shouldValidate: true,
			});
		}
	}, [applySpread, spreadValue, rawMagicValue, form]);

	const selectExistingAsset = (assetId: string) => {
		const asset = filteredExistingAssets.find((a) => a.id === assetId);
		if (!asset) return;

		form.setValue("existingAssetId", asset.id);
		form.setValue("ticker", asset.ticker || "");
		form.setValue("name", asset.name);
		form.setValue("category", asset.category);
		form.clearErrors();
		clearMagicFill();
	};

	const handleSwitchToNew = () => {
		const currentCat = form.getValues("category");
		const fallbackCat = filteredCategories.some((cat) => cat === currentCat)
			? currentCat
			: filteredCategories[0] || "";
		// Reset leaked fields when leaving "top up existing" or invalid category (e.g. BONDS)
		if (!isAddingNew || currentCat === "BONDS" || currentCat !== fallbackCat) {
			form.reset({
				portfolioId,
				category: fallbackCat,
				existingAssetId: "new",
				ticker:
					fallbackCat === "CASH"
						? "CASH"
						: isManualCategory(fallbackCat)
							? `MANUAL_${Date.now()}`
							: "",
				name: fallbackCat === "CASH" ? "Gotówka" : "",
				quantity: isManualCategory(fallbackCat) ? 1 : 0,
				investedCapital: 0,
				conviction: 50,
				rationale: "",
			});
			clearMagicFill();
		} else {
			form.setValue("existingAssetId", "new");
		}
		router.replace(pathname, { scroll: false });
	};

	const handleSwitchToExisting = () => {
		if (filteredExistingAssets.length === 0) return;
		selectExistingAsset(filteredExistingAssets[0].id);
		router.replace(pathname, { scroll: false });
	};

	const handleCategoryChange = (nextCategory: string) => {
		const prevCategory = form.getValues("category");
		form.setValue("category", nextCategory, { shouldValidate: true });
		form.clearErrors();
		clearMagicFill();

		if (!isAddingNew) return;

		if (nextCategory === "CASH") {
			form.setValue("ticker", "CASH");
			form.setValue("name", "Gotówka");
			form.setValue("investedCapital", Number(form.getValues("quantity")) || 0);
			return;
		}

		if (isManualCategory(nextCategory)) {
			const currentTicker = String(form.getValues("ticker") || "");
			if (!currentTicker.startsWith("MANUAL_")) {
				form.setValue("ticker", `MANUAL_${Date.now()}`);
			}
			if (prevCategory === "CASH") {
				form.setValue("name", "");
				form.setValue("investedCapital", 0);
				form.setValue("quantity", 1);
			} else if (Number(form.getValues("quantity")) === 0) {
				form.setValue("quantity", 1);
			}
			return;
		}

		// Leaving CASH or manual categories: wipe auto-generated placeholders
		if (prevCategory === "CASH") {
			form.setValue("ticker", "");
			form.setValue("name", "");
			form.setValue("investedCapital", 0);
		} else if (isManualCategory(prevCategory)) {
			const currentTicker = String(form.getValues("ticker") || "");
			if (currentTicker.startsWith("MANUAL_")) {
				form.setValue("ticker", "");
			}
		}
	};

	const handleMagicFill = async () => {
		const currentTicker = String(form.getValues("ticker") || "")
			.trim()
			.toUpperCase();
		const currentQty = Number(form.getValues("quantity"));

		if (!currentTicker || !Number.isFinite(currentQty) || currentQty <= 0) {
			toast.error("Wpisz Ticker i Ilość, aby użyć kalkulatora.");
			return;
		}
		if (!transactionDate) {
			toast.error("Wybierz datę operacji.");
			return;
		}

		setIsMagicLoading(true);
		try {
			const result = await fetchMagicFillData(
				currentTicker,
				transactionDate,
				currentQty,
			);

			if (result.success && result.data) {
				setRawMagicValue(Number(result.data.investedCapitalPln));
				setMagicMeta({
					originalPrice: result.data.originalPrice,
					originalCurrency: result.data.originalCurrency,
					exchangeRate: result.data.exchangeRate,
				});
				toast.success(
					`Pobrano: ${result.data.originalPrice.toFixed(2)} ${result.data.originalCurrency} | NBP: ${result.data.exchangeRate.toFixed(4)}`,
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

	const onSubmit = async (data: AddAssetFormValues) => {
		if (!transactionDate) {
			toast.error("Wybierz datę operacji.");
			return;
		}

		setIsPending(true);
		try {
			const normalizedData = {
				...data,
				ticker:
					typeof data.ticker === "string"
						? data.ticker.trim().toUpperCase()
						: data.ticker,
				name: typeof data.name === "string" ? data.name.trim() : data.name,
			};

			const formData = new FormData();
			Object.entries(normalizedData).forEach(([key, value]) => {
				if (value !== null && value !== undefined) {
					formData.append(key, value.toString());
				}
			});

			formData.append(
				"currentValue",
				normalizedData.investedCapital.toString(),
			);
			formData.append("executedAt", transactionDate);

			const result = await addAssetAction(formData);
			if (result.success) {
				toast.success(result.message);
				form.reset({
					...normalizedData,
					existingAssetId: "new",
					ticker: isCash ? "CASH" : isManualAsset ? `MANUAL_${Date.now()}` : "",
					name: isCash ? "Gotówka" : "",
					quantity: isManualAsset ? 1 : 0,
					investedCapital: 0,
					conviction: 50,
					rationale: "",
				});
				clearMagicFill();
				router.refresh();
			} else {
				toast.error(result.message);
			}
		} catch {
			toast.error("Wystąpił błąd podczas zapisywania aktywa.");
		} finally {
			setIsPending(false);
		}
	};

	const onInvalid = () => {
		toast.error("Uzupełnij poprawnie wymagane pola formularza.");
	};

	const parsedQty = Number(quantityValue);
	const parsedCapital = Number(investedCapitalValue);
	const unitPricePln =
		!isCash &&
		!isManualAsset &&
		Number.isFinite(parsedQty) &&
		parsedQty > 0 &&
		Number.isFinite(parsedCapital) &&
		parsedCapital > 0
			? parsedCapital / parsedQty
			: null;

	const inputStyles =
		"h-11 w-full bg-black/5 dark:bg-white/5 border border-t-border-subtle hover:border-t-border focus:border-theme-primary rounded-xl px-4 text-sm font-medium text-t-text-primary transition-colors disabled:opacity-60 disabled:bg-black/[0.02] dark:disabled:bg-white/[0.02] disabled:cursor-not-allowed";
	const textareaStyles =
		"min-h-[96px] w-full bg-black/5 dark:bg-white/5 border border-t-border-subtle hover:border-t-border focus:border-theme-primary rounded-xl px-4 py-3 text-sm font-medium text-t-text-primary transition-colors resize-none";
	const labelStyles =
		"text-[10px] font-bold uppercase tracking-widest text-t-text-secondary leading-none";

	const modeBadgeText =
		viewMode === "bond"
			? "Obligacje skarbowe"
			: isAddingNew
				? "Nowa pozycja"
				: "Zwiększenie stanu";

	return (
		<div className="space-y-6 animate-in fade-in duration-300">
			{/* Top mode bar */}
			<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 border-b border-t-border-subtle">
				<div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5 p-1 w-full sm:w-fit bg-t-bg-base/50 dark:bg-black/20 rounded-xl border border-t-border-subtle">
					{!isBondOnly && (
						<button
							type="button"
							onClick={handleSwitchToNew}
							className={cn(
								"flex items-center justify-center gap-2 h-9 px-4 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer",
								viewMode === "asset" && isAddingNew
									? "bg-t-bg-panel shadow-sm text-t-text-primary border border-t-border"
									: "text-t-text-tertiary border border-transparent hover:text-t-text-primary",
							)}
						>
							<PlusCircle size={14} /> Nowe aktywo
						</button>
					)}
					{filteredExistingAssets.length > 0 && (
						<button
							type="button"
							onClick={handleSwitchToExisting}
							className={cn(
								"flex items-center justify-center gap-2 h-9 px-4 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer",
								viewMode === "asset" && !isAddingNew
									? "bg-t-bg-panel shadow-sm text-t-text-primary border border-t-border"
									: "text-t-text-tertiary border border-transparent hover:text-t-text-primary",
							)}
						>
							<Recycle size={14} />
							<span>Dokup istniejące</span>
							<span className="px-1.5 py-0.5 rounded-md bg-black/5 dark:bg-white/10 text-[10px] font-black tabular-nums">
								{filteredExistingAssets.length}
							</span>
						</button>
					)}
					{allowedCategories.includes("BONDS") && (
						<button
							type="button"
							onClick={() =>
								router.replace(`${pathname}?view=bond`, { scroll: false })
							}
							className={cn(
								"flex items-center justify-center gap-2 h-9 px-4 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer",
								viewMode === "bond"
									? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 shadow-sm"
									: "text-t-text-tertiary border border-transparent hover:text-emerald-500",
							)}
						>
							<Landmark className="h-4 w-4" /> Dodaj obligację
						</button>
					)}
				</div>

				<span className="hidden sm:inline-flex items-center px-3 py-1 rounded-full bg-black/5 dark:bg-white/5 border border-t-border-subtle text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
					{modeBadgeText}
				</span>
			</div>

			{viewMode === "bond" ? (
				<div className="animate-in slide-in-from-bottom-2 duration-300">
					<AddBondForm portfolioId={portfolioId} />
				</div>
			) : (
				<Form {...form}>
					<form
						onSubmit={form.handleSubmit(onSubmit, onInvalid)}
						className="space-y-6"
					>
						{/* Contextual helper when adding cash */}
						{isCash && (
							<div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-blue-500/5 border border-blue-500/20 text-xs text-t-text-secondary">
								<Info className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
								<p className="leading-relaxed">
									W trybie gotówkowym ticker, nazwa i wkład własny są
									uzupełniane automatycznie na podstawie wpisanej kwoty w PLN.
								</p>
							</div>
						)}

						<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-5 items-start">
							{/* Existing asset selector when topping up */}
							{!isAddingNew && (
								<FormField
									control={form.control}
									name="existingAssetId"
									render={({ field }) => (
										<FormItem className="flex flex-col gap-2 col-span-1 md:col-span-2 lg:col-span-3 space-y-0">
											<FormLabel className={labelStyles}>
												Zasoby w portfelu
											</FormLabel>
											<Select
												onValueChange={selectExistingAsset}
												value={field.value}
											>
												<FormControl>
													<SelectTrigger className={inputStyles}>
														<SelectValue placeholder="Wybierz aktywo do powiększenia..." />
													</SelectTrigger>
												</FormControl>
												<SelectContent className="bg-t-bg-panel border border-t-border shadow-xl">
													{filteredExistingAssets.map((asset) => (
														<SelectItem key={asset.id} value={asset.id}>
															<div className="flex items-center gap-3">
																<span
																	className="h-2 w-2 rounded-full shrink-0"
																	style={{
																		backgroundColor:
																			COLORS[
																				asset.category as keyof typeof COLORS
																			] || COLORS.UNKNOWN,
																	}}
																/>
																<div className="flex flex-col items-start leading-tight">
																	<span className="text-xs font-bold text-t-text-primary">
																		{asset.name}{" "}
																		{asset.ticker &&
																			!asset.ticker.startsWith("MANUAL_") &&
																			`(${asset.ticker.split("_")[0]})`}
																	</span>
																	<span className="text-[9px] uppercase tracking-widest text-t-text-tertiary mt-0.5">
																		{CATEGORY_LABELS[
																			asset.category as keyof typeof CATEGORY_LABELS
																		] || asset.category}
																	</span>
																</div>
															</div>
														</SelectItem>
													))}
												</SelectContent>
											</Select>
											<FormMessage className="text-[11px] font-medium text-rose-500" />
										</FormItem>
									)}
								/>
							)}

							{/* Row 1: Category / Ticker / Name */}
							<FormField
								control={form.control}
								name="category"
								render={({ field }) => (
									<FormItem className="flex flex-col gap-2 col-span-1 space-y-0">
										<FormLabel className={labelStyles}>Kategoria</FormLabel>
										<Select
											onValueChange={handleCategoryChange}
											value={field.value}
											disabled={!isAddingNew || filteredCategories.length === 1}
										>
											<FormControl>
												<SelectTrigger className={inputStyles}>
													<SelectValue placeholder="Wybierz typ..." />
												</SelectTrigger>
											</FormControl>
											<SelectContent className="bg-t-bg-panel border border-t-border shadow-xl">
												{filteredCategories.map((cat) => (
													<SelectItem key={cat} value={cat}>
														<div className="flex items-center gap-2">
															<span
																className="h-2 w-2 rounded-full shrink-0"
																style={{
																	backgroundColor:
																		COLORS[cat as keyof typeof COLORS] ||
																		COLORS.UNKNOWN,
																}}
															/>
															<span className="text-xs font-bold text-t-text-secondary uppercase tracking-wider">
																{CATEGORY_LABELS[
																	cat as keyof typeof CATEGORY_LABELS
																] || cat}
															</span>
														</div>
													</SelectItem>
												))}
											</SelectContent>
										</Select>
										<FormMessage className="text-[11px] font-medium text-rose-500" />
									</FormItem>
								)}
							/>

							{!isManualAsset && (
								<FormField
									control={form.control}
									name="ticker"
									render={({ field }) => (
										<FormItem className="flex flex-col gap-2 col-span-1 space-y-0">
											<FormLabel className={labelStyles}>Ticker</FormLabel>
											<FormControl>
												<Input
													{...field}
													disabled={isCash || !isAddingNew}
													onChange={(e) => {
														field.onChange(e.target.value);
														if (rawMagicValue !== null) clearMagicFill();
													}}
													className={cn(inputStyles, "uppercase font-mono")}
													placeholder="np. AAPL"
												/>
											</FormControl>
											<FormMessage className="text-[11px] font-medium text-rose-500" />
										</FormItem>
									)}
								/>
							)}

							<FormField
								control={form.control}
								name="name"
								render={({ field }) => (
									<FormItem
										className={cn(
											"flex flex-col gap-2 col-span-1 space-y-0",
											isManualAsset && "lg:col-span-2",
										)}
									>
										<FormLabel className={labelStyles}>
											{isManualAsset
												? "Nazwa (np. Rolex, Mieszkanie)"
												: "Nazwa"}
										</FormLabel>
										<FormControl>
											<Input
												{...field}
												disabled={isCash || !isAddingNew}
												className={inputStyles}
												placeholder={
													isManualAsset
														? "Wpisz nazwę własną..."
														: "Pełna nazwa aktywa"
												}
											/>
										</FormControl>
										<FormMessage className="text-[11px] font-medium text-rose-500" />
									</FormItem>
								)}
							/>

							{/* Row 2: Quantity / Capital / Date */}
							<FormField
								control={form.control}
								name="quantity"
								render={({ field }) => (
									<FormItem className="flex flex-col gap-2 col-span-1 space-y-0">
										<FormLabel className={labelStyles}>
											{isCash
												? "Kwota"
												: isManualAsset
													? "Ilość"
													: "Liczba jednostek"}
										</FormLabel>
										<FormControl>
											<div className="relative">
												<Input
													type="number"
													step="any"
													min="0"
													{...field}
													value={(field.value ?? "") as string | number}
													onChange={(e) => {
														field.onChange(e.target.value);
														if (rawMagicValue !== null) clearMagicFill();
													}}
													className={cn(
														inputStyles,
														"pr-14 font-mono tabular-nums",
													)}
												/>
												<span className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary pointer-events-none">
													{isCash ? "PLN" : "SZT"}
												</span>
											</div>
										</FormControl>
										<FormMessage className="text-[11px] font-medium text-rose-500" />
									</FormItem>
								)}
							/>

							<FormField
								control={form.control}
								name="investedCapital"
								render={({ field }) => (
									<FormItem className="flex flex-col gap-2 col-span-1 space-y-0">
										<FormLabel className={labelStyles}>
											{isManualAsset ? "Wartość początkowa" : "Wkład własny"}
										</FormLabel>
										<FormControl>
											<div className="relative">
												<Input
													type="number"
													step="any"
													min="0"
													{...field}
													value={(field.value ?? "") as string | number}
													onChange={(e) => {
														field.onChange(e.target.value);
														// Manual edit clears cached FX calculation so toggling spread cannot overwrite it
														if (rawMagicValue !== null) clearMagicFill();
													}}
													disabled={isCash}
													className={cn(
														inputStyles,
														"pr-14 font-mono tabular-nums",
													)}
												/>
												<span className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary pointer-events-none">
													PLN
												</span>
											</div>
										</FormControl>
										<FormMessage className="text-[11px] font-medium text-rose-500" />
									</FormItem>
								)}
							/>

							<div className="flex flex-col gap-2 col-span-1">
								<label htmlFor="asset-tx-date" className={labelStyles}>
									Data operacji
								</label>
								<Input
									id="asset-tx-date"
									type="date"
									value={transactionDate}
									onChange={(e) => {
										setTransactionDate(e.target.value);
										if (rawMagicValue !== null) clearMagicFill();
									}}
									className={cn(
										inputStyles,
										"font-mono tabular-nums text-t-text-primary",
									)}
								/>
							</div>
						</div>

						{/* Live calculation chips (unit price & fetched FX metadata) */}
						{(unitPricePln !== null || magicMeta !== null) && (
							<div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
								{unitPricePln !== null && (
									<span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/[0.04] dark:bg-white/[0.04] border border-t-border-subtle text-t-text-secondary tabular-nums">
										<span className="text-[9px] font-bold uppercase tracking-widest text-t-text-tertiary">
											Cena jedn.:
										</span>
										<strong className="font-mono text-t-text-primary">
											{unitPricePln.toLocaleString("pl-PL", {
												minimumFractionDigits: 2,
												maximumFractionDigits: 2,
											})}{" "}
											PLN
										</strong>
									</span>
								)}
								{magicMeta && (
									<span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-theme-primary/10 border border-theme-border text-t-text-primary tabular-nums">
										<span className="font-mono font-bold">
											{magicMeta.originalPrice.toFixed(2)}{" "}
											{magicMeta.originalCurrency}
										</span>
										<span className="text-t-text-tertiary">·</span>
										<span className="text-t-text-secondary font-mono">
											NBP {magicMeta.exchangeRate.toFixed(4)}
										</span>
										<button
											type="button"
											onClick={clearMagicFill}
											className="ml-0.5 p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 text-t-text-tertiary hover:text-t-text-primary transition-colors cursor-pointer"
											title="Wyczyść zapisany przelicznik"
										>
											<X className="w-3 h-3" />
										</button>
									</span>
								)}
							</div>
						)}

						{/* Booster thesis section */}
						{isBooster && (
							<div className="grid grid-cols-1 md:grid-cols-2 gap-5 md:gap-7 p-4 sm:p-6 bg-rose-500/5 rounded-2xl border border-rose-500/20 animate-in slide-in-from-top-2 duration-300 shadow-inner">
								<div className="md:col-span-2 flex items-center gap-2 border-b border-rose-500/20 pb-3">
									<TrendingUp className="h-5 w-5 text-rose-500 shrink-0" />
									<h3 className="text-xs sm:text-sm font-black uppercase tracking-widest text-rose-500">
										Analiza tezy inwestycyjnej (Booster)
									</h3>
								</div>

								<FormField
									control={form.control}
									name="conviction"
									render={({ field }) => {
										const val = Number(field.value ?? 50);
										const label =
											val < 35 ? "Niskie" : val < 70 ? "Średnie" : "Wysokie";
										return (
											<FormItem className="flex flex-col gap-3 space-y-0">
												<FormLabel className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary flex items-center justify-between">
													<span>Przekonanie</span>
													<span className="text-rose-500 font-black tabular-nums">
														{val}% · {label}
													</span>
												</FormLabel>
												<FormControl>
													<Slider
														min={1}
														max={100}
														step={1}
														value={[val]}
														onValueChange={(vals) => field.onChange(vals[0])}
														className="py-3"
													/>
												</FormControl>
												<div className="flex justify-between text-[9px] font-bold uppercase tracking-widest text-t-text-tertiary">
													<span>Spekulacja</span>
													<span>Średnie</span>
													<span>Wysoka pewność</span>
												</div>
												<FormMessage className="text-[11px] font-medium text-rose-500" />
											</FormItem>
										);
									}}
								/>

								<FormField
									control={form.control}
									name="rationale"
									render={({ field }) => (
										<FormItem className="flex flex-col gap-2 space-y-0">
											<FormLabel className={labelStyles}>
												Uzasadnienie
											</FormLabel>
											<FormControl>
												<Textarea
													{...field}
													value={field.value || ""}
													className={textareaStyles}
													placeholder="Dlaczego ta spółka podbije Twój wynik? Wpisz krótką notatkę..."
												/>
											</FormControl>
											<FormMessage className="text-[11px] font-medium text-rose-500" />
										</FormItem>
									)}
								/>
							</div>
						)}

						{/* Unified footer bar: FX calculator controls on the left, submit on the right */}
						<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-5 border-t border-t-border-subtle">
							{!isCash && !isManualAsset ? (
								<div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 p-2 bg-black/[0.03] dark:bg-white/[0.03] rounded-xl border border-t-border-subtle">
									<label className="flex items-center gap-2 px-2 py-1 cursor-pointer text-[10px] font-bold uppercase tracking-widest text-t-text-secondary hover:text-t-text-primary transition-colors">
										<input
											type="checkbox"
											checked={applySpread}
											onChange={(e) => setApplySpread(e.target.checked)}
											className="rounded border-t-border bg-t-bg-panel w-4 h-4 cursor-pointer accent-theme-primary"
										/>
										Dolicz spread
									</label>

									{applySpread && (
										<div className="flex items-center gap-1.5 px-2 sm:px-0 animate-in slide-in-from-left-2 fade-in duration-200">
											<Input
												type="number"
												step="0.1"
												min="0"
												value={spreadValue}
												onChange={(e) => {
													const next = Number(e.target.value);
													setSpreadValue(
														Number.isFinite(next) ? Math.max(0, next) : 0,
													);
												}}
												className="w-full sm:w-16 h-8 text-xs text-center font-mono tabular-nums bg-black/5 dark:bg-white/5 border-t-border text-t-text-primary focus:border-theme-primary rounded-lg"
											/>
											<span className="text-[10px] font-black text-t-text-tertiary">
												%
											</span>
										</div>
									)}

									<div className="hidden sm:block w-px h-5 bg-t-border-subtle" />

									<button
										type="button"
										onClick={handleMagicFill}
										disabled={isMagicLoading}
										className="flex items-center justify-center gap-2 px-3.5 h-9 text-[10px] font-bold uppercase tracking-widest text-theme-primary bg-theme-primary/10 hover:bg-theme-primary/20 border border-theme-border rounded-lg transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
									>
										{isMagicLoading ? (
											<Loader2 className="w-3.5 h-3.5 animate-spin" />
										) : (
											<Wand2 className="w-3.5 h-3.5" />
										)}
										Auto-Kalkulator
									</button>
								</div>
							) : (
								<div className="hidden sm:block" />
							)}

							<SubmitButton
								label={
									isCash
										? "Zaksięguj"
										: isAddingNew
											? "Zapisz aktywo"
											: "Dokup pozycję"
								}
								isLoading={isPending}
								disabled={isPending || !(Number(quantityValue) > 0)}
								className="w-full sm:w-auto sm:min-w-[200px] h-11 rounded-xl shadow-md font-bold uppercase tracking-widest text-[10px]"
							/>
						</div>
					</form>
				</Form>
			)}
		</div>
	);
}
