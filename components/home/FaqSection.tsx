"use client";

import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export const FAQ_ITEMS = [
	{
		q: "Czy moje dane są bezpieczne?",
		a: "Tak, nie przechowujemy Twoich haseł do kont maklerskich. Używamy szyfrowanych połączeń, uwierzytelniania OAuth/2FA oraz importu plików raportów.",
	},
	{
		q: "Jakie domy maklerskie obsługujecie?",
		a: "Pełne wsparcie dla raportów CSV z XTB oraz zestawień obligacji skarbowych z PKO BP (EDO, ROD, COI, TOS i inne), a także ręczne księgowanie dowolnych walorów i gotówki.",
	},
	{
		q: "Czy mogę używać tego do IKE/IKZE?",
		a: "Tak — możesz utworzyć osobne portfele dla IKE, IKZE oraz konta standardowego, śledzić je oddzielnie w zakładce Aktywny Portfel i analizować łącznie w Przeglądzie Inwestycji.",
	},
	{
		q: "Jak działa odświeżanie notowań i historia wyceny?",
		a: "System codziennie po zamknięciu sesji zapisuje automatyczny zrzut wyceny portfela (tryb Realne), a dla wcześniejszych okresów generuje symulację na podstawie historii transakcji.",
	},
];

interface FaqSectionProps {
	compact?: boolean;
}

export default function FaqSection({ compact = false }: FaqSectionProps) {
	return (
		<section
			className={cn(
				"relative z-10 w-full",
				compact ? "py-2" : "py-24 container mx-auto px-4 max-w-3xl",
			)}
		>
			<h2
				className={cn(
					"font-black uppercase text-t-text-primary",
					compact
						? "text-sm tracking-widest text-t-text-secondary mb-4"
						: "text-2xl mb-12 text-center",
				)}
			>
				Najczęstsze pytania
			</h2>

			<div className={cn(compact ? "space-y-2.5" : "space-y-4")}>
				{FAQ_ITEMS.map((item, i) => (
					<details
						key={i}
						className={cn(
							"group bg-t-bg-panel border border-t-border transition-colors open:border-t-text-tertiary/40",
							compact ? "p-4 rounded-xl" : "p-6 rounded-2xl",
						)}
					>
						<summary className="flex items-center justify-between gap-3 font-bold cursor-pointer text-t-text-primary list-none text-sm">
							<span>{item.q}</span>
							<ChevronDown className="w-4 h-4 text-t-text-tertiary shrink-0 transition-transform duration-200 group-open:rotate-180" />
						</summary>
						<p className="mt-3 text-t-text-secondary text-xs sm:text-sm leading-relaxed">
							{item.a}
						</p>
					</details>
				))}
			</div>
		</section>
	);
}
