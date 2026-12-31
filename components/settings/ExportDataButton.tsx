"use client";

import { Download, Loader2 } from "lucide-react";

import { exportUserData } from "@/app/actions/user";
import { toast } from "sonner";
import { useState } from "react";

const getTodayLocalDate = (): string => {
	const now = new Date();
	const offsetMs = now.getTimezoneOffset() * 60_000;
	return new Date(now.getTime() - offsetMs).toISOString().split("T")[0];
};

export function ExportDataButton() {
	const [isLoading, setIsLoading] = useState(false);

	const handleExport = async () => {
		if (isLoading) return;
		setIsLoading(true);

		try {
			const data = await exportUserData();
			if (!data || typeof data !== "object") {
				toast.error("Nie otrzymano poprawnych danych do eksportu.");
				return;
			}

			const jsonString = JSON.stringify(data, null, 2);
			const blob = new Blob([jsonString], {
				type: "application/json;charset=utf-8",
			});
			const url = URL.createObjectURL(blob);

			const link = document.createElement("a");
			link.href = url;
			link.download = `invest-guard-export-${getTodayLocalDate()}.json`;
			document.body.appendChild(link);
			link.click();
			document.body.removeChild(link);

			// Delay revocation slightly so Safari/macOS finishes initiating the download
			setTimeout(() => URL.revokeObjectURL(url), 1000);

			toast.success("Dane zostały pobrane na Twój dysk.");
		} catch (error) {
			console.error("Data export failed:", error);
			toast.error("Wystąpił problem podczas eksportowania danych.");
		} finally {
			setIsLoading(false);
		}
	};

	return (
		<button
			type="button"
			onClick={handleExport}
			disabled={isLoading}
			className="h-10 px-4 bg-black/5 dark:bg-white/5 border border-t-border-subtle rounded-xl text-xs font-bold text-t-text-primary hover:bg-black/10 dark:hover:bg-white/10 hover:border-theme-primary/40 transition-colors disabled:opacity-50 disabled:cursor-wait flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer shrink-0"
		>
			{isLoading ? (
				<Loader2 className="w-4 h-4 animate-spin" />
			) : (
				<Download className="w-4 h-4" />
			)}
			{isLoading ? "Przygotowywanie..." : "Pobierz dane (JSON)"}
		</button>
	);
}
