"use client";

import { BondSeriesConfig, InflationRate } from "@prisma/client";
import {
	Check,
	ChevronDown,
	ChevronRight,
	FileText,
	ListPlus,
	Loader2,
	Plus,
	RefreshCw,
	Search,
	Trash2,
	TrendingUp,
	Wand2,
	X,
} from "lucide-react";
import {
	addMultipleBondConfigs,
	addMultipleInflationRates,
	deleteBondConfig,
	deleteInflationRate,
	getBondConfigs,
	getInflationRates,
} from "@/lib/actions/admin-bonds";
import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	useTransition,
} from "react";

import { cn } from "@/lib/utils";
import { syncGusInflation } from "@/lib/actions/sync-gus-inflation";
import { toast } from "sonner";

interface NewInflationRow {
	id: number;
	yearMonth: string;
	value: string;
}

interface NewBondConfigRow {
	id: number;
	seriesCode: string;
	firstYearRate: string;
	margin: string;
}

const SERIES_SPECS = [
	{ prefix: "OTS", months: 3, defaultMargin: "" },
	{ prefix: "ROR", months: 12, defaultMargin: "0.00" },
	{ prefix: "DOR", months: 24, defaultMargin: "0.15" },
	{ prefix: "TOS", months: 36, defaultMargin: "" },
	{ prefix: "COI", months: 48, defaultMargin: "1.50" },
	{ prefix: "ROS", months: 72, defaultMargin: "2.00" },
	{ prefix: "EDO", months: 120, defaultMargin: "2.00" },
	{ prefix: "ROD", months: 144, defaultMargin: "2.50" },
] as const;

const YEAR_MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
const SERIES_CODE_REGEX = /^[A-Z]{3}\d{4}$/;

const parseDecimal = (raw: string): number | null => {
	const normalized = raw.trim().replace(/\s+/g, "").replace(",", ".");
	if (normalized === "") return null;
	const parsed = Number(normalized);
	return Number.isFinite(parsed) ? parsed : null;
};

// Sort chronologically by maturity (YYMM -> YY*100 + MM) instead of plain lexicographic string order
const getSeriesSortKey = (seriesCode: string): number => {
	const match = seriesCode.match(/[A-Z]+(\d{2})(\d{2})$/i);
	if (!match) return 0;
	const month = Number(match[1]);
	const year = Number(match[2]);
	return year * 100 + month;
};

const compareSeriesCodesDesc = (a: string, b: string): number => {
	const keyDiff = getSeriesSortKey(b) - getSeriesSortKey(a);
	if (keyDiff !== 0) return keyDiff;
	return b.localeCompare(a);
};

const getCurrentYearMonth = (): string => {
	const now = new Date();
	return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};

