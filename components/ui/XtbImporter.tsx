"use client";

import * as XLSX from "xlsx";

import {
	AlertTriangle,
	CheckCircle,
	ChevronLeft,
	ChevronRight,
	Loader2,
	Trash2,
} from "lucide-react";
import { ParsedXtbTransaction, parseXtbRow } from "@/lib/utils/xtb-parser";
import React, { useState } from "react";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import {
	rebuildPortfolioHistoryAction,
	saveXtbTransactionsBatch,
} from "@/lib/actions/transactions";

import { CATEGORY_LABELS } from "@/lib/constants";
import { Category } from "@prisma/client";
import Image from "next/image";
import JSZip from "jszip";
import { cn } from "@/lib/utils";
import { inferTickersCategories } from "@/lib/actions/portfolio.actions";
import { syncPortfolioAssets } from "@/lib/actions/asset-actions";
import { toast } from "sonner";
import { useChartContext } from "../providers/ChartProvider";
import { useRouter } from "next/navigation";

// Reads workbook with 3 strategies: re-zipped via JSZip -> direct -> text fallback
async function readWorkbookRobust(file: File): Promise<XLSX.WorkBook> {
	const arrayBuffer = await file.arrayBuffer();

	// 1) Repack ZIP first (XTB files often have zero-size local headers)
	try {
		const zip = await JSZip.loadAsync(arrayBuffer);
		const repacked = await zip.generateAsync({
			type: "arraybuffer",
			compression: "DEFLATE",
		});
		return XLSX.read(repacked, { type: "array", cellDates: true });
	} catch (e) {
		console.debug("JSZip repack failed, trying direct read...", e);
	}

	// 2) Standard read
	try {
		return XLSX.read(arrayBuffer, { type: "array", cellDates: true });
	} catch (e) {
		console.debug("Standard XLSX read failed, trying text fallback...", e);
	}

	// 3) Text fallback (CSV/HTML disguised as .xls)
	const textData = await file.text();
	return XLSX.read(textData, { type: "string", cellDates: true });
}

