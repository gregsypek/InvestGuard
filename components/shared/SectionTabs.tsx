"use client";

import { KeyboardEvent, useRef } from "react";

import { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SectionTabItem<T extends string = string> {
	id: T;
	label: string;
	// Optional compact label rendered below `sm` breakpoint (e.g. 320px viewports)
	shortLabel?: string;
	icon?: LucideIcon;
	count?: number;
}

interface SectionTabsProps<T extends string> {
	tabs: readonly SectionTabItem<T>[];
	value: T;
	onChange: (id: T) => void;
	ariaLabel: string;
	panelIdPrefix?: string;
	className?: string;
}

export function SectionTabs<T extends string>({
	tabs,
	value,
	onChange,
	ariaLabel,
	panelIdPrefix,
	className,
}: SectionTabsProps<T>) {
	const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

	// Handle horizontal arrow/Home/End keyboard navigation for tablist accessibility
	const handleKeyDown = (
		event: KeyboardEvent<HTMLButtonElement>,
		index: number,
	) => {
		let nextIndex = -1;
		if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
		else if (event.key === "ArrowLeft")
			nextIndex = (index - 1 + tabs.length) % tabs.length;
		else if (event.key === "Home") nextIndex = 0;
		else if (event.key === "End") nextIndex = tabs.length - 1;

		if (nextIndex === -1) return;
		event.preventDefault();
		const target = tabs[nextIndex];
		onChange(target.id);
		tabRefs.current[nextIndex]?.focus();
	};

	return (
		<div
			role="tablist"
			aria-label={ariaLabel}
			className={cn(
				"flex w-full c max-w-full sm:inline-flex sm:w-fit items-center gap-0.5 rounded-lg border border-t-border-subtle bg-theme-soft/50 p-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
				className,
			)}
		>
			{tabs.map((tab, index) => {
				const isActive = value === tab.id;
				// const Icon = tab.icon;

				return (
					<button
						key={tab.id}
						ref={(el) => {
							tabRefs.current[index] = el;
						}}
						type="button"
						role="tab"
						aria-selected={isActive}
						aria-controls={
							panelIdPrefix ? `${panelIdPrefix}-${tab.id}` : undefined
						}
						tabIndex={isActive ? 0 : -1}
						onClick={() => onChange(tab.id)}
						onKeyDown={(e) => handleKeyDown(e, index)}
						className={cn(
							"relative overflow-hidden inline-flex flex-1 shrink-0 sm:flex-none items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-md text-[12px] font-bold uppercase tracking-wider whitespace-nowrap transition-all cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-theme-primary/40",
							isActive
								? "bg-t-bg-panel text-theme-primary shadow-sm"
								: "hover:text-t-text-tertiary text-t-text-tertiary",
						)}
					>
						{/* Bottom accent pill mirroring the sidebar active indicator */}
						{/* {isActive && (
							<span
								aria-hidden="true"
								className="pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 h-[3px] w-1/2 rounded-t-full bg-theme-primary"
							/>
						)} */}
						{isActive && (
							<span
								aria-hidden="true"
								className="pointer-events-none absolute rounded-t-full bottom-0 h-[1.5px] inset-x-2 bg-theme-primary"
							/>
						)}

						{/* {Icon && (
							<Icon
								aria-hidden="true"
								className="hidden sm:block w-3 h-3 shrink-0 opacity-85"
							/>
						)} */}
						{tab.shortLabel ? (
							<>
								<span className="sm:hidden">{tab.shortLabel}</span>
								<span className="hidden sm:inline">{tab.label}</span>
							</>
						) : (
							<span>{tab.label}</span>
						)}
						{typeof tab.count === "number" && (
							<span
								className={cn(
									"ml-0.5 rounded px-1 py-0.5 text-[9px] font-bold tabular-nums leading-none",
									isActive
										? "bg-theme-soft text-theme-primary"
										: "bg-black/5 dark:bg-white/10 text-t-text-tertiary",
								)}
							>
								{tab.count}
							</span>
						)}
					</button>
				);
			})}
		</div>
	);
}
