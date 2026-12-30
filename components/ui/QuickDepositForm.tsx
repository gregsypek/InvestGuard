"use client";

import {
	AlertTriangle,
	Banknote,
	Calendar,
	CheckCircle,
	PlusCircle,
	Wallet,
} from "lucide-react";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addManualDeposit } from "@/lib/actions/transactions";
import { cn } from "@/lib/utils";

const getTodayLocalDate = (): string => {
	const now = new Date();
	const offsetMs = now.getTimezoneOffset() * 60_000;
	return new Date(now.getTime() - offsetMs).toISOString().split("T")[0];
};

export function QuickDepositForm({ portfolioId }: { portfolioId: string }) {
	const [isPending, startTransition] = useTransition();
	const [amount, setAmount] = useState("");
	const [dateStr, setDateStr] = useState(getTodayLocalDate);
	const [error, setError] = useState<string | null>(null);
	const [success, setSuccess] = useState<string | null>(null);

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		const val = parseFloat(amount);
		if (isNaN(val) || val <= 0) return;

		setError(null);
		setSuccess(null);

		const selectedDate = dateStr ? new Date(dateStr) : new Date();

		startTransition(async () => {
			const result = await addManualDeposit({
				portfolioId,
				amount: val,
				date: selectedDate,
				description: "Ręczne zasilenie portfela",
			});

			if (result.success) {
				setAmount("");
				setSuccess("Wpłata została zaksięgowana!");
			} else {
				setError("Coś poszło nie tak. Spróbuj ponownie.");
			}
		});
	};

	const inputStyles =
		"h-11 bg-black/5 dark:bg-white/5 border border-t-border-subtle hover:border-t-border focus:border-emerald-500 rounded-xl text-sm font-medium text-t-text-primary transition-colors disabled:opacity-50 disabled:cursor-not-allowed";

	return (
		<div className="flex flex-col gap-4 p-4 sm:p-6 bg-t-bg-panel rounded-2xl border border-t-border shadow-sm animate-in fade-in duration-300">
			<div className="flex flex-col sm:flex-row flex-wrap items-center gap-4 sm:gap-6">
				<div className="flex shrink-0 items-center justify-center w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 shadow-inner">
					<Wallet className="w-6 h-6 sm:w-7 sm:h-7 text-emerald-500" />
				</div>

				<div className="flex flex-col flex-1 w-full gap-1 text-center sm:text-left min-w-[140px]">
					<h3 className="text-sm font-bold uppercase tracking-widest text-t-text-primary">
						Wpłata Gotówkowa
					</h3>
					<p className="text-[10px] font-bold text-t-text-tertiary uppercase tracking-widest leading-relaxed">
						Zasil portfel wolnymi środkami
					</p>
				</div>

				<form
					onSubmit={handleSubmit}
					className="flex flex-col sm:flex-row items-stretch sm:items-center w-full lg:w-auto gap-3 shrink-0"
				>
					<div className="relative w-full sm:w-40 flex-1">
						<span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-t-text-tertiary pointer-events-none">
							<Calendar className="w-4 h-4" />
						</span>
						<Input
							type="date"
							value={dateStr}
							onChange={(e) => setDateStr(e.target.value)}
							max={getTodayLocalDate()}
							className={cn(inputStyles, "pl-10 pr-3 font-mono w-full")}
							required
						/>
					</div>

					<div className="relative w-full sm:w-40 flex-1">
						<span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-t-text-tertiary pointer-events-none">
							<Banknote className="w-4 h-4" />
						</span>
						<Input
							type="number"
							inputMode="numeric"
							step="1"
							min="1"
							placeholder="Pełne PLN"
							value={amount}
							onChange={(e) => {
								const onlyNumbers = e.target.value.replace(/[^0-9]/g, "");
								setAmount(onlyNumbers);
							}}
							className={cn(inputStyles, "pl-10 pr-12 font-mono w-full")}
							required
						/>
						<span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary pointer-events-none">
							PLN
						</span>
					</div>

					<Button
						type="submit"
						disabled={isPending || !amount || Number(amount) <= 0}
						className="w-full sm:w-auto h-11 px-6 rounded-xl font-bold uppercase tracking-widest text-[10px] bg-emerald-600 hover:bg-emerald-500 text-white shadow-md transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed shrink-0 cursor-pointer"
					>
						{isPending ? (
							<div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
						) : (
							<PlusCircle className="w-4 h-4" />
						)}
						{isPending ? "Przetwarzanie..." : "Zasil"}
					</Button>
				</form>
			</div>

			{(error || success) && (
				<div className="w-full pt-3 mt-1 border-t border-t-border-subtle animate-in slide-in-from-top-2">
					{error && (
						<div className="flex items-center justify-center gap-3 p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-600 dark:text-rose-400 text-[10px] font-bold uppercase tracking-widest text-center">
							<AlertTriangle className="h-4 w-4 shrink-0" />
							{error}
						</div>
					)}
					{success && (
						<div className="flex items-center justify-center gap-3 p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-600 dark:text-emerald-400 text-[10px] font-bold uppercase tracking-widest text-center">
							<CheckCircle className="h-4 w-4 shrink-0" />
							{success}
						</div>
					)}
				</div>
			)}
		</div>
	);
}
