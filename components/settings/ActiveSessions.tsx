"use client";

import {
	AlertCircle,
	Globe,
	Laptop,
	Loader2,
	LogOut,
	RefreshCw,
	ShieldAlert,
	Smartphone,
} from "lucide-react";
import {
	AlertDialog,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
	getActiveSessions,
	revokeOtherSessions,
	revokeSingleSession,
} from "@/app/actions/sessions";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface ActiveSessionItem {
	id: string;
	device?: string | null;
	browser?: string | null;
	location?: string | null;
	ip?: string | null;
	lastActive?: string | null;
	type?: string | null;
	isCurrent: boolean;
}

const sortCurrentFirst = (items: ActiveSessionItem[]): ActiveSessionItem[] =>
	[...items].sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent));

export function ActiveSessions() {
	const [isOpen, setIsOpen] = useState(false);
	const [isRevokingAll, setIsRevokingAll] = useState(false);
	const [revokingId, setRevokingId] = useState<string | null>(null);
	const [isInitialLoading, setIsInitialLoading] = useState(true);
	const [isRefreshing, setIsRefreshing] = useState(false);
	const [fetchError, setFetchError] = useState<string | null>(null);
	const [sessions, setSessions] = useState<ActiveSessionItem[]>([]);

	const isBusy = isRevokingAll || revokingId !== null;

	const refreshSessions = useCallback(async (showSpinner = true) => {
		if (showSpinner) setIsRefreshing(true);
		setFetchError(null);

		try {
			const data = await getActiveSessions();
			setSessions(Array.isArray(data) ? sortCurrentFirst(data) : []);
		} catch (err: unknown) {
			console.error("Failed to load active sessions:", err);
			setFetchError("Nie udało się pobrać listy aktywnych sesji.");
		} finally {
			if (showSpinner) setIsRefreshing(false);
			setIsInitialLoading(false);
		}
	}, []);

	useEffect(() => {
		let cancelled = false;

		async function loadInitial() {
			try {
				const data = await getActiveSessions();
				if (cancelled) return;
				setSessions(Array.isArray(data) ? sortCurrentFirst(data) : []);
				setFetchError(null);
			} catch (err: unknown) {
				if (cancelled) return;
				console.error("Failed to load active sessions:", err);
				setFetchError("Nie udało się pobrać listy aktywnych sesji.");
			} finally {
				if (!cancelled) setIsInitialLoading(false);
			}
		}

		void loadInitial();

		return () => {
			cancelled = true;
		};
	}, []);

	const otherSessionsCount = useMemo(
		() => sessions.filter((s) => !s.isCurrent).length,
		[sessions],
	);

	const handleOpenChange = (open: boolean) => {
		if (isRevokingAll && !open) return;
		setIsOpen(open);
	};

	const handleRevokeOthers = async () => {
		if (isBusy) return;
		setIsRevokingAll(true);

		try {
			const res = await revokeOtherSessions();
			if (!res?.success) {
				toast.error(
					res?.error || "Nie udało się wylogować pozostałych urządzeń.",
				);
				return;
			}
			toast.success("Wylogowano ze wszystkich innych urządzeń.");
			setIsOpen(false);
			await refreshSessions(false);
		} catch (err: unknown) {
			const message =
				err instanceof Error
					? err.message
					: "Nie udało się wylogować pozostałych urządzeń.";
			toast.error(message);
		} finally {
			setIsRevokingAll(false);
		}
	};

	const handleRevokeSingle = async (id: string) => {
		if (isBusy) return;
		setRevokingId(id);

		try {
			const res = await revokeSingleSession(id);
			if (!res?.success) {
				toast.error(
					res?.error || "Nie udało się wylogować wybranego urządzenia.",
				);
				return;
			}
			toast.success("Urządzenie zostało wylogowane.");
			await refreshSessions(false);
		} catch (err: unknown) {
			const message =
				err instanceof Error
					? err.message
					: "Nie udało się wylogować wybranego urządzenia.";
			toast.error(message);
		} finally {
			setRevokingId(null);
		}
	};

	return (
		<>
			<div className="rounded-2xl bg-t-bg-panel border border-t-border-subtle overflow-hidden shadow-sm">
				{/* Section header */}
				<div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 border-b border-t-border-subtle bg-black/[0.03] dark:bg-white/[0.03]">
					<div className="flex items-start gap-3 min-w-0">
						<div className="p-2 rounded-xl bg-theme-primary/10 border border-theme-border shrink-0">
							<Globe className="w-4 h-4 text-theme-primary" />
						</div>
						<div className="min-w-0">
							<div className="flex flex-wrap items-center gap-2">
								<h3 className="text-sm font-black tracking-tight text-t-text-primary">
									Zalogowane urządzenia
								</h3>
								{!isInitialLoading && !fetchError && (
									<span className="px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/5 border border-t-border-subtle text-[9px] font-bold uppercase tracking-widest text-t-text-secondary tabular-nums">
										{sessions.length}
									</span>
								)}
							</div>
							<p className="text-xs font-medium text-t-text-tertiary mt-0.5 leading-snug">
								Lista urządzeń mających obecnie dostęp do Twojego konta.
							</p>
						</div>
					</div>

					<div className="flex items-center gap-2 shrink-0">
						<button
							type="button"
							onClick={() => void refreshSessions(true)}
							disabled={isInitialLoading || isRefreshing || isBusy}
							aria-label="Odśwież listę sesji"
							title="Odśwież listę sesji"
							className="h-9 w-9 rounded-xl border border-t-border-subtle bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 text-t-text-secondary flex items-center justify-center transition-colors disabled:opacity-50 cursor-pointer shrink-0"
						>
							<RefreshCw
								className={cn("w-3.5 h-3.5", isRefreshing && "animate-spin")}
							/>
						</button>

						{otherSessionsCount > 0 && (
							<button
								type="button"
								onClick={() => setIsOpen(true)}
								disabled={isBusy}
								className="flex-1 sm:flex-initial h-9 px-3.5 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-colors bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 border border-rose-500/25 flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
							>
								<LogOut className="w-3.5 h-3.5" />
								<span className="tabular-nums">
									Wyloguj inne ({otherSessionsCount})
								</span>
							</button>
						)}
					</div>
				</div>

				{/* Session list states */}
				{isInitialLoading ? (
					<div className="min-h-[180px] flex flex-col items-center justify-center gap-2 text-xs font-medium text-t-text-tertiary">
						<Loader2 className="w-5 h-5 text-theme-primary animate-spin" />
						<span>Ładowanie aktywnych sesji...</span>
					</div>
				) : fetchError ? (
					<div className="min-h-[180px] p-6 flex flex-col items-center justify-center gap-3 text-center">
						<div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-500">
							<AlertCircle className="w-5 h-5" />
						</div>
						<p className="text-xs sm:text-sm font-medium text-t-text-secondary">
							{fetchError}
						</p>
						<button
							type="button"
							onClick={() => void refreshSessions(true)}
							disabled={isRefreshing}
							className="h-9 px-4 rounded-xl border border-t-border-subtle bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 text-xs font-bold text-t-text-primary transition-colors cursor-pointer disabled:opacity-50"
						>
							Spróbuj ponownie
						</button>
					</div>
				) : sessions.length === 0 ? (
					<div className="min-h-[140px] p-8 flex items-center justify-center text-center text-t-text-tertiary text-xs sm:text-sm font-medium">
						Brak aktywnych sesji.
					</div>
				) : (
					<div className="divide-y divide-t-border-subtle/60">
						{sessions.map((session) => {
							const isRevokingThis = revokingId === session.id;
							const isDesktop = session.type === "desktop";

							return (
								<div
									key={session.id}
									className="p-4 sm:p-5 flex items-center justify-between gap-3 hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
								>
									<div className="flex items-start gap-3.5 min-w-0">
										<div
											className={cn(
												"w-10 h-10 rounded-xl flex items-center justify-center border shrink-0",
												session.isCurrent
													? "bg-emerald-500/10 border-emerald-500/25 text-emerald-500"
													: "bg-black/5 dark:bg-white/5 border-t-border-subtle text-t-text-tertiary",
											)}
										>
											{isDesktop ? (
												<Laptop className="w-5 h-5" />
											) : (
												<Smartphone className="w-5 h-5" />
											)}
										</div>

										<div className="min-w-0">
											<div className="flex flex-wrap items-center gap-2">
												<p className="text-sm font-bold text-t-text-primary truncate">
													{session.device || "Nieznane urządzenie"}
												</p>
												{session.isCurrent && (
													<span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[9px] font-bold uppercase tracking-wider border border-emerald-500/25 shrink-0">
														Obecna sesja
													</span>
												)}
											</div>
											<p className="text-xs font-medium text-t-text-secondary mt-0.5 truncate">
												{session.browser || "Nieznana przeglądarka"} ·{" "}
												<span className="text-t-text-tertiary">
													{session.location || "Nieznana lokalizacja"}
												</span>
											</p>
											<p className="text-[10px] font-medium text-t-text-tertiary mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
												<span className="inline-flex items-center gap-1.5">
													<span
														className={cn(
															"w-1.5 h-1.5 rounded-full shrink-0",
															session.isCurrent
																? "bg-emerald-500"
																: "bg-t-border-subtle",
														)}
													/>
													IP: {session.ip || "Brak danych"}
												</span>
												<span>·</span>
												<span>
													Aktywność: {session.lastActive || "Brak danych"}
												</span>
											</p>
										</div>
									</div>

									{!session.isCurrent && (
										<button
											type="button"
											onClick={() => void handleRevokeSingle(session.id)}
											disabled={isBusy}
											aria-label={`Wyloguj urządzenie ${session.device || ""}`.trim()}
											title="Wyloguj urządzenie"
											className="h-9 w-9 rounded-xl text-t-text-tertiary hover:text-rose-500 hover:bg-rose-500/10 flex items-center justify-center transition-colors disabled:opacity-50 cursor-pointer shrink-0"
										>
											{isRevokingThis ? (
												<Loader2 className="w-4 h-4 animate-spin text-rose-500" />
											) : (
												<LogOut className="w-4 h-4" />
											)}
										</button>
									)}
								</div>
							);
						})}
					</div>
				)}
			</div>

			{/* Confirm revoke other sessions modal */}
			<AlertDialog open={isOpen} onOpenChange={handleOpenChange}>
				<AlertDialogContent className="bg-t-bg-panel border border-rose-500/25 shadow-2xl shadow-rose-900/20 overflow-hidden sm:rounded-2xl max-w-md">
					<div className="absolute top-0 left-0 w-full h-1 bg-linear-to-r from-rose-500/0 via-rose-500/60 to-rose-500/0" />

					<div className="p-2 space-y-5">
						<AlertDialogHeader>
							<div className="flex items-center gap-3">
								<div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center shrink-0">
									<ShieldAlert className="w-5 h-5 text-rose-500" />
								</div>
								<AlertDialogTitle className="text-lg font-black tracking-tight text-t-text-primary">
									Wyloguj z innych urządzeń
								</AlertDialogTitle>
							</div>
							<AlertDialogDescription className="text-xs sm:text-sm font-medium text-t-text-tertiary leading-relaxed pt-2">
								Czy na pewno chcesz zakończyć wszystkie pozostałe sesje (
								<strong className="text-t-text-primary tabular-nums">
									{otherSessionsCount}
								</strong>
								)? Będziesz musiał zalogować się na nich ponownie. Obecna sesja
								pozostanie aktywna.
							</AlertDialogDescription>
						</AlertDialogHeader>

						<AlertDialogFooter className="flex sm:justify-end gap-2.5 pt-4 border-t border-t-border-subtle">
							<AlertDialogCancel
								type="button"
								disabled={isRevokingAll}
								className="mt-0 h-11 px-5 rounded-xl border-t-border-subtle bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 text-t-text-secondary font-bold uppercase tracking-widest text-[10px] transition-colors cursor-pointer"
							>
								Anuluj
							</AlertDialogCancel>
							<Button
								type="button"
								onClick={() => void handleRevokeOthers()}
								disabled={isRevokingAll}
								className="h-11 px-6 rounded-xl bg-rose-600 hover:bg-rose-500 text-white shadow-md font-bold uppercase tracking-widest text-[10px] transition-all flex items-center gap-2 cursor-pointer"
							>
								{isRevokingAll && <Loader2 className="h-4 w-4 animate-spin" />}
								{isRevokingAll ? "Wylogowywanie..." : "Zakończ inne sesje"}
							</Button>
						</AlertDialogFooter>
					</div>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
}
