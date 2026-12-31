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
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { deleteMyAccount } from "@/app/actions/user";
import { signOut } from "next-auth/react";
import { toast } from "sonner";

export function DeleteAccountTool({
	hasPassword,
	isTwoFactorEnabled,
}: {
	hasPassword: boolean;
	isTwoFactorEnabled: boolean;
}) {
	const inputId = useId();
	const [isDeleting, setIsDeleting] = useState(false);
	const [isOpen, setIsOpen] = useState(false);
	const [confirmValue, setConfirmValue] = useState("");
	const [error, setError] = useState("");

	const requiresAuth = hasPassword || isTwoFactorEnabled;
	const isConfirmValid = !requiresAuth
		? true
		: isTwoFactorEnabled
			? confirmValue.length === 6
			: confirmValue.length > 0;

	const handleOpenChange = (open: boolean) => {
		if (isDeleting && !open) return;
		if (!open) {
			setConfirmValue("");
			setError("");
		}
		setIsOpen(open);
	};

	const handleDelete = async (e: React.FormEvent<HTMLFormElement>) => {
		e.preventDefault();
		if (isDeleting) return;
		setError("");

		if (isTwoFactorEnabled && confirmValue.length !== 6) {
			setError("Wprowadź 6-cyfrowy kod z aplikacji Authenticator.");
			return;
		}
		if (!isTwoFactorEnabled && hasPassword && !confirmValue) {
			setError("Wprowadź swoje obecne hasło.");
			return;
		}

		setIsDeleting(true);
		try {
			await deleteMyAccount(confirmValue);
			toast.success("Konto zostało trwale usunięte.");
			await signOut({ callbackUrl: "/" });
		} catch (err: unknown) {
			const message =
				err instanceof Error
					? err.message
					: "Wystąpił błąd podczas usuwania konta.";
			setError(message);
			toast.error(message);
			setIsDeleting(false);
		}
	};

	return (
		<>
			<button
				type="button"
				onClick={() => setIsOpen(true)}
				disabled={isDeleting}
				className="w-full md:w-auto shrink-0 h-11 px-6 rounded-xl font-black uppercase text-[10px] tracking-widest bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center gap-2 transition-all shadow-lg shadow-rose-500/20 disabled:opacity-50 cursor-pointer"
			>
				{isDeleting ? (
					<Loader2 className="w-4 h-4 animate-spin" />
				) : (
					<Trash2 className="w-4 h-4" />
				)}
				{isDeleting ? "Usuwanie..." : "Usuń konto"}
			</button>

			<AlertDialog open={isOpen} onOpenChange={handleOpenChange}>
				<AlertDialogContent className="bg-t-bg-panel border border-rose-500/25 shadow-2xl shadow-rose-900/20 overflow-hidden sm:rounded-2xl max-w-md">
					<div className="absolute top-0 left-0 w-full h-1 bg-linear-to-r from-rose-500/0 via-rose-500/60 to-rose-500/0" />

					<form onSubmit={handleDelete} className="p-2 space-y-5">
						<AlertDialogHeader>
							<div className="flex items-center gap-3">
								<div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center shrink-0">
									<AlertTriangle className="w-5 h-5 text-rose-500" />
								</div>
								<AlertDialogTitle className="text-lg font-black tracking-tight text-t-text-primary">
									Potwierdź usunięcie konta
								</AlertDialogTitle>
							</div>
							<AlertDialogDescription className="text-xs sm:text-sm font-medium text-t-text-tertiary leading-relaxed pt-2">
								Ta operacja nieodwracalnie skasuje Twoje konto, ustawienia oraz{" "}
								<strong className="text-t-text-primary">
									całą historię portfeli i aktywów
								</strong>
								. Nie można jej cofnąć.
							</AlertDialogDescription>
						</AlertDialogHeader>

						{requiresAuth && (
							<div className="space-y-2">
								<label
									htmlFor={inputId}
									className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary block"
								>
									Autoryzacja ·{" "}
									{isTwoFactorEnabled ? "Wymagany kod 2FA" : "Wymagane hasło"}
								</label>
								<input
									id={inputId}
									type={isTwoFactorEnabled ? "text" : "password"}
									inputMode={isTwoFactorEnabled ? "numeric" : undefined}
									autoComplete={
										isTwoFactorEnabled ? "one-time-code" : "current-password"
									}
									maxLength={isTwoFactorEnabled ? 6 : undefined}
									disabled={isDeleting}
									placeholder={
										isTwoFactorEnabled
											? "000000"
											: "Wpisz swoje obecne hasło..."
									}
									value={confirmValue}
									onChange={(e) => {
										setConfirmValue(
											isTwoFactorEnabled
												? e.target.value.replace(/\D/g, "").slice(0, 6)
												: e.target.value,
										);
										if (error) setError("");
									}}
									className={cn(
										"w-full h-11 px-4 rounded-xl border border-rose-500/30 bg-rose-500/5 text-sm font-medium text-t-text-primary focus:outline-none focus:ring-2 focus:ring-rose-500/40 focus:border-rose-500 transition-all placeholder:text-t-text-tertiary/50 disabled:opacity-50",
										isTwoFactorEnabled &&
											"text-center font-mono text-lg tracking-[0.4em] pl-[calc(1rem+0.4em)] tabular-nums",
									)}
								/>
							</div>
						)}

						{error && (
							<p className="text-xs text-rose-500 font-semibold text-center px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/20">
								{error}
							</p>
						)}

						<AlertDialogFooter className="flex sm:justify-end gap-2.5 pt-4 border-t border-t-border-subtle">
							<AlertDialogCancel
								type="button"
								disabled={isDeleting}
								className="mt-0 h-11 px-5 rounded-xl border-t-border-subtle bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 text-t-text-secondary font-bold uppercase tracking-widest text-[10px] transition-colors cursor-pointer"
							>
								Anuluj
							</AlertDialogCancel>
							<Button
								type="submit"
								disabled={isDeleting || !isConfirmValid}
								className="h-11 px-6 rounded-xl bg-rose-600 hover:bg-rose-500 text-white shadow-md font-bold uppercase tracking-widest text-[10px] transition-all flex items-center gap-2 disabled:opacity-50 cursor-pointer"
							>
								{isDeleting && <Loader2 className="h-4 w-4 animate-spin" />}
								{isDeleting ? "Usuwanie..." : "Usuń bezpowrotnie"}
							</Button>
						</AlertDialogFooter>
					</form>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
}