export function BondsAdminPanel() {
	const nextRowIdRef = useRef(2);
	const allocateRowId = () => nextRowIdRef.current++;

	const [isPendingInf, startTransitionInf] = useTransition();
	const [isPendingBond, startTransitionBond] = useTransition();
	const [isSyncingGus, setIsSyncingGus] = useState(false);
	const [isInitialLoading, setIsInitialLoading] = useState(true);

	const [deletingInfId, setDeletingInfId] = useState<string | null>(null);
	const [deletingBondId, setDeletingBondId] = useState<string | null>(null);
	const [confirmDeleteInfId, setConfirmDeleteInfId] = useState<string | null>(
		null,
	);
	const [confirmDeleteBondId, setConfirmDeleteBondId] = useState<string | null>(
		null,
	);

	const [inflationRates, setInflationRates] = useState<InflationRate[]>([]);
	const [bondConfigs, setBondConfigs] = useState<BondSeriesConfig[]>([]);

	const [infSearch, setInfSearch] = useState("");
	const [bondSearch, setBondSearch] = useState("");
	const [openInfYears, setOpenInfYears] = useState<string[]>([]);
	const [openBondGroups, setOpenBondGroups] = useState<string[]>([]);
	const [bondGroupMode, setBondGroupMode] = useState<"YEAR" | "TYPE">("YEAR");

	const [showMonthGenerator, setShowMonthGenerator] = useState(false);
	const [targetMonth, setTargetMonth] = useState("");

	// Static initial row IDs keep initial render deterministic under React 19 lint rules
	const [newInflations, setNewInflations] = useState<NewInflationRow[]>([
		{ id: 1, yearMonth: "", value: "" },
	]);
	const [newConfigs, setNewConfigs] = useState<NewBondConfigRow[]>([
		{ id: 1, seriesCode: "", firstYearRate: "", margin: "" },
	]);

	const loadData = useCallback(async () => {
		const [inf, conf] = await Promise.all([
			getInflationRates(),
			getBondConfigs(),
		]);
		setInflationRates(
			[...inf].sort((a, b) => b.yearMonth.localeCompare(a.yearMonth)),
		);
		setBondConfigs(conf);
	}, []);

	useEffect(() => {
		let cancelled = false;

		async function fetchInitial() {
			try {
				const [inf, conf] = await Promise.all([
					getInflationRates(),
					getBondConfigs(),
				]);
				if (cancelled) return;
				setInflationRates(
					[...inf].sort((a, b) => b.yearMonth.localeCompare(a.yearMonth)),
				);
				setBondConfigs(conf);
			} catch {
				if (!cancelled) {
					toast.error("Nie udało się wczytać parametrów obligacji.");
				}
			} finally {
				if (!cancelled) setIsInitialLoading(false);
			}
		}

		fetchInitial();

		return () => {
			cancelled = true;
		};
	}, []);

	const handleSyncGus = async () => {
		if (isSyncingGus) return;
		setIsSyncingGus(true);
		try {
			const res = await syncGusInflation(24);
			if (res.success) {
				toast.success(
					`Pobrano ${res.count} odczytów (${res.source}). Najnowszy: ${res.latest?.yearMonth} (${res.latest?.value}%).`,
				);
				await loadData();
			} else {
				toast.error(res.error || "Nie udało się pobrać danych z GUS.");
			}
		} catch {
			toast.error("Błąd połączenia podczas synchronizacji z GUS.");
		} finally {
			setIsSyncingGus(false);
		}
	};

	const handleToggleMonthGenerator = () => {
		setShowMonthGenerator((prev) => {
			const next = !prev;
			if (next && !targetMonth) {
				setTargetMonth(getCurrentYearMonth());
			}
			return next;
		});
	};

	const handleGenerateMonthSeries = () => {
		const cleaned = targetMonth.trim();
		if (!YEAR_MONTH_REGEX.test(cleaned)) {
			toast.error("Wybierz poprawny miesiąc emisji (format RRRR-MM).");
			return;
		}

		const [yearStr, monthStr] = cleaned.split("-");
		const issueYear = Number(yearStr);
		const issueMonthIndex = Number(monthStr) - 1;

		const generatedRows: NewBondConfigRow[] = SERIES_SPECS.map((spec) => {
			// Compute maturity month in UTC to prevent DST or local timezone shifts
			const matDate = new Date(
				Date.UTC(issueYear, issueMonthIndex + spec.months, 1),
			);
			const matMonth = String(matDate.getUTCMonth() + 1).padStart(2, "0");
			const matYear = String(matDate.getUTCFullYear()).slice(-2);
			const seriesCode = `${spec.prefix}${matMonth}${matYear}`;

			const latestExisting = [...bondConfigs]
				.filter((c) => c.seriesCode.toUpperCase().startsWith(spec.prefix))
				.sort((a, b) => compareSeriesCodesDesc(a.seriesCode, b.seriesCode))[0];

			const margin = latestExisting
				? latestExisting.margin !== null
					? latestExisting.margin.toFixed(2)
					: ""
				: spec.defaultMargin;

			return {
				id: allocateRowId(),
				seriesCode,
				firstYearRate: "",
				margin,
			};
		});

		setNewConfigs(generatedRows);
		setShowMonthGenerator(false);
		toast.info(
			`Wygenerowano ${generatedRows.length} serii dla ${cleaned}. Uzupełnij oprocentowanie 1. roku.`,
		);
	};

	const handleSaveBulkInflation = () => {
		const nonEmptyRows = newInflations.filter(
			(item) => item.yearMonth.trim() !== "" || item.value.trim() !== "",
		);

		if (nonEmptyRows.length === 0) {
			toast.error("Uzupełnij co najmniej jeden wiersz odczytu.");
			return;
		}

		const validData: { yearMonth: string; value: number }[] = [];
		for (const row of nonEmptyRows) {
			const yearMonth = row.yearMonth.trim();
			const value = parseDecimal(row.value);
			if (!YEAR_MONTH_REGEX.test(yearMonth) || value === null) {
				toast.error(
					`Nieprawidłowy wpis "${yearMonth || "pusty miesiąc"}" — użyj formatu RRRR-MM i liczby.`,
				);
				return;
			}
			validData.push({ yearMonth, value });
		}

		startTransitionInf(async () => {
			try {
				const res = await addMultipleInflationRates(validData);
				if (res.success) {
					toast.success(`Zapisano ${validData.length} odczytów inflacji.`);
					setNewInflations([{ id: allocateRowId(), yearMonth: "", value: "" }]);
					await loadData();
				} else {
					toast.error(res.error || "Nie udało się zapisać odczytów.");
				}
			} catch {
				toast.error("Błąd połączenia podczas zapisu inflacji.");
			}
		});
	};

	const handleSaveBulkConfigs = () => {
		const nonEmptyRows = newConfigs.filter(
			(item) =>
				item.seriesCode.trim() !== "" ||
				item.firstYearRate.trim() !== "" ||
				item.margin.trim() !== "",
		);

		if (nonEmptyRows.length === 0) {
			toast.error("Uzupełnij co najmniej jedną konfigurację serii.");
			return;
		}

		const validData: {
			seriesCode: string;
			firstYearRate: number;
			margin: number | null;
		}[] = [];

		for (const row of nonEmptyRows) {
			const seriesCode = row.seriesCode.trim().toUpperCase();
			const firstYearRate = parseDecimal(row.firstYearRate);
			const marginRaw = row.margin.trim();
			const margin = marginRaw === "" ? null : parseDecimal(marginRaw);

			if (!SERIES_CODE_REGEX.test(seriesCode)) {
				toast.error(
					`Nieprawidłowy kod serii "${seriesCode || "pusty"}" — oczekiwano np. EDO1035.`,
				);
				return;
			}
			if (firstYearRate === null || firstYearRate < 0) {
				toast.error(`Podaj poprawne oprocentowanie 1. roku dla ${seriesCode}.`);
				return;
			}
			if (marginRaw !== "" && (margin === null || margin < 0)) {
				toast.error(`Nieprawidłowa marża dla ${seriesCode}.`);
				return;
			}

			validData.push({ seriesCode, firstYearRate, margin });
		}

		startTransitionBond(async () => {
			try {
				const res = await addMultipleBondConfigs(validData);
				if (res.success) {
					toast.success(`Zapisano ${validData.length} konfiguracji serii.`);
					setNewConfigs([
						{
							id: allocateRowId(),
							seriesCode: "",
							firstYearRate: "",
							margin: "",
						},
					]);
					await loadData();
				} else {
					toast.error(res.error || "Nie udało się zapisać konfiguracji.");
				}
			} catch {
				toast.error("Błąd połączenia podczas zapisu serii.");
			}
		});
	};

	const handleDeleteInflation = async (id: string) => {
		if (deletingInfId) return;
		setDeletingInfId(id);
		try {
			const res = await deleteInflationRate(id);
			if (res && !res.success) {
				toast.error(res.error || "Nie udało się usunąć odczytu inflacji.");
				return;
			}
			setConfirmDeleteInfId(null);
			toast.success("Usunięto odczyt inflacji.");
			await loadData();
		} catch {
			toast.error("Błąd podczas usuwania odczytu inflacji.");
		} finally {
			setDeletingInfId(null);
		}
	};

	const handleDeleteBondConfig = async (id: string) => {
		if (deletingBondId) return;
		setDeletingBondId(id);
		try {
			const res = await deleteBondConfig(id);
			if (res && !res.success) {
				toast.error(res.error || "Nie udało się usunąć konfiguracji serii.");
				return;
			}
			setConfirmDeleteBondId(null);
			toast.success("Usunięto konfigurację serii.");
			await loadData();
		} catch {
			toast.error("Błąd podczas usuwania konfiguracji serii.");
		} finally {
			setDeletingBondId(null);
		}
	};

	const groupedInflation = useMemo(() => {
		const filtered = inflationRates.filter((inf) =>
			inf.yearMonth.includes(infSearch.trim()),
		);
		return filtered.reduce<Record<string, InflationRate[]>>((acc, inf) => {
			const year = inf.yearMonth.substring(0, 4);
			if (!acc[year]) acc[year] = [];
			acc[year].push(inf);
			return acc;
		}, {});
	}, [inflationRates, infSearch]);

	const sortedInfYears = useMemo(
		() => Object.keys(groupedInflation).sort((a, b) => b.localeCompare(a)),
		[groupedInflation],
	);

	const groupedBonds = useMemo(() => {
		const query = bondSearch.trim().toLowerCase();
		const filtered = bondConfigs.filter((conf) =>
			conf.seriesCode.toLowerCase().includes(query),
		);
		return filtered.reduce<Record<string, BondSeriesConfig[]>>((acc, conf) => {
			let groupKey = "INNE";
			if (bondGroupMode === "YEAR") {
				const match = conf.seriesCode.match(/[A-Z]+(\d{2})(\d{2})$/i);
				groupKey = match ? `20${match[2]}` : "INNE";
			} else {
				groupKey = conf.seriesCode.substring(0, 3).toUpperCase();
			}
			if (!acc[groupKey]) acc[groupKey] = [];
			acc[groupKey].push(conf);
			return acc;
		}, {});
	}, [bondConfigs, bondSearch, bondGroupMode]);

	const sortedBondGroups = useMemo(
		() =>
			Object.keys(groupedBonds).sort((a, b) =>
				bondGroupMode === "YEAR" ? b.localeCompare(a) : a.localeCompare(b),
			),
		[groupedBonds, bondGroupMode],
	);

	const toggleInfYear = (year: string) =>
		setOpenInfYears((prev) =>
			prev.includes(year) ? prev.filter((y) => y !== year) : [...prev, year],
		);

	const toggleBondGroup = (key: string) =>
		setOpenBondGroups((prev) =>
			prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
		);

	const handleGroupModeChange = (mode: "YEAR" | "TYPE") => {
		if (bondGroupMode === mode) return;
		setBondGroupMode(mode);
		setOpenBondGroups([]);
	};

	const inputStyles =
		"h-9 bg-black/5 dark:bg-white/5 border border-t-border-subtle hover:border-t-border focus:border-theme-primary rounded-lg px-2.5 text-xs font-mono font-medium text-t-text-primary outline-none transition-colors tabular-nums min-w-0";

	return (
		<div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
			{/* PANEL 1: GUS INFLATION */}
			<div className="flex flex-col bg-t-bg-panel border border-t-border rounded-2xl shadow-sm overflow-hidden h-[660px]">
				<div className="p-4 sm:p-5 border-b border-t-border-subtle bg-black/[0.03] dark:bg-white/[0.03] space-y-3.5">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex items-center gap-3 min-w-0">
							<div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/20 shrink-0">
								<TrendingUp className="w-4 h-4 text-rose-500" />
							</div>
							<div className="min-w-0">
								<h3 className="text-xs sm:text-sm font-black uppercase tracking-widest text-t-text-primary">
									Miesięcznik inflacji GUS
								</h3>
								<p className="text-[10px] text-t-text-tertiary uppercase tracking-widest mt-0.5 tabular-nums">
									{inflationRates.length} zapisanych odczytów · format RRRR-MM
								</p>
							</div>
						</div>

						<button
							type="button"
							onClick={handleSyncGus}
							disabled={isSyncingGus}
							className="flex items-center gap-1.5 px-3 h-8 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/25 rounded-lg text-[10px] font-bold uppercase tracking-widest transition-colors disabled:opacity-50 shrink-0 cursor-pointer"
						>
							<RefreshCw
								size={12}
								className={cn(isSyncingGus && "animate-spin")}
							/>
							{isSyncingGus ? "Pobieranie..." : "Pobierz z GUS"}
						</button>
					</div>

					<div className="space-y-2 max-h-40 overflow-y-auto pr-0.5">
						{newInflations.map((item) => (
							<div key={item.id} className="flex gap-2 items-center">
								<input
									type="text"
									placeholder="RRRR-MM (np. 2026-11)"
									value={item.yearMonth}
									onChange={(e) => {
										const nextVal = e.target.value;
										setNewInflations((prev) =>
											prev.map((row) =>
												row.id === item.id
													? { ...row, yearMonth: nextVal }
													: row,
											),
										);
									}}
									className={cn(inputStyles, "flex-1")}
								/>
								<input
									type="text"
									inputMode="decimal"
									placeholder="Inflacja %"
									value={item.value}
									onChange={(e) => {
										const nextVal = e.target.value;
										setNewInflations((prev) =>
											prev.map((row) =>
												row.id === item.id ? { ...row, value: nextVal } : row,
											),
										);
									}}
									className={cn(inputStyles, "w-28")}
								/>
								<button
									type="button"
									aria-label="Usuń wiersz"
									onClick={() =>
										setNewInflations((prev) =>
											prev.length === 1
												? [{ id: allocateRowId(), yearMonth: "", value: "" }]
												: prev.filter((row) => row.id !== item.id),
										)
									}
									className="p-2 text-t-text-tertiary hover:text-rose-500 transition-colors rounded-lg cursor-pointer shrink-0"
								>
									<Trash2 size={15} />
								</button>
							</div>
						))}
					</div>

					<div className="flex gap-2">
						<button
							type="button"
							onClick={() =>
								setNewInflations((prev) => [
									...prev,
									{ id: allocateRowId(), yearMonth: "", value: "" },
								])
							}
							className="flex-1 flex justify-center items-center gap-2 h-9 border border-dashed border-t-border-subtle hover:border-theme-primary hover:text-theme-primary text-t-text-tertiary rounded-lg text-[10px] font-bold uppercase tracking-widest transition-colors cursor-pointer"
						>
							<Plus size={14} /> Dodaj wiersz
						</button>
						<button
							type="button"
							onClick={handleSaveBulkInflation}
							disabled={isPendingInf}
							className="flex-1 flex justify-center items-center gap-2 h-9 bg-theme-primary hover:opacity-90 text-white rounded-lg text-[10px] font-bold uppercase tracking-widest transition-all disabled:opacity-50 cursor-pointer"
						>
							{isPendingInf ? (
								<Loader2 size={14} className="animate-spin" />
							) : (
								<ListPlus size={14} />
							)}
							Zapisz wszystko
						</button>
					</div>
				</div>

				<div className="p-3.5 border-b border-t-border-subtle">
					<div className="relative w-full">
						<Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-t-text-tertiary pointer-events-none" />
						<input
							type="text"
							placeholder="Szukaj po roku lub miesiącu..."
							value={infSearch}
							onChange={(e) => setInfSearch(e.target.value)}
							className={cn(inputStyles, "w-full pl-9")}
						/>
					</div>
				</div>

				<div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 custom-scrollbar">
					{isInitialLoading ? (
						<div className="h-full flex items-center justify-center gap-2 text-xs font-medium text-t-text-tertiary">
							<Loader2 className="w-4 h-4 animate-spin" />
							Wczytywanie odczytów...
						</div>
					) : sortedInfYears.length === 0 ? (
						<p className="text-center text-xs text-t-text-tertiary py-10">
							Brak odczytów spełniających kryteria wyszukiwania.
						</p>
					) : (
						sortedInfYears.map((year) => {
							const isOpen = openInfYears.includes(year);
							return (
								<div
									key={year}
									className="border border-t-border-subtle rounded-xl overflow-hidden"
								>
									<button
										type="button"
										onClick={() => toggleInfYear(year)}
										className="w-full flex justify-between items-center bg-black/[0.03] dark:bg-white/[0.03] p-3 text-xs font-bold text-t-text-primary transition-colors hover:bg-t-hover cursor-pointer"
									>
										<div className="flex items-center gap-2">
											{isOpen ? (
												<ChevronDown size={15} className="text-theme-primary" />
											) : (
												<ChevronRight
													size={15}
													className="text-theme-primary"
												/>
											)}
											<span>ROK {year}</span>
										</div>
										<span className="text-[10px] text-t-text-tertiary uppercase tracking-widest tabular-nums">
											{groupedInflation[year].length} wpisów
										</span>
									</button>
									{isOpen && (
										<div className="flex flex-col">
											{groupedInflation[year].map((inf) => {
												const isConfirming = confirmDeleteInfId === inf.id;
												const isDeleting = deletingInfId === inf.id;
												return (
													<div
														key={inf.id}
														className="flex justify-between items-center px-3 py-2.5 border-t border-t-border-subtle hover:bg-t-hover transition-colors"
													>
														<span className="font-mono text-xs font-bold text-t-text-secondary tabular-nums">
															{inf.yearMonth}
														</span>
														<div className="flex items-center gap-3">
															<span className="font-mono text-sm font-black text-rose-500 tabular-nums">
																{inf.value.toFixed(2)}%
															</span>
															{isConfirming ? (
																<div className="flex items-center gap-1">
																	<button
																		type="button"
																		disabled={isDeleting}
																		onClick={() =>
																			handleDeleteInflation(inf.id)
																		}
																		className="inline-flex items-center gap-1 px-2 h-6 rounded bg-rose-600 hover:bg-rose-500 text-white text-[9px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
																	>
																		{isDeleting ? (
																			<Loader2 className="w-3 h-3 animate-spin" />
																		) : (
																			<Check className="w-3 h-3" />
																		)}
																		Usuń
																	</button>
																	<button
																		type="button"
																		aria-label="Anuluj usuwanie"
																		onClick={() => setConfirmDeleteInfId(null)}
																		className="p-1 text-t-text-tertiary hover:text-t-text-primary cursor-pointer"
																	>
																		<X className="w-3.5 h-3.5" />
																	</button>
																</div>
															) : (
																<button
																	type="button"
																	aria-label={`Usuń odczyt ${inf.yearMonth}`}
																	onClick={() => setConfirmDeleteInfId(inf.id)}
																	className="text-t-text-tertiary hover:text-rose-500 transition-colors cursor-pointer"
																>
																	<Trash2 size={14} />
																</button>
															)}
														</div>
													</div>
												);
											})}
										</div>
									)}
								</div>
							);
						})
					)}
				</div>
			</div>

			{/* PANEL 2: BOND SERIES */}
			<div className="flex flex-col bg-t-bg-panel border border-t-border rounded-2xl shadow-sm overflow-hidden h-[660px]">
				<div className="p-4 sm:p-5 border-b border-t-border-subtle bg-black/[0.03] dark:bg-white/[0.03] space-y-3.5">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex items-center gap-3 min-w-0">
							<div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 shrink-0">
								<FileText className="w-4 h-4 text-emerald-500" />
							</div>
							<div className="min-w-0">
								<h3 className="text-xs sm:text-sm font-black uppercase tracking-widest text-t-text-primary">
									Katalog listów emisyjnych
								</h3>
								<p className="text-[10px] text-t-text-tertiary uppercase tracking-widest mt-0.5 tabular-nums">
									{bondConfigs.length} zapisanych serii obligacji
								</p>
							</div>
						</div>

						<button
							type="button"
							onClick={handleToggleMonthGenerator}
							className="flex items-center gap-1.5 px-3 h-8 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 rounded-lg text-[10px] font-bold uppercase tracking-widest transition-colors shrink-0 cursor-pointer"
						>
							<Wand2 size={12} />
							Generuj miesiąc
						</button>
					</div>

					{/* Inline month generator replacing window.prompt */}
					{showMonthGenerator && (
						<div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-emerald-500/5 border border-emerald-500/20 animate-in fade-in duration-150">
							<input
								type="month"
								value={targetMonth}
								onChange={(e) => setTargetMonth(e.target.value)}
								className={cn(
									inputStyles,
									"flex-1 min-w-[140px] focus:border-emerald-500",
								)}
							/>
							<button
								type="button"
								onClick={handleGenerateMonthSeries}
								className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold uppercase tracking-widest transition-colors cursor-pointer"
							>
								Utwórz 8 serii
							</button>
							<button
								type="button"
								aria-label="Zamknij generator"
								onClick={() => setShowMonthGenerator(false)}
								className="p-2 text-t-text-tertiary hover:text-t-text-primary cursor-pointer"
							>
								<X className="w-4 h-4" />
							</button>
						</div>
					)}

					<div className="space-y-2 max-h-40 overflow-y-auto pr-0.5">
						{newConfigs.map((item) => (
							<div key={item.id} className="flex gap-2 items-center">
								<input
									type="text"
									placeholder="np. EDO1035"
									value={item.seriesCode}
									onChange={(e) => {
										const nextVal = e.target.value.toUpperCase();
										setNewConfigs((prev) =>
											prev.map((row) =>
												row.id === item.id
													? { ...row, seriesCode: nextVal }
													: row,
											),
										);
									}}
									className={cn(
										inputStyles,
										"flex-[3] uppercase focus:border-emerald-500",
									)}
								/>
								<input
									type="text"
									inputMode="decimal"
									placeholder="1. rok %"
									value={item.firstYearRate}
									onChange={(e) => {
										const nextVal = e.target.value;
										setNewConfigs((prev) =>
											prev.map((row) =>
												row.id === item.id
													? { ...row, firstYearRate: nextVal }
													: row,
											),
										);
									}}
									className={cn(
										inputStyles,
										"flex-[2] focus:border-emerald-500",
									)}
								/>
								<input
									type="text"
									inputMode="decimal"
									placeholder="Marża %"
									title="Marża (dla OTS/TOS pozostaw puste)"
									value={item.margin}
									onChange={(e) => {
										const nextVal = e.target.value;
										setNewConfigs((prev) =>
											prev.map((row) =>
												row.id === item.id ? { ...row, margin: nextVal } : row,
											),
										);
									}}
									className={cn(
										inputStyles,
										"flex-[2] focus:border-emerald-500",
									)}
								/>
								<button
									type="button"
									aria-label="Usuń wiersz"
									onClick={() =>
										setNewConfigs((prev) =>
											prev.length === 1
												? [
														{
															id: allocateRowId(),
															seriesCode: "",
															firstYearRate: "",
															margin: "",
														},
													]
												: prev.filter((row) => row.id !== item.id),
										)
									}
									className="p-2 text-t-text-tertiary hover:text-rose-500 transition-colors rounded-lg shrink-0 cursor-pointer"
								>
									<Trash2 size={15} />
								</button>
							</div>
						))}
					</div>

					<div className="flex gap-2">
						<button
							type="button"
							onClick={() =>
								setNewConfigs((prev) => [
									...prev,
									{
										id: allocateRowId(),
										seriesCode: "",
										firstYearRate: "",
										margin: "",
									},
								])
							}
							className="flex-1 flex justify-center items-center gap-2 h-9 border border-dashed border-t-border-subtle hover:border-emerald-500 hover:text-emerald-500 text-t-text-tertiary rounded-lg text-[10px] font-bold uppercase tracking-widest transition-colors cursor-pointer"
						>
							<Plus size={14} /> Dodaj wiersz
						</button>
						<button
							type="button"
							onClick={handleSaveBulkConfigs}
							disabled={isPendingBond}
							className="flex-1 flex justify-center items-center gap-2 h-9 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[10px] font-bold uppercase tracking-widest transition-colors disabled:opacity-50 cursor-pointer"
						>
							{isPendingBond ? (
								<Loader2 size={14} className="animate-spin" />
							) : (
								<ListPlus size={14} />
							)}
							Zapisz wszystko
						</button>
					</div>
				</div>

				<div className="p-3.5 border-b border-t-border-subtle flex flex-col sm:flex-row sm:items-center gap-2.5">
					<div className="relative flex-1 min-w-0">
						<Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-t-text-tertiary pointer-events-none" />
						<input
							type="text"
							placeholder="Szukaj po roku (35) lub kodzie (EDO)..."
							value={bondSearch}
							onChange={(e) => setBondSearch(e.target.value)}
							className={cn(
								inputStyles,
								"w-full pl-9 focus:border-emerald-500",
							)}
						/>
					</div>

					<div className="flex items-center bg-black/10 dark:bg-white/5 p-1 rounded-lg shrink-0">
						<button
							type="button"
							onClick={() => handleGroupModeChange("YEAR")}
							className={cn(
								"px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest rounded-md transition-all cursor-pointer",
								bondGroupMode === "YEAR"
									? "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400"
									: "text-t-text-tertiary hover:text-t-text-secondary",
							)}
						>
							Wg roku
						</button>
						<button
							type="button"
							onClick={() => handleGroupModeChange("TYPE")}
							className={cn(
								"px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest rounded-md transition-all cursor-pointer",
								bondGroupMode === "TYPE"
									? "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400"
									: "text-t-text-tertiary hover:text-t-text-secondary",
							)}
						>
							Wg typu
						</button>
					</div>
				</div>

				<div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 custom-scrollbar">
					{isInitialLoading ? (
						<div className="h-full flex items-center justify-center gap-2 text-xs font-medium text-t-text-tertiary">
							<Loader2 className="w-4 h-4 animate-spin" />
							Wczytywanie konfiguracji...
						</div>
					) : sortedBondGroups.length === 0 ? (
						<p className="text-center text-xs text-t-text-tertiary py-10">
							Brak serii spełniających kryteria wyszukiwania.
						</p>
					) : (
						sortedBondGroups.map((groupKey) => {
							const isOpen = openBondGroups.includes(groupKey);
							const sortedRows = [...groupedBonds[groupKey]].sort((a, b) =>
								compareSeriesCodesDesc(a.seriesCode, b.seriesCode),
							);

							return (
								<div
									key={groupKey}
									className="border border-t-border-subtle rounded-xl overflow-hidden"
								>
									<button
										type="button"
										onClick={() => toggleBondGroup(groupKey)}
										className="w-full flex justify-between items-center bg-black/[0.03] dark:bg-white/[0.03] p-3 text-xs font-bold text-t-text-primary transition-colors hover:bg-t-hover cursor-pointer"
									>
										<div className="flex items-center gap-2">
											{isOpen ? (
												<ChevronDown size={15} className="text-emerald-500" />
											) : (
												<ChevronRight size={15} className="text-emerald-500" />
											)}
											<span>
												{bondGroupMode === "YEAR"
													? `ROK ZAPADALNOŚCI: ${groupKey}`
													: `TYP OBLIGACJI: ${groupKey}`}
											</span>
										</div>
										<span className="text-[10px] text-t-text-tertiary uppercase tracking-widest tabular-nums">
											{sortedRows.length} serii
										</span>
									</button>
									{isOpen && (
										<div className="flex flex-col">
											{sortedRows.map((conf) => {
												const isConfirming = confirmDeleteBondId === conf.id;
												const isDeleting = deletingBondId === conf.id;
												return (
													<div
														key={conf.id}
														className="flex justify-between items-center px-3 py-2.5 border-t border-t-border-subtle hover:bg-t-hover transition-colors"
													>
														<span className="font-mono text-xs font-bold text-t-text-primary bg-black/5 dark:bg-white/5 px-2 py-1 rounded border border-t-border-subtle">
															{conf.seriesCode}
														</span>
														<div className="flex items-center gap-3">
															<div className="flex flex-col items-end">
																<span className="font-mono text-xs font-bold text-t-text-primary tabular-nums">
																	{conf.firstYearRate.toFixed(2)}%
																</span>
																<span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-widest mt-0.5 tabular-nums">
																	{conf.margin !== null
																		? `Marża: ${conf.margin.toFixed(2)}%`
																		: "Stałe (brak marży)"}
																</span>
															</div>
															{isConfirming ? (
																<div className="flex items-center gap-1">
																	<button
																		type="button"
																		disabled={isDeleting}
																		onClick={() =>
																			handleDeleteBondConfig(conf.id)
																		}
																		className="inline-flex items-center gap-1 px-2 h-6 rounded bg-rose-600 hover:bg-rose-500 text-white text-[9px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
																	>
																		{isDeleting ? (
																			<Loader2 className="w-3 h-3 animate-spin" />
																		) : (
																			<Check className="w-3 h-3" />
																		)}
																		Usuń
																	</button>
																	<button
																		type="button"
																		aria-label="Anuluj usuwanie"
																		onClick={() => setConfirmDeleteBondId(null)}
																		className="p-1 text-t-text-tertiary hover:text-t-text-primary cursor-pointer"
																	>
																		<X className="w-3.5 h-3.5" />
																	</button>
																</div>
															) : (
																<button
																	type="button"
																	aria-label={`Usuń serię ${conf.seriesCode}`}
																	onClick={() =>
																		setConfirmDeleteBondId(conf.id)
																	}
																	className="text-t-text-tertiary hover:text-rose-500 transition-colors cursor-pointer"
																>
																	<Trash2 size={14} />
																</button>
															)}
														</div>
													</div>
												);
											})}
										</div>
									)}
								</div>
							);
						})
					)}
				</div>
			</div>
		</div>
	);
}
