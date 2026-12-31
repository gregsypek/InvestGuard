"use client";

import {
	AlertDialog,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { CheckCircle2, Eye, EyeOff, Loader2, Lock } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { changeUserPassword } from "@/app/actions/user";
import { toast } from "sonner";

export function ChangePasswordModal({ hasPassword }: { hasPassword: boolean }) {
	const baseId = useId();
	const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	const [isOpen, setIsOpen] = useState(false);
	const [isLoading, setIsLoading] = useState(false);
	const [oldPassword, setOldPassword] = useState("");
	const [newPassword, setNewPassword] = useState("");
	const [confirmPassword, setConfirmPassword] = useState("");
	const [showPasswords, setShowPasswords] = useState(false);
	const [error, setError] = useState("");
	const [success, setSuccess] = useState(false);

	const clearCloseTimer = () => {
		if (closeTimerRef.current) {
			clearTimeout(closeTimerRef.current);
			closeTimerRef.current = null;
		}
	};

	const resetFields = () => {
		setOldPassword("");
		setNewPassword("");
		setConfirmPassword("");
		setShowPasswords(false);
		setError("");
		setSuccess(false);
	};

	useEffect(() => {
		return () => clearCloseTimer();
	}, []);

	const handleOpenChange = (open: boolean) => {
		if (isLoading && !open) return;
		if (!open) {
			clearCloseTimer();
			resetFields();
		}
		setIsOpen(open);
	};

	const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
		e.preventDefault();
		if (isLoading) return;
		setError("");

		if (!oldPassword) {
			setError("Podaj obecne hasło.");
			return;
		}
		if (newPassword.length < 6) {
			setError("Nowe hasło musi mieć co najmniej 6 znaków.");
			return;
		}
		if (newPassword === oldPassword) {
			setError("Nowe hasło musi różnić się od obecnego.");
			return;
		}
		if (newPassword !== confirmPassword) {
			setError("Nowe hasła nie są identyczne.");
			return;
		}

		setIsLoading(true);
		try {
			await changeUserPassword(oldPassword, newPassword);
			setSuccess(true);
			toast.success("Hasło zostało pomyślnie zmienione.");

			clearCloseTimer();
			closeTimerRef.current = setTimeout(() => {
				setIsOpen(false);
				resetFields();
				closeTimerRef.current = null;
			}, 1600);
		} catch (err: unknown) {
			const message =
				err instanceof Error
					? err.message
					: "Wystąpił błąd podczas zmiany hasła.";
			setError(message);
		} finally {
			setIsLoading(false);
		}
	};

	const inputType = showPasswords ? "text" : "password";
	const inputStyles =
		"w-full h-11 px-4 pr-11 rounded-xl border border-t-border-subtle bg-black/5 dark:bg-white/5 text-sm text-t-text-primary focus:outline-none focus:ring-2 focus:ring-theme-primary/40 focus:border-theme-primary transition-all placeholder:text-t-text-tertiary disabled:opacity-50";
	const labelStyles =
		"block text-[10px] font-bold uppercase tracking-widest text-t-text-secondary mb-1.5";

	return (
		<AlertDialog open={isOpen} onOpenChange={handleOpenChange}>
			<AlertDialogTrigger asChild>
				<button
					type="button"
					disabled={!hasPassword}
					className="h-10 px-4 bg-black/5 dark:bg-white/5 border border-t-border-subtle rounded-xl text-xs font-bold text-t-text-primary hover:bg-black/10 dark:hover:bg-white/10 hover:border-theme-primary/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
				>
					{hasPassword ? "Zmień hasło" : "Konto Google"}
				</button>
			</AlertDialogTrigger>

			<AlertDialogContent className="bg-t-bg-panel border border-t-border-subtle shadow-2xl overflow-hidden sm:rounded-2xl max-w-md">
				<div className="absolute top-0 left-0 w-full h-1 bg-linear-to-r from-theme-primary/0 via-theme-primary/60 to-theme-primary/0" />

				<form onSubmit={handleSubmit} className="p-2 space-y-5">
					<AlertDialogHeader>
						<div className="flex items-center gap-3">
							<div className="w-10 h-10 rounded-xl bg-theme-primary/10 border border-theme-border flex items-center justify-center shrink-0">
								<Lock className="w-5 h-5 text-theme-primary" />
							</div>
							<AlertDialogTitle className="text-lg font-black tracking-tight text-t-text-primary">
								Zmień hasło
							</AlertDialogTitle>
						</div>
						<AlertDialogDescription className="text-xs sm:text-sm font-medium text-t-text-tertiary leading-relaxed pt-2">
							Wprowadź obecne hasło, a następnie zdefiniuj i powtórz nowe.
						</AlertDialogDescription>
					</AlertDialogHeader>

					{success ? (
						<div className="py-8 flex flex-col items-center justify-center gap-3 text-emerald-500 animate-in zoom-in duration-200">
							<CheckCircle2 className="w-12 h-12" />
							<p className="font-bold text-sm">Hasło zostało zmienione.</p>
						</div>
					) : (
						<div className="space-y-3.5">
							<div>
								<label htmlFor={`${baseId}-old`} className={labelStyles}>
									Obecne hasło
								</label>
								<div className="relative">
									<input
										id={`${baseId}-old`}
										type={inputType}
										autoComplete="current-password"
										placeholder="Wpisz obecne hasło"
										required
										disabled={isLoading}
										value={oldPassword}
										onChange={(e) => {
											setOldPassword(e.target.value);
											if (error) setError("");
										}}
										className={inputStyles}
									/>
									<button
										type="button"
										onClick={() => setShowPasswords((prev) => !prev)}
										aria-label={showPasswords ? "Ukryj hasła" : "Pokaż hasła"}
										className="absolute right-3 top-1/2 -translate-y-1/2 text-t-text-tertiary hover:text-t-text-primary transition-colors cursor-pointer"
									>
										{showPasswords ? (
											<EyeOff className="w-4 h-4" />
										) : (
											<Eye className="w-4 h-4" />
										)}
									</button>
								</div>
							</div>

							<div>
								<label htmlFor={`${baseId}-new`} className={labelStyles}>
									Nowe hasło
								</label>
								<input
									id={`${baseId}-new`}
									type={inputType}
									autoComplete="new-password"
									placeholder="Min. 6 znaków"
									required
									minLength={6}
									disabled={isLoading}
									value={newPassword}
									onChange={(e) => {
										setNewPassword(e.target.value);
										if (error) setError("");
									}}
									className={`${inputStyles} pr-4`}
								/>
							</div>

							<div>
								<label htmlFor={`${baseId}-confirm`} className={labelStyles}>
									Powtórz nowe hasło
								</label>
								<input
									id={`${baseId}-confirm`}
									type={inputType}
									autoComplete="new-password"
									placeholder="Wpisz ponownie nowe hasło"
									required
									minLength={6}
									disabled={isLoading}
									value={confirmPassword}
									onChange={(e) => {
										setConfirmPassword(e.target.value);
										if (error) setError("");
									}}
									className={`${inputStyles} pr-4`}
								/>
							</div>

							{error && (
								<p className="text-xs text-rose-500 font-semibold text-center px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/20">
									{error}
								</p>
							)}
						</div>
					)}

					{!success && (
						<AlertDialogFooter className="flex sm:justify-end gap-2.5 pt-4 border-t border-t-border-subtle">
							<AlertDialogCancel
								type="button"
								disabled={isLoading}
								className="mt-0 h-11 px-5 rounded-xl border-t-border-subtle bg-black/5 dark:bg-white/5 hover:bg-t-hover text-t-text-secondary font-bold uppercase tracking-widest text-[10px] transition-colors cursor-pointer"
							>
								Anuluj
							</AlertDialogCancel>
							<Button
								type="submit"
								disabled={
									isLoading || !oldPassword || !newPassword || !confirmPassword
								}
								className="h-11 px-6 rounded-xl bg-theme-primary hover:opacity-90 text-white shadow-md font-bold uppercase tracking-widest text-[10px] transition-all flex items-center gap-2 cursor-pointer"
							>
								{isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
								{isLoading ? "Zapisywanie..." : "Zapisz zmianę"}
							</Button>
						</AlertDialogFooter>
					)}
				</form>
			</AlertDialogContent>
		</AlertDialog>
	);
}
