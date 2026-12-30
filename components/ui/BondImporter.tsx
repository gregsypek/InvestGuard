"use client";

import * as XLSX from "xlsx";

import { AlertTriangle, CheckCircle, Loader2, Trash2 } from "lucide-react";
import { ParsedBond, parseBondRow } from "@/lib/utils/bond-parser";
import React, { ChangeEvent, useState } from "react";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import {
	isDuplicateError,
	subtractBondDuration,
} from "@/lib/utils/import-helpers";
import {
	rebuildPortfolioHistoryAction,
	saveXtbTransactionsBatch,
} from "@/lib/actions/transactions";

import { BOND_DURATIONS } from "@/lib/constants";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { syncPortfolioAssets } from "@/lib/actions/asset-actions";
import { toast } from "sonner";
import { updateImportedBondSpecsBatch } from "@/lib/actions/bond-actions";
import { useChartContext } from "../providers/ChartProvider";
import { useRouter } from "next/navigation";

interface ExtendedParsedBond extends ParsedBond {
	purchaseDate?: Date;
	interestRate?: number;
}

interface StatusBanner {
	variant: "warning" | "error";
	message: string;
}

interface ImportState {
	isActive: boolean;
	phase: string;
	current: number;
	total: number;
	success: number;
	duplicates: number;
	failed: number;
}

// Local fallback dictionary providing default Polish Treasury Bond interest rates
const inferDefaultBondRate = (ticker: string): number => {
	const prefix = ticker.substring(0, 3).toUpperCase();
	const rates: Record<string, number> = {
		OTS: 3.0,
		ROR: 5.75,
		DOR: 6.0,
		TOS: 6.2,
		COI: 6.3,
		EDO: 6.55,
		ROS: 6.3,
		ROD: 6.55,
	};
	return rates[prefix] || 0;
};