export const XtbImporter = ({ portfolioId }: { portfolioId: string }) => {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const [previewData, setPreviewData] = useState<ParsedXtbTransaction[]>([]);
	const [selectedIndices, setSelectedIndices] = useState<number[]>([]);

	const BATCH_SIZE = 25;
	const [pageSize, setPageSize] = useState<number>(25);
	const [currentPage, setCurrentPage] = useState<number>(1);
	const [isParsing, setIsParsing] = useState(false);
	const router = useRouter();
	const [error, setError] = useState<string | null>(null);

	const [importState, setImportState] = useState({
		isActive: false,
		phase: "",
		current: 0,
		total: 0,
		success: 0,
		duplicates: 0,
		failed: 0,
	});

	const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		// Reset input value so re-uploading the same file triggers onChange
		e.target.value = "";
		if (!file) return;

		setError(null);
		setIsParsing(true);

		try {
			const workbook = await readWorkbookRobust(file);
			const sheetName = workbook.SheetNames.find((n) =>
				n.toLowerCase().startsWith("cash operat"),
			);

			if (!sheetName) {
				setError(
					"Nie znaleziono arkusza 'Cash Operations'! Upewnij się, że to raport XTB.",
				);
				return;
			}

			const worksheet = workbook.Sheets[sheetName];
			const rowsRaw = XLSX.utils.sheet_to_json(worksheet, {
				header: 1,
			}) as unknown[][];

			const headerIndex = rowsRaw.findIndex(
				(r) => Array.isArray(r) && (r.includes("Type") || r.includes("Typ")),
			);

			if (headerIndex === -1) {
				setError("Nie znaleziono nagłówków (Type/Typ) w arkuszu.");
				return;
			}

			const rows = XLSX.utils.sheet_to_json(worksheet, {
				range: headerIndex,
			}) as Record<string, unknown>[];

			const parsed: ParsedXtbTransaction[] = [];
			const skippedTradeRows: string[] = [];

			for (const r of rows) {
				const tx = parseXtbRow(r);
				if (tx) {
					parsed.push(tx);
					continue;
				}
				const rawType = String(r.Type ?? r.Typ ?? "");
				if (
					/stock|akcj|buy|sell|kupno|sprzeda|close trade|transfer/i.test(
						rawType,
					)
				) {
					const sym = String(r.Symbol ?? r.Ticker ?? r.Instrument ?? "—");
					const amt = String(r.Amount ?? r.Kwota ?? "—");
					skippedTradeRows.push(`${rawType} | ${sym} | ${amt}`);
				}
			}

			if (parsed.length === 0) {
				setError(
					skippedTradeRows.length > 0
						? `Nie znaleziono poprawnych transakcji. Pominięto ${skippedTradeRows.length} nierozpoznanych wierszy:\n${skippedTradeRows.slice(0, 15).join("\n")}`
						: "Nie znaleziono poprawnych transakcji w pliku.",
				);
				return;
			}

			if (skippedTradeRows.length > 0) {
				setError(
					`Pominięto ${skippedTradeRows.length} nierozpoznanych wierszy giełdowych:\n${skippedTradeRows.slice(0, 15).join("\n")}${skippedTradeRows.length > 15 ? `\n...i jeszcze ${skippedTradeRows.length - 15}` : ""}`,
				);
			}

			// Keep distinct transaction types and real BUY/SELL trades separate (never merge BUY with SELL or swallow quantities)
			const groupedData = parsed.reduce(
				(acc: ParsedXtbTransaction[], current: ParsedXtbTransaction) => {
					if (
						!current.positionId ||
						current.type === "INTEREST" ||
						current.quantity !== 0
					) {
						acc.push(current);
						return acc;
					}

					// Only merge pure zero-quantity adjustments sharing both positionId and type
					const existingIdx = acc.findIndex(
						(item) =>
							item.positionId === current.positionId &&
							item.type === current.type &&
							item.quantity === 0,
					);

					if (existingIdx > -1) {
						acc[existingIdx].amountPLN += current.amountPLN;
						if (!acc[existingIdx].ticker && current.ticker) {
							acc[existingIdx].ticker = current.ticker;
							acc[existingIdx].assetName = current.assetName;
						}
					} else {
						acc.push(current);
					}
					return acc;
				},
				[],
			);

			// Preserve clean XTB_<ID> keys; round legacy fallback keys to avoid float noise
			const keyCounts: Record<string, number> = {};
			const deduplicatedData = groupedData.map((tx) => {
				const baseKey = tx.uniqueKey.startsWith("XTB_")
					? tx.uniqueKey
					: `${tx.uniqueKey}_${Number(tx.quantity.toFixed(6))}_${Number(tx.amountPLN.toFixed(2))}`;

				let nextUniqueKey = baseKey;
				if (keyCounts[baseKey]) {
					keyCounts[baseKey]++;
					nextUniqueKey = `${baseKey}_${keyCounts[baseKey]}`;
				} else {
					keyCounts[baseKey] = 1;
				}
				return { ...tx, uniqueKey: nextUniqueKey };
			});

			const uniqueTickers = Array.from(
				new Set(deduplicatedData.map((tx) => tx.ticker).filter(Boolean)),
			) as string[];

			const learnedCategories = await inferTickersCategories(
				uniqueTickers,
				portfolioId,
			);

			const formattedPreview = deduplicatedData.map((tx) => {
				if (tx.ticker && learnedCategories[tx.ticker]) {
					return { ...tx, category: learnedCategories[tx.ticker] };
				}
				return tx;
			});

			setPreviewData(formattedPreview);
			setSelectedIndices(formattedPreview.map((_, i) => i));
			setCurrentPage(1);
		} catch (err: unknown) {
			setError("Błąd podczas odczytu pliku Excel.");
			console.error("XLSX Processing Error:", err);
		} finally {
			setIsParsing(false);
		}
	};

	const handleRemoveRow = (index: number) => {
		setPreviewData((prev) => prev.filter((_, i) => i !== index));
		setSelectedIndices((prev) =>
			prev.filter((i) => i !== index).map((i) => (i > index ? i - 1 : i)),
		);
	};

	const handleChangeCategory = (index: number, newCat: Category) => {
		setPreviewData((prev) => {
			const updated = [...prev];
			updated[index] = { ...updated[index], category: newCat };
			return updated;
		});
	};

	const handleFinalImport = async () => {
		if (selectedIndices.length === 0) return;

		const dataToSave = previewData.filter((_, i) =>
			selectedIndices.includes(i),
		);

		setImportState({
			isActive: true,
			phase: "Zapisywanie transakcji...",
			current: 0,
			total: dataToSave.length,
			success: 0,
			duplicates: 0,
			failed: 0,
		});
		setError(null);

		const errorItems: string[] = [];
		const duplicateKeys: string[] = [];
		const txByUniqueKey = new Map(dataToSave.map((tx) => [tx.uniqueKey, tx]));
		let currentSuccess = 0;
		let currentDuplicates = 0;
		let currentFailed = 0;

		for (let start = 0; start < dataToSave.length; start += BATCH_SIZE) {
			const chunk = dataToSave.slice(start, start + BATCH_SIZE);

			try {
				const res = await saveXtbTransactionsBatch(chunk, portfolioId);
				currentSuccess += res.added;
				currentDuplicates += res.duplicates;
				currentFailed += res.failed;
				errorItems.push(...res.errors);
				duplicateKeys.push(...res.duplicateUniqueKeys);
			} catch (err: unknown) {
				const errMsg = err instanceof Error ? err.message : String(err);
				currentFailed += chunk.length;
				errorItems.push(
					`Paczka ${start + 1}-${start + chunk.length} - Błąd: ${errMsg}`,
				);
			}

			setImportState({
				isActive: true,
				phase: "Zapisywanie transakcji...",
				current: Math.min(start + chunk.length, dataToSave.length),
				total: dataToSave.length,
				success: currentSuccess,
				duplicates: currentDuplicates,
				failed: currentFailed,
			});
		}

		try {
			if (currentSuccess > 0) {
				setImportState((prev) => ({
					...prev,
					phase: "Synchronizacja sald portfela...",
				}));
				await syncPortfolioAssets(portfolioId);

				setImportState((prev) => ({
					...prev,
					phase: "Przeliczanie historii TWR...",
				}));
				await rebuildPortfolioHistoryAction(portfolioId);

				toast.success(
					`Ukończono! Pomyślnie zapisano ${currentSuccess} nowych transakcji i przeliczono historię.`,
				);
			}

			if (currentFailed > 0 || currentDuplicates > 0) {
				let summaryMessage = `Podsumowanie importu (${dataToSave.length} pozycji):\n`;
				if (currentSuccess > 0) summaryMessage += `Dodano: ${currentSuccess}\n`;
				if (currentDuplicates > 0)
					summaryMessage += `Pominięto (duplikaty): ${currentDuplicates}\n`;
				if (currentFailed > 0) summaryMessage += `Nieudane: ${currentFailed}\n`;

				if (duplicateKeys.length > 0) {
					const dupLines = duplicateKeys.slice(0, 15).map((key) => {
						const tx = txByUniqueKey.get(key);
						if (!tx) return key;
						return `${new Date(tx.date).toLocaleDateString("pl-PL")} | ${tx.type} | ${tx.ticker || tx.assetName} | ${tx.quantity} szt. | ${tx.amountPLN.toFixed(2)} PLN`;
					});
					summaryMessage += `\nPominięte duplikaty:\n${dupLines.join("\n")}`;
					if (duplicateKeys.length > 15) {
						summaryMessage += `\n...i jeszcze ${duplicateKeys.length - 15}`;
					}
				}

				if (errorItems.length > 0) {
					summaryMessage += `\nSzczegóły błędów:\n${errorItems.join("\n")}`;
				}

				setError(summaryMessage);
			} else {
				setError(null);
			}

			setPreviewData([]);
			setSelectedIndices([]);
			setCurrentPage(1);
			router.refresh();
		} catch {
			toast.error("Wystąpił błąd podczas finalnej synchronizacji portfela.");
		} finally {
			setImportState((prev) => ({ ...prev, isActive: false, phase: "" }));
		}
	};

	const toggleRow = (idx: number) => {
		setSelectedIndices((prev) =>
			prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx],
		);
	};

	const toggleAll = () => {
		if (selectedIndices.length === previewData.length) {
			setSelectedIndices([]);
		} else {
			setSelectedIndices(previewData.map((_, i) => i));
		}
	};

	const progressPercent =
		importState.total > 0
			? Math.min(100, (importState.current / importState.total) * 100)
			: 0;

	const effectivePageSize =
		pageSize === 0 ? Math.max(1, previewData.length) : pageSize;
	const totalPages = Math.max(
		1,
		Math.ceil(previewData.length / effectivePageSize),
	);
	const safePage = Math.min(currentPage, totalPages);
	const pageStart = (safePage - 1) * effectivePageSize;
	const visibleRows = previewData
		.map((tx, idx) => ({ tx, idx }))
		.slice(pageStart, pageStart + effectivePageSize);

	return (
		<div className="flex flex-col gap-6 animate-in fade-in duration-300">
			{/* 1. Dropzone */}
			<div className="relative group">
				<input
					type="file"
					onChange={handleFileUpload}
					accept=".xlsx, .xls, .csv"
					className="hidden"
					id="xtb-upload"
					disabled={importState.isActive || isParsing}
				/>
				<label
					htmlFor="xtb-upload"
					className={cn(
						"flex flex-col items-center justify-center w-full h-40 border-2 border-dashed border-t-border-subtle rounded-2xl bg-black/5 dark:bg-white/5 transition-all",
						importState.isActive || isParsing
							? "opacity-50 cursor-not-allowed"
							: "hover:border-blue-500/50 hover:bg-blue-500/5 dark:hover:bg-blue-500/10 cursor-pointer group",
					)}
				>
					<div className="mb-4 transition-transform group-hover:scale-105 group-active:scale-95 shadow-sm rounded-md overflow-hidden">
						<Image
							src={"/xtb.png"}
							alt={"XTB"}
							width={50}
							height={50}
							className="object-cover"
						/>
					</div>
					<span className="text-xs font-bold text-t-text-primary uppercase tracking-wider flex items-center gap-2">
						{isParsing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
						{isParsing
							? "Analizowanie raportu..."
							: "Wybierz lub upuść raport XTB"}
					</span>
					<span className="text-[10px] text-t-text-tertiary uppercase mt-1.5 tracking-widest font-medium">
						Obsługiwane formaty: .XLSX, .XLS, .CSV
					</span>
				</label>
			</div>

			{/* 2. Error / Summary Banner */}
			{error && (
				<div className="flex items-start gap-3 p-4 bg-t-bg-panel border border-t-border shadow-sm rounded-2xl text-xs font-medium tracking-wide animate-in slide-in-from-top-2 whitespace-pre-wrap max-h-[300px] overflow-y-auto">
					<AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-amber-500" />
					<span className="text-t-text-secondary leading-relaxed">{error}</span>
				</div>
			)}

			{/* 3. Preview & Verification Table */}
			{previewData.length > 0 && (
				<div className="border border-t-border rounded-2xl bg-t-bg-panel shadow-sm flex flex-col animate-in slide-in-from-bottom-4 duration-500 relative overflow-hidden">
					<div className="sticky top-0 z-20 p-4 sm:p-6 bg-t-bg-panel/95 backdrop-blur-xl flex flex-col justify-center gap-4 border-b border-t-border shadow-sm rounded-t-2xl min-h-[90px]">
						{!importState.isActive ? (
							<div className="flex flex-col sm:flex-row justify-between items-center gap-4 w-full animate-in fade-in">
								<div className="flex flex-col items-center sm:items-start text-center sm:text-left">
									<p className="text-[11px] font-black uppercase tracking-widest text-t-text-primary">
										Zaznaczono łącznie:{" "}
										<span className="text-blue-500">
											{selectedIndices.length}
										</span>{" "}
										z {previewData.length}
									</p>
									<p className="text-[10px] text-t-text-tertiary uppercase tracking-widest font-bold mt-1">
										Zatwierdź przypisane kategorie i zignoruj zbędne pozycje.
									</p>
								</div>
								<button
									type="button"
									onClick={handleFinalImport}
									disabled={selectedIndices.length === 0}
									className="w-full sm:w-auto flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 text-white h-12 px-8 rounded-xl font-bold uppercase tracking-widest text-[10px] disabled:opacity-50 disabled:cursor-not-allowed shadow-md transition-all cursor-pointer"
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

					<div
						className={cn(
							"overflow-x-auto overflow-y-visible no-scrollbar transition-all duration-500",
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
												selectedIndices.length === previewData.length &&
												previewData.length > 0
											}
											onChange={toggleAll}
											className="rounded border-t-border-subtle text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer bg-black/5 dark:bg-white/5"
										/>
									</th>
									<th className="p-4 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary whitespace-nowrap">
										Data
									</th>
									<th className="p-3 text-left text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
										Typ operacji
									</th>
									<th className="p-4 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
										Aktywo
									</th>
									<th className="p-4 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
										Kategoria
									</th>
									<th className="p-4 text-right text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary whitespace-nowrap">
										Kwota
									</th>
									<th className="p-4 w-12 text-right" />
								</tr>
							</thead>
							<tbody>
								{visibleRows.map(({ tx, idx }, rowPos) => {
									const isSelected = selectedIndices.includes(idx);
									// Use rowPos so zebra striping stays consistent on every page
									const isEven = rowPos % 2 === 1;

									return (
										<tr
											key={tx.uniqueKey}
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
													onChange={() => toggleRow(idx)}
													className="rounded border-t-border-subtle text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer bg-black/5 dark:bg-white/5"
												/>
											</td>
											<td className="p-4 text-[11px] font-bold tracking-widest uppercase text-t-text-secondary whitespace-nowrap">
												{new Date(tx.date).toLocaleDateString("pl-PL")}
											</td>
											<td className="p-3 font-bold text-xs uppercase tracking-wider">
												{tx.type === "BUY" ? (
													<span className="text-rose-500">Kupno</span>
												) : tx.type === "SELL" ? (
													<span className="text-emerald-500">Sprzedaż</span>
												) : tx.type === "DEPOSIT" ? (
													<span className="text-blue-500">Wpłata</span>
												) : tx.type === "INTEREST" && tx.amountPLN > 0 ? (
													<span className="text-purple-500">Dywidenda</span>
												) : tx.type === "INTEREST" && tx.amountPLN < 0 ? (
													<span className="text-orange-500">Podatek</span>
												) : (
													<span className="text-slate-500">{tx.type}</span>
												)}
											</td>
											<td className="p-4">
												<div className="font-bold text-sm text-t-text-primary whitespace-nowrap">
													{tx.assetName}
												</div>
												<div className="text-[10px] text-t-text-tertiary font-mono uppercase tracking-widest mt-0.5">
													{tx.ticker}
												</div>
											</td>
											<td className="p-4">
												<select
													disabled={!isSelected || importState.isActive}
													value={tx.category}
													onChange={(e) =>
														handleChangeCategory(
															idx,
															e.target.value as Category,
														)
													}
													className="h-9 bg-black/5 dark:bg-t-bg-base border border-t-border-subtle rounded-lg px-3 py-1 text-xs font-bold text-t-text-secondary focus:border-blue-500 outline-none disabled:opacity-50 transition-colors uppercase tracking-wider cursor-pointer"
												>
													{Object.values(Category).map((c) => (
														<option key={c} value={c}>
															{CATEGORY_LABELS[
																c as keyof typeof CATEGORY_LABELS
															] || c}
														</option>
													))}
												</select>
											</td>
											<td className="p-4 text-right">
												<div className="font-mono font-bold text-sm text-t-text-primary whitespace-nowrap">
													{formatCurrency(convertPLN(tx.amountPLN))}
													<span className="text-[10px] text-t-text-tertiary ml-1">
														{currencySymbol}
													</span>
												</div>
											</td>
											<td className="p-4 text-right">
												<button
													type="button"
													disabled={importState.isActive}
													onClick={() => handleRemoveRow(idx)}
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
						</table>
						{previewData.length > 25 && (
							<div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 sm:px-6 py-3 border-t border-t-border-subtle bg-t-bg-base/30 dark:bg-black/20">
								<div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
									<span>Wierszy na stronę:</span>
									<select
										value={pageSize}
										disabled={importState.isActive}
										onChange={(e) => {
											setPageSize(Number(e.target.value));
											setCurrentPage(1);
										}}
										className="h-8 bg-black/5 dark:bg-white/5 border border-t-border-subtle rounded-lg px-2 text-[10px] font-bold text-t-text-primary cursor-pointer"
									>
										<option value={25}>25</option>
										<option value={50}>50</option>
										<option value={100}>100</option>
										<option value={0}>Wszystkie ({previewData.length})</option>
									</select>
								</div>

								<div className="flex items-center gap-2">
									<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary tabular-nums">
										{pageStart + 1}–
										{Math.min(
											pageStart + effectivePageSize,
											previewData.length,
										)}{" "}
										z {previewData.length}
									</span>
									<button
										type="button"
										onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
										disabled={safePage <= 1 || importState.isActive}
										className="p-1.5 rounded-lg border border-t-border-subtle hover:border-t-border disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
										aria-label="Poprzednia strona"
									>
										<ChevronLeft className="w-4 h-4" />
									</button>
									<span className="text-xs font-black text-t-text-primary tabular-nums px-1">
										{safePage} / {totalPages}
									</span>
									<button
										type="button"
										onClick={() =>
											setCurrentPage((p) => Math.min(totalPages, p + 1))
										}
										disabled={safePage >= totalPages || importState.isActive}
										className="p-1.5 rounded-lg border border-t-border-subtle hover:border-t-border disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
										aria-label="Następna strona"
									>
										<ChevronRight className="w-4 h-4" />
									</button>
								</div>
							</div>
						)}
					</div>
				</div>
			)}
		</div>
	);
};
