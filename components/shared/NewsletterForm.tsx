"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import {
	NewsletterActionState,
	subscribeToNewsletter,
} from "@/lib/actions/newsletter.actions";
import { useActionState, useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const INITIAL_STATE: NewsletterActionState = {
	status: "idle",
	message: "",
};

export function NewsletterForm() {
	const [state, formAction, isPending] = useActionState(
		subscribeToNewsletter,
		INITIAL_STATE,
	);
	const formRef = useRef<HTMLFormElement>(null);

	// Reset input field after successful subscription
	useEffect(() => {
		if (state.status === "success") {
			formRef.current?.reset();
		}
	}, [state]);

	return (
		<div className="space-y-2 max-w-sm pt-1">
			<form ref={formRef} action={formAction} className="flex gap-2">
				<Input
					type="email"
					name="email"
					required
					disabled={isPending}
					placeholder="Twój adres email"
					aria-label="Twój adres email"
					className="h-9 rounded-xl bg-white/5 border-white/10 backdrop-blur-md focus-visible:ring-1 focus-visible:ring-theme-primary/50 text-xs text-slate-200 placeholder:text-slate-400"
				/>
				<Button
					type="submit"
					variant="outline"
					disabled={isPending}
					className="h-9 px-4 rounded-xl border-white/15 bg-white/10 hover:bg-white/15 text-slate-200 hover:text-white font-bold uppercase tracking-widest text-[10px] transition-colors shrink-0 cursor-pointer disabled:opacity-50"
				>
					{isPending ? (
						<Loader2 className="w-3.5 h-3.5 animate-spin" />
					) : (
						"Zapisz"
					)}
				</Button>
			</form>

			{state.status !== "idle" && (
				<p
					role="status"
					className={
						state.status === "success"
							? "flex items-center gap-1.5 text-[11px] text-emerald-400"
							: "text-[11px] text-rose-400"
					}
				>
					{state.status === "success" && (
						<CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
					)}
					<span>{state.message}</span>
				</p>
			)}
		</div>
	);
}
