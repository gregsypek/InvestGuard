"use client";

import { Eye, EyeOff } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";

const STORAGE_KEY = "ig:privacy-hidden";
const CHANGE_EVENT = "ig-privacy-change";

function subscribe(callback: () => void) {
	const onStorage = (e: StorageEvent) => {
		if (e.key === null || e.key === STORAGE_KEY) callback();
	};
	window.addEventListener(CHANGE_EVENT, callback);
	window.addEventListener("storage", onStorage);
	return () => {
		window.removeEventListener(CHANGE_EVENT, callback);
		window.removeEventListener("storage", onStorage);
	};
}

function getSnapshot(): boolean {
	try {
		return window.localStorage.getItem(STORAGE_KEY) === "true";
	} catch {
		return false;
	}
}

function getServerSnapshot(): boolean {
	return false;
}

export function usePrivacyHidden(): boolean {
	return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function AmountPrivacyToggle() {
	const isHidden = usePrivacyHidden();

	useEffect(() => {
		document.documentElement.dataset.privacy = isHidden ? "hidden" : "visible";
	}, [isHidden]);

	const toggle = () => {
		const next = !isHidden;
		try {
			window.localStorage.setItem(STORAGE_KEY, String(next));
		} catch {
			// Ignore storage errors in restricted browsing contexts
		}
		document.documentElement.dataset.privacy = next ? "hidden" : "visible";
		window.dispatchEvent(new Event(CHANGE_EVENT));
	};

	return (
		<button
			type="button"
			onClick={toggle}
			aria-label={isHidden ? "Pokaż kwoty" : "Ukryj kwoty"}
			aria-pressed={isHidden}
			title={isHidden ? "Pokaż kwoty" : "Ukryj kwoty"}
			className="relative z-20 inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-primary/60 cursor-pointer"
		>
			{isHidden ? (
				<EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
			) : (
				<Eye className="h-3.5 w-3.5" aria-hidden="true" />
			)}
		</button>
	);
}