export const BondImporter = ({ portfolioId }: { portfolioId: string }) => {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const router = useRouter();
	const [preview, setPreview] = useState<ExtendedParsedBond[]>([]);
	const [isParsing, setIsParsing] = useState(false);
	const [statusBanner, setStatusBanner] = useState<StatusBanner | null>(null);
	const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
	// Null enforces explicit user choice before running import
	const [autoFundCash, setAutoFundCash] = useState<boolean | null>(null);

	const [importState, setImportState] = useState<ImportState>({
		isActive: false,
		phase: "",
		current: 0,
		total: 0,
		success: 0,
		duplicates: 0,
		failed: 0,
	});

	const handleFile = (e: ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		// Reset input value so re-uploading the same file still triggers onChange
		e.target.value = "";
		if (!file) return;

		setStatusBanner(null);
		setIsParsing(true);

		const reader = new FileReader();
		reader.onload = (evt: ProgressEvent<FileReader>) => {
			try {
				const bstr = evt.target?.result;
				if (!bstr) return;

				const wb = XLSX.read(bstr, { type: "array" });
				const ws = wb.Sheets[wb.SheetNames[0]];
				const data = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);

				const parsed = data
					.map(parseBondRow)
					.filter((b): b is ExtendedParsedBond => b !== null);

				if (parsed.length === 0) {
					setStatusBanner({
						variant: "error",
						message: "Nie znaleziono poprawnych obligacji w pliku.",
					});
					return;
				}

				setPreview(parsed);
				setSelectedIndices(parsed.map((_, i) => i));
			} catch (err: unknown) {
				console.error(err);
				setStatusBanner({
					variant: "error",
					message: "Wystąpił błąd podczas parsowania struktury arkusza.",
				});
			} finally {
				setIsParsing(false);
			}
		};
		reader.onerror = () => {
			setIsParsing(false);
			setStatusBanner({
				variant: "error",
				message: "Nie udało się odczytać pliku z dysku.",
			});
		};
		reader.readAsArrayBuffer(file);
	};

	// Segmented import logging deposits/buys first, then syncing and updating bond specs
	const BATCH_SIZE = 25;

	const handleImport = async () => {
		if (selectedIndices.length === 0 || autoFundCash === null) return;

		const dataToSave = preview.filter((_, i) => selectedIndices.includes(i));
		const prepared = dataToSave.map((bond) => {
			const cleanTicker = bond.ticker.trim().toUpperCase();
			const prefix = cleanTicker.substring(0, 3);
			const durationYears = BOND_DURATIONS[prefix] || 10;
			const expiryDateObj = new Date(bond.expiryDate);
			const inferredPurchaseDate = subtractBondDuration(
				expiryDateObj,
				durationYears,
			);
			const finalPurchaseDate = bond.purchaseDate
				? new Date(bond.purchaseDate)
				: inferredPurchaseDate;
			const purchaseDateStr = finalPurchaseDate.toISOString().split("T")[0];
			const fullTicker = `${cleanTicker}_${purchaseDateStr}`;
			const uniqueKey = `BOND_${fullTicker}`;

			return {
				bond,
				cleanTicker,
				finalPurchaseDate,
				fullTicker,
				uniqueKey,
				buyPayload: {
					uniqueKey,
					type: "BUY" as const,
					assetName: `Obligacje ${cleanTicker}`,
					ticker: fullTicker,
					quantity: bond.quantity,
					date: finalPurchaseDate,
					amountPLN: bond.investedValue,
					originalPrice:
						bond.quantity > 0 ? bond.investedValue / bond.quantity : 0,
					currency: "PLN",
					exchangeRate: 1,
					category: "BONDS" as const,
					comment: `Automatyczny import: Wykup ${expiryDateObj.toLocaleDateString("pl-PL")}`,
				},
				fundPayload: {
					uniqueKey: `BOND_FUND_${fullTicker}`,
					type: "DEPOSIT" as const,
					assetName: "Wpłata pod obligacje skarbowe",
					ticker: "CASH",
					quantity: bond.investedValue,
					date: finalPurchaseDate,
					amountPLN: bond.investedValue,
					originalPrice: 1,
					currency: "PLN",
					exchangeRate: 1,
					category: "CASH" as const,
					comment: `Auto-zasilenie chroniące saldo dla ${cleanTicker}`,
				},
				spec: {
					ticker: fullTicker,
					currentValue: bond.currentValue,
					interestRate: bond.interestRate || inferDefaultBondRate(cleanTicker),
				},
			};
		});

		const errorItems: string[] = [];
		const acceptedSpecs: Array<{
			ticker: string;
			currentValue: number;
			interestRate: number;
		}> = [];
		const acceptedFundPayloads: Array<
			(typeof prepared)[number]["fundPayload"]
		> = [];

		let currentSuccess = 0;
		let currentDuplicates = 0;
		let currentFailed = 0;

		setStatusBanner(null);
		setImportState({
			isActive: true,
			phase: "Zapisywanie obligacji...",
			current: 0,
			total: prepared.length,
			success: 0,
			duplicates: 0,
			failed: 0,
		});

		// 1. Insert BUY transactions in batches and keep track of newly accepted rows
		for (let start = 0; start < prepared.length; start += BATCH_SIZE) {
			const chunk = prepared.slice(start, start + BATCH_SIZE);

			try {
				const res = await saveXtbTransactionsBatch(
					chunk.map((c) => c.buyPayload),
					portfolioId,
				);
				currentSuccess += res.added;
				currentDuplicates += res.duplicates;
				currentFailed += res.failed;
				errorItems.push(...res.errors);

				const skippedSet = new Set([
					...res.duplicateUniqueKeys,
					...res.failedUniqueKeys,
				]);

				for (const entry of chunk) {
					if (!skippedSet.has(entry.uniqueKey)) {
						acceptedSpecs.push(entry.spec);
						if (autoFundCash) {
							acceptedFundPayloads.push(entry.fundPayload);
						}
					}
				}
			} catch (err: unknown) {
				const msg = err instanceof Error ? err.message : String(err);
				currentFailed += chunk.length;
				errorItems.push(
					`Paczka ${start + 1}-${start + chunk.length} - Błąd: ${msg}`,
				);
			}

			setImportState({
				isActive: true,
				phase: "Zapisywanie obligacji...",
				current: Math.min(start + chunk.length, prepared.length),
				total: prepared.length,
				success: currentSuccess,
				duplicates: currentDuplicates,
				failed: currentFailed,
			});
		}

		// 2. Fund cash only for newly added bonds (never for skipped duplicates)
		if (autoFundCash && acceptedFundPayloads.length > 0) {
			for (
				let start = 0;
				start < acceptedFundPayloads.length;
				start += BATCH_SIZE
			) {
				const chunk = acceptedFundPayloads.slice(start, start + BATCH_SIZE);
				setImportState((prev) => ({
					...prev,
					phase: "Tworzenie wpłat gotówkowych...",
					current: Math.min(start + chunk.length, acceptedFundPayloads.length),
					total: acceptedFundPayloads.length,
				}));
				try {
					const res = await saveXtbTransactionsBatch(chunk, portfolioId);
					errorItems.push(...res.errors);
				} catch (err: unknown) {
					const msg = err instanceof Error ? err.message : String(err);
					errorItems.push(`[DEPOSIT] Paczka ${start + 1} - ${msg}`);
				}
			}
		}

		// 3. Sync assets and apply all bond specs + single history rebuild at the end
		try {
			if (currentSuccess > 0) {
				setImportState((prev) => ({
					...prev,
					phase: "Synchronizacja sald portfela...",
					current: 1,
					total: 2,
				}));
				await syncPortfolioAssets(portfolioId);

				setImportState((prev) => ({
					...prev,
					phase: "Aktualizacja wycen i historii TWR...",
					current: 2,
					total: 2,
				}));
				const specResult = await updateImportedBondSpecsBatch(
					portfolioId,
					acceptedSpecs,
				);
				if (!specResult.success) {
					errorItems.push(
						specResult.error || "Błąd aktualizacji wycen obligacji.",
					);
					await rebuildPortfolioHistoryAction(portfolioId);
				}

				toast.success(
					`Ukończono! Zaimportowano ${currentSuccess} obligacji i przeliczono historię.`,
				);
			}

			if (currentFailed > 0 || currentDuplicates > 0 || errorItems.length > 0) {
				let summaryMessage = `Podsumowanie importu (${dataToSave.length} pozycji):\n`;
				if (currentSuccess > 0) summaryMessage += `Dodano: ${currentSuccess}\n`;
				if (currentDuplicates > 0)
					summaryMessage += `Pominięto (duplikaty): ${currentDuplicates}\n`;
				if (currentFailed > 0) summaryMessage += `Nieudane: ${currentFailed}\n`;
				if (errorItems.length > 0) {
					summaryMessage += `\nSzczegóły:\n${errorItems.join("\n")}`;
				}

				setStatusBanner({
					variant:
						currentFailed > 0 ||
						(currentSuccess === 0 && currentDuplicates === 0)
							? "error"
							: "warning",
					message: summaryMessage,
				});
			} else {
				setStatusBanner(null);
			}

			setPreview([]);
			setSelectedIndices([]);
			router.refresh();
		} catch (err: unknown) {
			console.error(err);
			toast.error("Wystąpił błąd podczas synchronizacji końcowej portfela.");
		} finally {
			setImportState((prev) => ({ ...prev, isActive: false, phase: "" }));
		}
	};

	const handleRemoveRow = (index: number) => {
		setPreview((prev) => prev.filter((_, i) => i !== index));
		setSelectedIndices((prev) =>
			prev.filter((i) => i !== index).map((i) => (i > index ? i - 1 : i)),
		);
	};

	const toggleRow = (idx: number) => {
		setSelectedIndices((prev) =>
			prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx],
		);
	};

	const toggleAll = () => {
		if (selectedIndices.length === preview.length) {
			setSelectedIndices([]);
		} else {
			setSelectedIndices(preview.map((_, i) => i));
		}
	};

	const previewTotal = preview
		.filter((_, i) => selectedIndices.includes(i))
		.reduce((sum, b) => sum + b.currentValue, 0);

	const progressPercent =
		importState.total > 0
			? Math.min(100, (importState.current / importState.total) * 100)
			: 0;

	return (
		<div className="flex flex-col gap-6 animate-in fade-in duration-300">
			{/* 1. Dropzone */}
			<div className="relative group">
				<input
					type="file"
					onChange={handleFile}
					accept=".xlsx, .xls, .csv"
					className="hidden"
					id="bond-upload"
					disabled={importState.isActive || isParsing}
				/>
				<label
					htmlFor="bond-upload"
					className={cn(
						"flex flex-col items-center justify-center w-full h-40 border-2 border-dashed border-t-border-subtle rounded-2xl bg-black/5 dark:bg-white/5 transition-all",
						importState.isActive || isParsing
							? "opacity-50 cursor-not-allowed"
							: "hover:border-blue-500/50 hover:bg-blue-500/5 dark:hover:bg-blue-500/10 cursor-pointer group",
					)}
				>
					<div className="mb-4 transition-transform group-hover:scale-105 group-active:scale-95 shadow-sm rounded-md overflow-hidden bg-white">
						<Image
							src="https://sp-ao.shortpixel.ai/client/to_webp,q_glossy,ret_img/https://bank.pl/wp-content/uploads/2013/05/mf.obligacje.01.250x181.jpg"
							alt="Obligacje skarbowe"
							width={60}
							height={45}
							className="object-cover mix-blend-multiply"
						/>
					</div>
					<span className="text-xs font-bold text-t-text-primary uppercase tracking-wider flex items-center gap-2">
						{isParsing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
						{isParsing
							? "Analizowanie arkusza..."
							: "Wybierz lub upuść plik z obligacjami"}
					</span>
					<span className="text-[10px] text-t-text-tertiary uppercase mt-1.5 tracking-widest font-medium">
						Obsługiwane formaty: .XLS, .XLSX, .CSV
					</span>
				</label>
			</div>

			{/* 2. Error / Summary Banner */}
			{statusBanner && (
				<div
					className={cn(
						"flex items-start gap-3 p-4 border shadow-sm rounded-2xl text-xs font-medium tracking-wide animate-in slide-in-from-top-2 whitespace-pre-wrap max-h-[300px] overflow-y-auto",
						statusBanner.variant === "error"
							? "bg-rose-500/10 border-rose-500/20 text-rose-700 dark:text-rose-400"
							: "bg-t-bg-panel border-t-border text-t-text-secondary",
					)}
				>
					<AlertTriangle
						className={cn(
							"h-5 w-5 shrink-0 mt-0.5",
							statusBanner.variant === "error"
								? "text-rose-500"
								: "text-amber-500",
						)}
					/>
					<span className="leading-relaxed">{statusBanner.message}</span>
				</div>
			)}

			{/* 3. Preview & Verification Card with Live Progress Bar */}
			{preview.length > 0 && (
				<div className="border border-t-border rounded-2xl bg-t-bg-panel shadow-sm flex flex-col animate-in slide-in-from-bottom-4 duration-500 relative overflow-hidden">
					{/* Sticky top action / progress header matching XtbImporter */}
					<div className="sticky top-0 z-20 p-4 sm:p-6 bg-t-bg-panel/95 backdrop-blur-xl flex flex-col justify-center gap-4 border-b border-t-border shadow-sm min-h-[90px]">
						{!importState.isActive ? (
							<div className="flex flex-col sm:flex-row justify-between items-center gap-4 w-full animate-in fade-in">
								<div className="flex flex-col items-center sm:items-start text-center sm:text-left">
									<p className="text-[11px] font-black uppercase tracking-widest text-t-text-primary">
										Wybrano:{" "}
										<span className="text-blue-500">
											{selectedIndices.length}
										</span>{" "}
										z {preview.length}
									</p>
									<p className="text-[10px] text-t-text-tertiary uppercase tracking-widest font-bold mt-1">
										Wybierz obsługę gotówki poniżej i zatwierdź import.
									</p>
								</div>
								<button
									type="button"
									onClick={handleImport}
									disabled={
										selectedIndices.length === 0 || autoFundCash === null
									}
									className="w-full sm:w-auto flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 text-white h-12 px-8 rounded-xl font-bold uppercase tracking-widest text-[10px] disabled:opacity-50 disabled:cursor-not-allowed shadow-md transition-all cursor-pointer shrink-0"
								>
									<CheckCircle className="h-4 w-4" />
									Zatwierdź wybrane
								</button>
							</div>
						) : (
							<div className="flex flex-col w-full gap-3 animate-in fade-in zoom-in-95 duration-300">
								<div className="flex justify-between items-end gap-4">
									<div className="flex flex-col gap-1 min-w-0">
										<span className="text-xs font-black uppercase tracking-widest text-blue-500 flex items-center gap-2">
											<span className="w-3 h-3 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin shrink-0" />
											<span className="truncate">{importState.phase}</span>
										</span>
										<span className="text-[10px] text-t-text-tertiary uppercase tracking-widest font-bold flex flex-wrap gap-3">
											{importState.success > 0 && (
												<span className="text-emerald-500">
													{importState.success} Dodano
												</span>
											)}
											{importState.duplicates > 0 && (
												<span className="text-amber-500">
													{importState.duplicates} Pominięto
												</span>
											)}
											{importState.failed > 0 && (
												<span className="text-rose-500">
													{importState.failed} Błędów
												</span>
											)}
										</span>
									</div>
									<span className="text-xs font-black text-t-text-primary tabular-nums shrink-0">
										{importState.current} / {importState.total}
									</span>
								</div>
								<div className="w-full h-2 bg-black/5 dark:bg-white/5 rounded-full overflow-hidden shadow-inner">
									<div
										className="h-full bg-blue-500 transition-all duration-300 ease-out rounded-full"
										style={{ width: `${progressPercent}%` }}
									/>
								</div>
							</div>
						)}
					</div>

					{/* Scrollable table */}
					<div
						className={cn(
							"overflow-x-auto no-scrollbar transition-all duration-500",
							importState.isActive &&
								"opacity-40 pointer-events-none grayscale-[30%]",
						)}
					>
						<table className="w-full text-sm text-left">
							<thead className="bg-t-bg-sticky border-b border-t-border-subtle">
								<tr>
									<th className="p-4 w-12 text-center">
										<input
											type="checkbox"
											disabled={importState.isActive}
											checked={
												selectedIndices.length === preview.length &&
												preview.length > 0
											}
											onChange={toggleAll}
											className="rounded border-t-border-subtle text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer bg-black/5 dark:bg-white/5"
										/>
									</th>
									<th className="p-4 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
										Emisja
									</th>
									<th className="p-4 text-right text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
										Ilość
									</th>
									<th className="p-4 text-right text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary whitespace-nowrap">
										Wartość inwestowana
									</th>
									<th className="p-4 text-right text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary whitespace-nowrap">
										Wartość bieżąca
									</th>
									<th className="p-4 text-center text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
										Data wykupu
									</th>
									<th className="p-4 w-12 text-right" />
								</tr>
							</thead>
							<tbody>
								{preview.map((b, i) => {
									const isSelected = selectedIndices.includes(i);
									const isEven = i % 2 === 1;
									const expiryLabel = new Date(b.expiryDate).toLocaleDateString(
										"pl-PL",
									);

									return (
										<tr
											key={`${b.ticker}_${expiryLabel}_${i}`}
											className={cn(
												"border-b border-t-border-subtle transition-all",
												!isSelected && "opacity-40 grayscale",
												isSelected &&
													isEven &&
													"bg-t-bg-base/30 dark:bg-black/20",
												isSelected && !isEven && "hover:bg-t-hover",
											)}
										>
											<td className="p-4 text-center">
												<input
													type="checkbox"
													disabled={importState.isActive}
													checked={isSelected}
													onChange={() => toggleRow(i)}
													className="rounded border-t-border-subtle text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer bg-black/5 dark:bg-white/5"
												/>
											</td>
											<td className="p-4 font-bold text-sm text-t-text-primary whitespace-nowrap">
												{b.ticker}
											</td>
											<td className="p-4 text-right">
												<div className="font-mono text-sm text-t-text-secondary whitespace-nowrap">
													{b.quantity}
													<span className="text-[10px] text-t-text-tertiary ml-1">
														SZT
													</span>
												</div>
											</td>
											<td className="p-4 text-right">
												<div className="font-mono text-sm text-t-text-secondary whitespace-nowrap">
													{formatCurrency(convertPLN(b.investedValue))}
													<span className="text-[10px] text-t-text-tertiary ml-1">
														{currencySymbol}
													</span>
												</div>
											</td>
											<td className="p-4 text-right">
												<div className="font-mono font-bold text-sm text-blue-600 dark:text-blue-400 whitespace-nowrap">
													{formatCurrency(convertPLN(b.currentValue))}
													<span className="text-[10px] text-blue-600/50 dark:text-blue-400/50 ml-1">
														{currencySymbol}
													</span>
												</div>
											</td>
											<td className="p-4 text-center text-[11px] font-bold tracking-widest uppercase text-t-text-tertiary whitespace-nowrap">
												{expiryLabel}
											</td>
											<td className="p-4 text-right">
												<button
													type="button"
													disabled={importState.isActive}
													onClick={() => handleRemoveRow(i)}
													className="p-2 text-t-text-tertiary hover:text-rose-500 hover:bg-rose-500/10 rounded-lg transition-all cursor-pointer disabled:opacity-40"
													title="Usuń wiersz"
												>
													<Trash2 className="h-4 w-4" />
												</button>
											</td>
										</tr>
									);
								})}
							</tbody>
							<tfoot>
								<tr className="bg-black/5 dark:bg-white/5">
									<td
										colSpan={4}
										className="p-4 text-[10px] uppercase tracking-widest text-t-text-secondary font-bold text-right border-t border-t-border-subtle"
									>
										Łącznie wybrane:
									</td>
									<td className="p-4 text-right border-t border-t-border-subtle">
										<div className="font-mono font-black text-sm text-blue-600 dark:text-blue-400 whitespace-nowrap">
											{formatCurrency(convertPLN(previewTotal))}
											<span className="text-[10px] text-blue-600/50 dark:text-blue-400/50 ml-1">
												{currencySymbol}
											</span>
										</div>
									</td>
									<td colSpan={2} className="border-t border-t-border-subtle" />
								</tr>
							</tfoot>
						</table>
					</div>

					{/* Single clean action footer */}
					<div
						className={cn(
							"p-4 sm:p-6 bg-t-bg-base/30 dark:bg-black/20 flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-4 border-t border-t-border-subtle",
							importState.isActive && "opacity-50 pointer-events-none",
						)}
					>
						<div className="p-3.5 sm:p-4 bg-black/5 dark:bg-white/5 border border-t-border-subtle rounded-xl flex-1">
							<p className="text-[10px] text-t-text-secondary uppercase tracking-widest font-bold mb-3">
								Czy wygenerować wpłatę gotówki na pokrycie tego zakupu?
							</p>
							<div className="flex flex-col sm:flex-row gap-2.5 sm:gap-4">
								<label
									className={cn(
										"flex items-center gap-2 px-3 py-2 rounded-lg border transition-all cursor-pointer",
										autoFundCash === true
											? "border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
											: "border-transparent hover:border-t-border text-t-text-tertiary hover:text-t-text-primary",
									)}
								>
									<input
										type="radio"
										name="fundCash"
										disabled={importState.isActive}
										checked={autoFundCash === true}
										onChange={() => setAutoFundCash(true)}
										className="hidden"
									/>
									<span
										className={cn(
											"w-3 h-3 rounded-full border-2 flex items-center justify-center shrink-0",
											autoFundCash === true
												? "border-emerald-500"
												: "border-t-border-subtle",
										)}
									>
										{autoFundCash === true && (
											<span className="w-1.5 h-1.5 bg-emerald-500 rounded-full" />
										)}
									</span>
									<span className="text-[10px] uppercase tracking-widest font-bold">
										Tak, chroń saldo (utwórz depozyt)
									</span>
								</label>

								<label
									className={cn(
										"flex items-center gap-2 px-3 py-2 rounded-lg border transition-all cursor-pointer",
										autoFundCash === false
											? "border-rose-500 bg-rose-500/10 text-rose-600 dark:text-rose-400"
											: "border-transparent hover:border-t-border text-t-text-tertiary hover:text-t-text-primary",
									)}
								>
									<input
										type="radio"
										name="fundCash"
										disabled={importState.isActive}
										checked={autoFundCash === false}
										onChange={() => setAutoFundCash(false)}
										className="hidden"
									/>
									<span
										className={cn(
											"w-3 h-3 rounded-full border-2 flex items-center justify-center shrink-0",
											autoFundCash === false
												? "border-rose-500"
												: "border-t-border-subtle",
										)}
									>
										{autoFundCash === false && (
											<span className="w-1.5 h-1.5 bg-rose-500 rounded-full" />
										)}
									</span>
									<span className="text-[10px] uppercase tracking-widest font-bold">
										Nie, pobierz z obecnej gotówki
									</span>
								</label>
							</div>
						</div>

						<button
							type="button"
							onClick={handleImport}
							disabled={
								importState.isActive ||
								selectedIndices.length === 0 ||
								autoFundCash === null
							}
							className="w-full lg:w-auto flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 text-white h-12 px-8 rounded-xl font-bold uppercase tracking-widest text-[10px] disabled:opacity-50 disabled:cursor-not-allowed shadow-md transition-all shrink-0 cursor-pointer"
						>
							{importState.isActive ? (
								<>
									<Loader2 className="h-4 w-4 animate-spin" />
									Importowanie...
								</>
							) : (
								<>
									<CheckCircle className="h-4 w-4" />
									Zatwierdź wybrane
								</>
							)}
						</button>
					</div>
				</div>
			)}
		</div>
	);
};
