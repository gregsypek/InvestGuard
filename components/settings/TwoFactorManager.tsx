"use client";

import {
	AlertDialog,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AlertTriangle, Loader2, ShieldCheck, Smartphone } from "lucide-react";
import {
	disableTwoFactor,
	setupTwoFactor,
	verifyAndEnableTwoFactor,
} from "@/app/actions/2fa";
import { useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

export function TwoFactorManager({
	initialEnabled = false,
}: {
	initialEnabled?: boolean;
}) {
	const router = useRouter();
	const codeInputId = useId();
	const setupRequestIdRef = useRef(0);

	const [isSetupOpen, setIsSetupOpen] = useState(false);
	const [code, setCode] = useState("");
	const [qrCodeUrl, setQrCodeUrl] = useState<string | null>(null);
	const [isDisableModalOpen, setIsDisableModalOpen] = useState(false);
	const [isLoading, setIsLoading] = useState(false);
	const [isSetupComplete, setIsSetupComplete] = useState(initialEnabled);

	const handleSetupOpenChange = (open: boolean) => {
		if (isLoading && !open) return;
		if (!open) {
			setupRequestIdRef.current += 1;
			setCode("");
			setQrCodeUrl(null);
		}
		setIsSetupOpen(open);
	};

	const handleDisableOpenChange = (open: boolean) => {
		if (isLoading && !open) return;
		setIsDisableModalOpen(open);
	};

	const handleOpenSetup = async () => {
		const requestId = ++setupRequestIdRef.current;
		setCode("");
		setQrCodeUrl(null);
		setIsSetupOpen(true);
		setIsLoading(true);

		try {
			const res = await setupTwoFactor();
			if (setupRequestIdRef.current !== requestId) return;

			if (!res?.qrCodeDataUrl) {
				throw new Error("Brak wygenerowanego kodu QR.");
			}
			setQrCodeUrl(res.qrCodeDataUrl);
		} catch {
			if (setupRequestIdRef.current !== requestId) return;
			toast.error("Nie udało się wygenerować kodu QR.");
			setIsSetupOpen(false);
		} finally {
			if (setupRequestIdRef.current === requestId) {
				setIsLoading(false);
			}
		}
	};

	const handleVerify = async (e: React.FormEvent<HTMLFormElement>) => {
		e.preventDefault();
		if (isLoading) return;

		if (code.length !== 6) {
			toast.error("Kod weryfikacyjny musi składać się z 6 cyfr.");
			return;
		}

		setIsLoading(true);
		try {
			await verifyAndEnableTwoFactor(code);
			setIsSetupComplete(true);
			setIsSetupOpen(false);
			setCode("");
			setQrCodeUrl(null);
			toast.success("Uwierzytelnianie 2FA zostało pomyślnie włączone.");
			router.refresh();
		} catch (err: unknown) {
			const message =
				err instanceof Error ? err.message : "Błędny kod. Spróbuj ponownie.";
			toast.error(message);
		} finally {
			setIsLoading(false);
		}
	};

	const handleDisable = async () => {
		if (isLoading) return;

		setIsLoading(true);
		try {
			await disableTwoFactor();
			setIsSetupComplete(false);
			setIsDisableModalOpen(false);
			toast.info("Zabezpieczenie 2FA zostało wyłączone.");
			router.refresh();
		} catch {
			toast.error("Wystąpił błąd podczas wyłączania 2FA.");
		} finally {
			setIsLoading(false);
		}
	};

	return (
		<>
			<div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 sm:p-5 rounded-2xl bg-t-bg-panel border border-t-border-subtle hover:border-theme-primary/40 transition-colors group gap-4">
				<div className="flex items-center gap-4 min-w-0">
					<div
						className={cn(
							"w-12 h-12 rounded-xl flex items-center justify-center border transition-colors shrink-0",
							isSetupComplete
								? "bg-emerald-500/10 border-emerald-500/30 text-emerald-500"
								: "bg-black/5 dark:bg-white/5 border-t-border-subtle text-t-text-tertiary group-hover:text-theme-primary group-hover:border-theme-border",
						)}
					>
						<ShieldCheck className="w-6 h-6" />
					</div>
					<div className="min-w-0">
						<div className="flex flex-wrap items-center gap-2">
							<p className="text-sm font-bold text-t-text-primary">
								Aplikacja Authenticator (2FA)
							</p>
							<span
								className={cn(
									"px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-widest border",
									isSetupComplete
										? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25"
										: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25",
								)}
							>
								{isSetupComplete ? "Aktywne" : "Wyłączone"}
							</span>
						</div>
						<p className="text-xs font-medium text-t-text-tertiary mt-1 leading-relaxed max-w-md">
							{isSetupComplete
								? "Konto jest chronione jednorazowymi kodami z aplikacji."
								: "Zabezpiecz konto za pomocą Google Authenticator lub Authy."}
						</p>
					</div>
				</div>

				<button
					type="button"
					onClick={
						isSetupComplete
							? () => setIsDisableModalOpen(true)
							: handleOpenSetup
					}
					disabled={isLoading}
					className={cn(
						"w-full sm:w-auto shrink-0 h-10 px-5 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all cursor-pointer disabled:opacity-50",
						isSetupComplete
							? "bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 border border-rose-500/25"
							: "bg-theme-primary hover:opacity-90 text-white shadow-md",
					)}
				>
					{isSetupComplete ? "Wyłącz 2FA" : "Skonfiguruj"}
				</button>
			</div>

			{/* Setup modal */}
			<AlertDialog open={isSetupOpen} onOpenChange={handleSetupOpenChange}>
				<AlertDialogContent className="bg-t-bg-panel border border-t-border-subtle shadow-2xl overflow-hidden sm:rounded-2xl max-w-md">
					<div className="absolute top-0 left-0 w-full h-1 bg-linear-to-r from-theme-primary/0 via-theme-primary/60 to-theme-primary/0" />

					<form onSubmit={handleVerify} className="p-2 space-y-5">
						<AlertDialogHeader>
							<div className="flex items-center gap-3">
								<div className="w-10 h-10 rounded-xl bg-theme-primary/10 border border-theme-border flex items-center justify-center shrink-0">
									<Smartphone className="w-5 h-5 text-theme-primary" />
								</div>
								<AlertDialogTitle className="text-lg font-black tracking-tight text-t-text-primary">
									Konfiguracja 2FA
								</AlertDialogTitle>
							</div>
							<AlertDialogDescription className="text-xs sm:text-sm font-medium text-t-text-tertiary leading-relaxed pt-2">
								1. Otwórz aplikację Authenticator na telefonie.
								<br />
								2. Zeskanuj kod QR, aby połączyć konto.
							</AlertDialogDescription>
						</AlertDialogHeader>

						<div className="flex justify-center py-2">
							<div className="w-48 h-48 bg-white rounded-2xl p-2.5 border border-slate-200 flex items-center justify-center shadow-inner overflow-hidden">
								{qrCodeUrl ? (
									<Image
										src={qrCodeUrl}
										alt="Kod QR do konfiguracji 2FA"
										width={176}
										height={176}
										unoptimized
										className="rounded-lg"
									/>
								) : (
									<Loader2 className="w-8 h-8 text-slate-300 animate-spin" />
								)}
							</div>
						</div>

						<div className="space-y-2">
							<label
								htmlFor={codeInputId}
								className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary block"
							>
								3. Wpisz 6-cyfrowy kod z aplikacji
							</label>
							<input
								id={codeInputId}
								type="text"
								inputMode="numeric"
								autoComplete="one-time-code"
								maxLength={6}
								placeholder="000000"
								required
								disabled={isLoading || !qrCodeUrl}
								value={code}
								onChange={(e) =>
									setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
								}
								className="w-full h-12 px-4 pl-[calc(1rem+0.4em)] rounded-xl border border-t-border-subtle bg-black/5 dark:bg-white/5 text-center text-2xl font-mono tracking-[0.4em] tabular-nums text-t-text-primary focus:outline-none focus:ring-2 focus:ring-theme-primary/40 focus:border-theme-primary transition-all placeholder:text-t-text-tertiary/30 disabled:opacity-50"
							/>
						</div>

						<AlertDialogFooter className="flex sm:justify-end gap-2.5 pt-4 border-t border-t-border-subtle">
							<AlertDialogCancel
								type="button"
								disabled={isLoading}
								className="mt-0 h-11 px-5 rounded-xl border-t-border-subtle bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 text-t-text-secondary font-bold uppercase tracking-widest text-[10px] transition-colors cursor-pointer"
							>
								Anuluj
							</AlertDialogCancel>
							<Button
								type="submit"
								disabled={isLoading || !qrCodeUrl || code.length !== 6}
								className="h-11 px-6 rounded-xl bg-theme-primary hover:opacity-90 text-white shadow-md font-bold uppercase tracking-widest text-[10px] transition-all flex items-center gap-2 cursor-pointer"
							>
								{isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
								{isLoading ? "Weryfikacja..." : "Włącz 2FA"}
							</Button>
						</AlertDialogFooter>
					</form>
				</AlertDialogContent>
			</AlertDialog>

			{/* Disable confirmation modal */}
			<AlertDialog
				open={isDisableModalOpen}
				onOpenChange={handleDisableOpenChange}
			>
				<AlertDialogContent className="bg-t-bg-panel border border-rose-500/25 shadow-2xl shadow-rose-900/20 overflow-hidden sm:rounded-2xl max-w-md">
					<div className="absolute top-0 left-0 w-full h-1 bg-linear-to-r from-rose-500/0 via-rose-500/60 to-rose-500/0" />

					<div className="p-2 space-y-5">
						<AlertDialogHeader>
							<div className="flex items-center gap-3">
								<div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center shrink-0">
									<AlertTriangle className="w-5 h-5 text-rose-500" />
								</div>
								<AlertDialogTitle className="text-lg font-black tracking-tight text-t-text-primary">
									Wyłącz 2FA
								</AlertDialogTitle>
							</div>
							<AlertDialogDescription className="text-xs sm:text-sm font-medium text-t-text-tertiary leading-relaxed pt-2">
								Czy na pewno chcesz wyłączyć uwierzytelnianie dwuetapowe (2FA)?
								Obniży to poziom ochrony Twojego konta.
							</AlertDialogDescription>
						</AlertDialogHeader>

						<AlertDialogFooter className="flex sm:justify-end gap-2.5 pt-4 border-t border-t-border-subtle">
							<AlertDialogCancel
								type="button"
								disabled={isLoading}
								className="mt-0 h-11 px-5 rounded-xl border-t-border-subtle bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 text-t-text-secondary font-bold uppercase tracking-widest text-[10px] transition-colors cursor-pointer"
							>
								Anuluj
							</AlertDialogCancel>
							<Button
								type="button"
								onClick={handleDisable}
								disabled={isLoading}
								className="h-11 px-6 rounded-xl bg-rose-600 hover:bg-rose-500 text-white shadow-md font-bold uppercase tracking-widest text-[10px] transition-all flex items-center gap-2 cursor-pointer"
							>
								{isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
								{isLoading ? "Wyłączanie..." : "Tak, wyłącz 2FA"}
							</Button>
						</AlertDialogFooter>
					</div>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
}
