"use client";

import { ChevronDown, Info } from "lucide-react";
import React, { useState } from "react";

import { cn } from "@/lib/utils";

interface AccordionInfoProps {
	des?: React.ReactNode;
	children?: React.ReactNode;
	title?: string;
}

export default function AccordionInfo({
	des,
	children,
	title = "Jak czytać ten wykres?",
}: AccordionInfoProps) {
	const [showInfo, setShowInfo] = useState(false);
	const content = children ?? des;

	if (!content) return null;

	return (
		<div className="flex flex-col rounded-2xl bg-t-bg-panel border border-t-border overflow-hidden transition-colors">
			<button
				type="button"
				aria-expanded={showInfo}
				onClick={() => setShowInfo((prev) => !prev)}
				className="flex items-center justify-between w-full px-4 py-3.5 text-left outline-none hover:bg-t-hover transition-colors cursor-pointer"
			>
				<div className="flex items-center gap-3">
					<span className="w-7 h-7 rounded-lg bg-(--theme-soft) text-(--theme-primary) flex items-center justify-center shrink-0">
						<Info className="w-4 h-4" />
					</span>
					<span className="text-xs sm:text-sm font-bold tracking-tight text-t-text-primary">
						{title}
					</span>
				</div>
				<ChevronDown
					className={cn(
						"w-4 h-4 text-t-text-tertiary transition-transform duration-300 shrink-0",
						showInfo && "rotate-180",
					)}
				/>
			</button>
			<div
				className={cn(
					"grid transition-all duration-300 ease-in-out",
					showInfo
						? "grid-rows-[1fr] opacity-100"
						: "grid-rows-[0fr] opacity-0",
				)}
			>
				<div className="overflow-hidden">
					<div className="px-4 pb-4 pt-2 border-t border-t-border-subtle text-xs leading-relaxed text-t-text-secondary font-medium [&_strong]:text-t-text-primary [&_strong]:font-bold">
						{content}
					</div>
				</div>
			</div>
		</div>
	);
}
