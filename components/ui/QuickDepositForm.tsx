"use client";

import {
	AlertTriangle,
	Banknote,
	Calendar,
	CheckCircle,
	Loader2,
	PlusCircle,
	Wallet,
} from "lucide-react";
import { useState, useSyncExternalStore, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addManualDeposit } from "@/lib/actions/transactions";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/utils/format-currency";
import { useRouter } from "next/navigation";

const getTodayLocalDate = (): string => {
	const now = new Date();
	const offsetMs = now.getTimezoneOffset() * 60_000;
	return new Date(now.getTime() - offsetMs).toISOString().split("T")[0];
};

const formatDatePl = (isoDate: string): string => {
	if (!isoDate) return "---";
	const parsed = new Date(`${isoDate}T00:00:00.000Z`);
	if (Number.isNaN(parsed.getTime())) return "---";
	return parsed.toLocaleDateString("pl-PL", {
		day: "2-digit",
		month: "2-digit",
		year: "numeric",
	});
};

// Stable module-level callbacks for SSR-safe local date reading
const emptySubscribe = () => () => {};
const getEmptySnapshot = () => "";

export function QuickDepositForm({ portfolioId }: { portfolioId: string }) {
	const router = useRouter();
	const [isPending, startTransition] = useTransition();
	const [amount, setAmount] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [success, setSuccess] = useState<string | null>(null);

	// Avoid hydration mismatch and react-hooks/set-state-in-effect warnings
	const todayDate = useSyncExternalStore(
		emptySubscribe,
		getTodayLocalDate,
		getEmptySnapshot,
	);
	const [selectedDateStr, setSelectedDateStr] = useState<string | null>(null);
	const dateStr = selectedDateStr ?? todayDate;

	const parsedAmount = amount.trim() === "" ? 0 : Number(amount);
	const hasValidAmount = Number.isFinite(parsedAmount) && parsedAmount > 0;

	const handleAmountChange = (rawValue: string) => {
		// Normalize spaces and Polish comma decimal separator so pasted "1 500,50" never becomes 150050
		const normalized = rawValue.replace(/\s+/g, "").replace(",", ".");
		if (normalized === "" || /^\d*(\.\d{0,2})?$/.test(normalized)) {
			setAmount(normalized);
			if (error) setError(null);
			if (success) setSuccess(null);
		}
	};

	const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
		e.preventDefault();
		if (isPending) return;

		if (!hasValidAmount) {
			setError("Podaj poprawną kwotę większą od 0 PLN.");
			setSuccess(null);
			return;
		}
		if (!dateStr) {
			setError("Wybierz datę wpłaty.");
			setSuccess(null);
			return;
		}
		if (todayDate && dateStr > todayDate) {
			setError("Data wpłaty nie może być z przyszłości.");
			setSuccess(null);
			return;
		}

		const selectedDate = new Date(`${dateStr}T00:00:00.000Z`);
		if (Number.isNaN(selectedDate.getTime())) {
			setError("Nieprawidłowy format daty.");
			setSuccess(null);
			return;
		}

		setError(null);
		setSuccess(null);

		startTransition(async () => {
			try {
				const result = await addManualDeposit({
					portfolioId,
					amount: Number(parsedAmount.toFixed(2)),
					date: selectedDate,
					description: "Ręczne zasilenie portfela",
				});

				if (result?.success) {
					const formatted = formatCurrency(parsedAmount);
					setAmount("");
					setSuccess(
						`Wpłata ${formatted} PLN (${formatDatePl(dateStr)}) została zaksięgowana.`,
					);
					router.refresh();
				} else {
					setError("Coś poszło nie tak. Spróbuj ponownie.");
				}
			} catch {
				setError("Wystąpił błąd połączenia podczas księgowania wpłaty.");
			}
		});
	};

	const inputStyles =
		"h-11 w-full bg-black/5 dark:bg-white/5 border border-t-border-subtle hover:border-t-border focus:border-emerald-500 rounded-xl text-sm font-medium text-t-text-primary transition-colors disabled:opacity-50 disabled:cursor-not-allowed";

	return (
		<div className="flex flex-col gap-4 p-4 sm:p-5 bg-t-bg-panel rounded-2xl border border-t-border shadow-sm animate-in fade-in duration-300">
			<div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 xl:gap-6">
				{/* Header info */}
				<div className="flex items-center gap-3.5 min-w-0">
					<div className="flex shrink-0 items-center justify-center w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/20 shadow-inner">
						<Wallet className="w-5 h-5 sm:w-6 sm:h-6 text-emerald-500" />
					</div>
					<div className="min-w-0">
						<h3 className="text-sm font-bold uppercase tracking-widest text-t-text-primary leading-tight">
							Wpłata gotówkowa
						</h3>
						<p className="text-[10px] font-bold text-t-text-tertiary uppercase tracking-widest mt-1 leading-snug">
							Zasil portfel wolnymi środkami w PLN
						</p>
					</div>
				</div>

				{/* Inline form */}
				<form
					onSubmit={handleSubmit}
					className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3 w-full xl:w-auto shrink-0"
				>
					<div className="flex flex-col gap-1.5 w-full sm:w-44">
						<label
							htmlFor="quick-deposit-date"
							className="text-[9px] font-black uppercase tracking-widest text-t-text-secondary leading-none"
						>
							Data wpłaty
						</label>
						<div className="relative">
							<Calendar className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-t-text-tertiary pointer-events-none" />
							<Input
								id="quick-deposit-date"
								type="date"
								value={dateStr}
								max={todayDate || undefined}
								disabled={isPending}
								onChange={(e) => {
									setSelectedDateStr(e.target.value);
									if (error) setError(null);
								}}
								className={cn(inputStyles, "pl-10 pr-3 font-mono tabular-nums")}
								required
							/>
						</div>
					</div>

					<div className="flex flex-col gap-1.5 w-full sm:w-48">
						<label
							htmlFor="quick-deposit-amount"
							className="text-[9px] font-black uppercase tracking-widest text-t-text-secondary leading-none"
						>
							Kwota zasilenia
						</label>
						<div className="relative">
							<Banknote className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-t-text-tertiary pointer-events-none" />
							<Input
								id="quick-deposit-amount"
								type="text"
								inputMode="decimal"
								placeholder="np. 1500,00"
								value={amount}
								disabled={isPending}
								onChange={(e) => handleAmountChange(e.target.value)}
								className={cn(
									inputStyles,
									"pl-10 pr-12 font-mono tabular-nums",
								)}
								required
							/>
							<span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary pointer-events-none">
								PLN
							</span>
						</div>
					</div>

					<Button
						type="submit"
						disabled={isPending || !hasValidAmount || !dateStr}
						className="w-full sm:w-auto sm:min-w-[140px] h-11 px-6 rounded-xl font-bold uppercase tracking-widest text-[10px] bg-emerald-600 hover:bg-emerald-500 text-white shadow-md transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed shrink-0 cursor-pointer"
					>
						{isPending ? (
							<Loader2 className="w-4 h-4 animate-spin" />
						) : (
							<PlusCircle className="w-4 h-4" />
						)}
						{isPending ? "Księgowanie..." : "Zasil"}
					</Button>
				</form>
			</div>

			{/* Subtle preview before submit */}
			{hasValidAmount && !error && !success && (
				<div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-t-border-subtle text-[11px] text-t-text-tertiary">
					<span>Podgląd operacji przed zapisem</span>
					<span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
						+{formatCurrency(parsedAmount)} PLN · {formatDatePl(dateStr)}
					</span>
				</div>
			)}

			{/* Feedback banner */}
			{(error || success) && (
				<div className="w-full pt-3 border-t border-t-border-subtle animate-in slide-in-from-top-1 duration-200">
					{error && (
						<div className="flex items-center gap-2.5 px-3.5 py-2.5 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-600 dark:text-rose-400 text-[11px] font-bold">
							<AlertTriangle className="h-4 w-4 shrink-0" />
							<span>{error}</span>
						</div>
					)}
					{success && (
						<div className="flex items-center gap-2.5 px-3.5 py-2.5 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-600 dark:text-emerald-400 text-[11px] font-bold">
							<CheckCircle className="h-4 w-4 shrink-0" />
							<span>{success}</span>
						</div>
					)}
				</div>
			)}
		</div>
	);
}
