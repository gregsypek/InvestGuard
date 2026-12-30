"use client";

import * as z from "zod";

import { CATEGORY_LABELS, COLORS } from "@/lib/constants";
import {
	Form,
	FormControl,
	FormField,
	FormItem,
	FormLabel,
} from "@/components/ui/form";
import {
	Landmark,
	Loader2,
	PlusCircle,
	Recycle,
	TrendingUp,
	Wand2,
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

const getTodayLocalDate = (): string => {
	const now = new Date();
	const offsetMs = now.getTimezoneOffset() * 60_000;
	return new Date(now.getTime() - offsetMs).toISOString().split("T")[0];
};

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
	const [transactionDate, setTransactionDate] = useState(getTodayLocalDate);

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
		if (
			catFromUrl &&
			allowedCategories.includes(catFromUrl as keyof typeof CATEGORY_LABELS)
		)
			return catFromUrl;
		if (filteredCategories.length === 1) return filteredCategories[0];
		return filteredCategories[0] || "";
	}, [searchParams, allowedCategories, filteredCategories]);

	const form = useForm({
		resolver: zodResolver(AddAssetSchema),
		defaultValues: {
			portfolioId,
			category: initialCategory,
			existingAssetId: "new",
			ticker: initialCategory === "CASH" ? "CASH" : "",
			name: initialCategory === "CASH" ? "Gotówka" : "",
			quantity: 0,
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

	const isAddingNew = selectedAssetId === "new";
	const isCash = selectedCategory === "CASH";
	const isBooster = selectedCategory === "BOOSTER";
	const isManualAsset =
		selectedCategory === "REAL_ESTATE" || selectedCategory === "CUSTOM";
	const isBondOnly =
		allowedCategories.includes("BONDS") && filteredCategories.length === 0;

	const isBondSource =
		searchParams.get("source") === "bonds" ||
		searchParams.get("cat") === "BONDS";
	const viewMode =
		searchParams.get("view") === "bond" || isBondSource || isBondOnly
			? "bond"
			: "asset";

	useEffect(() => {
		if (isCash) {
			form.setValue("ticker", "CASH");
			form.setValue("name", "Gotówka");
			form.setValue("investedCapital", Number(quantityValue) || 0);
		}
	}, [isCash, quantityValue, form]);

	useEffect(() => {
		if (isManualAsset && isAddingNew) {
			const currentTicker = form.getValues("ticker");
			if (!currentTicker || !currentTicker.startsWith("MANUAL_")) {
				form.setValue("ticker", `MANUAL_${Date.now()}`);
			}
			if (Number(form.getValues("quantity")) === 0) {
				form.setValue("quantity", 1);
			}
		}
	}, [isManualAsset, isAddingNew, form]);

	useEffect(() => {
		if (selectedAssetId !== "new") {
			const asset = existingAssets.find((a) => a.id === selectedAssetId);
			if (asset) {
				form.setValue("ticker", asset.ticker || "");
				form.setValue("name", asset.name);
				form.setValue("category", asset.category);
			}
		}
	}, [selectedAssetId, existingAssets, form]);

	useEffect(() => {
		if (rawMagicValue !== null) {
			const finalValue = applySpread
				? rawMagicValue * (1 + spreadValue / 100)
				: rawMagicValue;
			form.setValue("investedCapital", Number(finalValue.toFixed(2)));
		}
	}, [applySpread, spreadValue, rawMagicValue, form]);

	const handleMagicFill = async () => {
		const currentTicker = form.getValues("ticker");
		const currentQty = Number(form.getValues("quantity"));

		if (!currentTicker || currentQty <= 0) {
			toast.error("Wpisz Ticker i Ilość, aby użyć kalkulatora.");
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
		setIsPending(true);
		const formData = new FormData();
		Object.entries(data).forEach(([key, value]) => {
			if (value !== null && value !== undefined)
				formData.append(key, value.toString());
		});

		formData.append("currentValue", data.investedCapital.toString());
		formData.append("executedAt", transactionDate);

		const result = await addAssetAction(formData);
		if (result.success) {
			toast.success(result.message);
			form.reset({
				...data,
				existingAssetId: "new",
				ticker: isCash ? "CASH" : isManualAsset ? `MANUAL_${Date.now()}` : "",
				name: isCash ? "Gotówka" : "",
				quantity: isManualAsset ? 1 : 0,
				investedCapital: 0,
				conviction: 50,
				rationale: "",
			});
			setRawMagicValue(null);
			router.refresh();
		} else {
			toast.error(result.message);
		}
		setIsPending(false);
	};

	const inputStyles =
		"h-11 w-full bg-black/5 dark:bg-white/5 border border-t-border-subtle hover:border-t-border focus:border-theme-primary rounded-xl px-4 text-sm font-medium text-t-text-primary transition-colors disabled:opacity-50 disabled:cursor-not-allowed";

	return (
		<div className="space-y-6 animate-in fade-in duration-300">
			{/* Segmented mode switcher */}
			<div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5 p-1 w-full sm:w-fit bg-t-bg-base/50 dark:bg-black/20 rounded-xl border border-t-border-subtle">
				{!isBondOnly && (
					<button
						type="button"
						onClick={() => {
							router.replace(pathname, { scroll: false });
							form.setValue("existingAssetId", "new");
						}}
						className={cn(
							"flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer",
							viewMode === "asset" && isAddingNew
								? "bg-t-bg-panel shadow-sm text-t-text-primary border border-t-border"
								: "text-t-text-tertiary border border-transparent hover:text-t-text-primary",
						)}
					>
						<PlusCircle size={14} /> Nowe Aktywo
					</button>
				)}
				{filteredExistingAssets.length > 0 && (
					<button
						type="button"
						onClick={() => {
							router.replace(pathname, { scroll: false });
							form.setValue("existingAssetId", filteredExistingAssets[0].id);
						}}
						className={cn(
							"flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer",
							viewMode === "asset" && !isAddingNew
								? "bg-t-bg-panel shadow-sm text-t-text-primary border border-t-border"
								: "text-t-text-tertiary border border-transparent hover:text-t-text-primary",
						)}
					>
						<Recycle size={14} /> Dokup istniejące
					</button>
				)}
				{allowedCategories.includes("BONDS") && (
					<button
						type="button"
						onClick={() =>
							router.replace(`${pathname}?view=bond`, { scroll: false })
						}
						className={cn(
							"flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer",
							viewMode === "bond"
								? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
								: "text-t-text-tertiary border border-transparent hover:text-emerald-500",
						)}
					>
						<Landmark className="h-4 w-4" /> Dodaj Obligację
					</button>
				)}
			</div>

			{viewMode === "bond" ? (
				<div className="animate-in slide-in-from-bottom-2 duration-300">
					<AddBondForm portfolioId={portfolioId} />
				</div>
			) : (
				<Form {...form}>
					<form onSubmit={form.handleSubmit(onSubmit)}>
						<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-5 items-end">
							{/* Existing asset selector when topping up */}
							{!isAddingNew && (
								<FormField
									control={form.control}
									name="existingAssetId"
									render={({ field }) => (
										<FormItem className="flex flex-col col-span-1 md:col-span-2 lg:col-span-3">
											<FormLabel className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
												Zasoby w portfelu
											</FormLabel>
											<Select
												onValueChange={field.onChange}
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
																<div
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
										</FormItem>
									)}
								/>
							)}

							{/* Row 1: Category / Ticker / Name */}
							<FormField
								control={form.control}
								name="category"
								render={({ field }) => (
									<FormItem className="flex flex-col col-span-1">
										<FormLabel className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
											Kategoria
										</FormLabel>
										<Select
											onValueChange={field.onChange}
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
															<div
																className="h-2 w-2 rounded-full"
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
									</FormItem>
								)}
							/>

							{!isManualAsset && (
								<FormField
									control={form.control}
									name="ticker"
									render={({ field }) => (
										<FormItem className="col-span-1">
											<FormLabel className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
												Ticker
											</FormLabel>
											<FormControl>
												<Input
													{...field}
													disabled={isCash || !isAddingNew}
													className={cn(inputStyles, "uppercase font-mono")}
													placeholder="np. AAPL"
												/>
											</FormControl>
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
											"col-span-1",
											isManualAsset && "lg:col-span-2",
										)}
									>
										<FormLabel className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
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
									</FormItem>
								)}
							/>

							{/* Row 2: Quantity / Capital / Operation Date (balanced 3-column grid) */}
							<FormField
								control={form.control}
								name="quantity"
								render={({ field }) => (
									<FormItem className="col-span-1">
										<FormLabel className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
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
													{...field}
													value={(field.value ?? "") as string | number}
													onChange={(e) => field.onChange(e.target.value)}
													className={cn(inputStyles, "pr-12 font-mono")}
												/>
												<span className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary pointer-events-none">
													{isCash ? "PLN" : "SZT"}
												</span>
											</div>
										</FormControl>
									</FormItem>
								)}
							/>

							<FormField
								control={form.control}
								name="investedCapital"
								render={({ field }) => (
									<FormItem className="col-span-1">
										<FormLabel className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
											{isManualAsset ? "Wartość początkowa" : "Wkład własny"}
										</FormLabel>
										<FormControl>
											<div className="relative">
												<Input
													type="number"
													step="any"
													{...field}
													value={(field.value ?? "") as string | number}
													onChange={(e) => field.onChange(e.target.value)}
													disabled={isCash}
													className={cn(inputStyles, "pr-12 font-mono")}
												/>
												<span className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary pointer-events-none">
													PLN
												</span>
											</div>
										</FormControl>
									</FormItem>
								)}
							/>

							<div className="space-y-2 col-span-1">
								<label className="block text-[10px] font-bold uppercase tracking-widest text-t-text-secondary leading-none">
									Data operacji
								</label>
								<Input
									type="date"
									value={transactionDate}
									onChange={(e) => setTransactionDate(e.target.value)}
									className={cn(inputStyles, "font-mono text-t-text-primary")}
								/>
							</div>

							{/* Unified footer bar: FX calculator controls on the left, submit on the right */}
							<div className="col-span-1 md:col-span-2 lg:col-span-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 mt-1 border-t border-t-border-subtle">
								{!isCash && !isManualAsset ? (
									<div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 p-2 bg-black/[0.03] dark:bg-white/[0.03] rounded-xl border border-t-border-subtle">
										<label className="flex items-center gap-2 px-2 cursor-pointer text-[10px] font-bold uppercase tracking-widest text-t-text-secondary hover:text-t-text-primary transition-colors">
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
													value={spreadValue}
													onChange={(e) =>
														setSpreadValue(Number(e.target.value))
													}
													className="w-full sm:w-16 h-8 text-xs text-center font-mono bg-black/5 dark:bg-white/5 border-t-border text-t-text-primary focus:border-theme-primary rounded-lg"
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
											className="flex items-center justify-center gap-2 px-3.5 py-2 text-[10px] font-bold uppercase tracking-widest text-theme-primary bg-theme-primary/10 hover:bg-theme-primary/20 border border-theme-border rounded-lg transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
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
												? "Zapisz Aktywo"
												: "Dokup Pozycję"
									}
									isLoading={isPending}
									disabled={!(Number(quantityValue) > 0)}
									className="w-full sm:w-auto sm:min-w-[200px] h-11 rounded-xl shadow-md font-bold uppercase tracking-widest text-[10px]"
								/>
							</div>

							{/* Booster thesis section */}
							{isBooster && (
								<div className="col-span-1 md:col-span-2 lg:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8 card-padding mt-2 bg-rose-500/5 rounded-2xl border border-rose-500/20 animate-in slide-in-from-top duration-500 shadow-inner">
									<div className="md:col-span-2 flex items-center gap-2 mb-1 border-b border-rose-500/20 pb-3">
										<TrendingUp className="h-5 w-5 text-rose-500" />
										<h3 className="text-sm font-black uppercase tracking-widest text-rose-500">
											Analiza Tezy Inwestycyjnej (Booster)
										</h3>
									</div>

									<FormField
										control={form.control}
										name="conviction"
										render={({ field }) => (
											<FormItem className="space-y-4">
												<FormLabel className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary flex justify-between">
													<span>Przekonanie</span>
													<span className="text-rose-500">{field.value}%</span>
												</FormLabel>
												<FormControl>
													<Slider
														min={1}
														max={100}
														step={1}
														value={[field.value || 50]}
														onValueChange={(vals) => field.onChange(vals[0])}
														className="py-4"
													/>
												</FormControl>
											</FormItem>
										)}
									/>

									<FormField
										control={form.control}
										name="rationale"
										render={({ field }) => (
											<FormItem className="space-y-2">
												<FormLabel className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
													Uzasadnienie
												</FormLabel>
												<FormControl>
													<Textarea
														{...field}
														value={field.value || ""}
														className={cn(inputStyles, "h-24 resize-none py-3")}
														placeholder="Dlaczego ta spółka podbije Twój wynik? Wpisz krótką notatkę..."
													/>
												</FormControl>
											</FormItem>
										)}
									/>
								</div>
							)}
						</div>
					</form>
				</Form>
			)}
		</div>
	);
}
