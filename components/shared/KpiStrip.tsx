"use client";

import { LucideIcon } from "lucide-react";
import { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type KpiTone = "positive" | "negative" | "neutral" | "muted";

export interface KpiStripItem {
	key: string;
	label: string;
	value: ReactNode;
	unit?: string;
	caption?: string;
	tooltip?: string;
	icon?: LucideIcon;
	tone?: KpiTone;
}

interface KpiStripProps {
	items: KpiStripItem[];
	columns?: 2 | 3 | 4 | 5;
	className?: string;
}

const COLUMN_CLASSES: Record<2 | 3 | 4 | 5, string> = {
	2: "grid-cols-2",
	3: "grid-cols-2 sm:grid-cols-3",
	4: "grid-cols-2 lg:grid-cols-4",
	5: "grid-cols-2 lg:grid-cols-5",
};

const TONE_CLASSES: Record<KpiTone, string> = {
	positive: "text-emerald-600 dark:text-emerald-400",
	negative: "text-rose-600 dark:text-rose-400",
	neutral: "text-t-text-primary",
	muted: "text-t-text-tertiary/70 font-semibold",
};

// Build responsive hairline divider classes using static Tailwind strings so JIT picks up every utility
function getMetricBorderClasses(
	index: number,
	total: number,
	desktopCols: 2 | 3 | 4 | 5,
): string {
	const isOddTail = desktopCols >= 3 && total % 2 === 1 && index === total - 1;
	const mobileRows = Math.ceil(total / 2);
	const isLastMobileRow = Math.floor(index / 2) === mobileRows - 1;
	const isLeftMobileCol = index % 2 === 0 && !isOddTail;

	const desktopRows = Math.ceil(total / desktopCols);
	const isLastDesktopRow = Math.floor(index / desktopCols) === desktopRows - 1;
	const isLastInDesktopRow =
		index % desktopCols === desktopCols - 1 || index === total - 1;

	const classes = ["border-t-border-subtle"];

	// Mobile 2-column hairline dividers
	if (isLeftMobileCol && index !== total - 1) classes.push("border-r");
	if (!isLastMobileRow) classes.push("border-b");
	if (isOddTail) classes.push("col-span-2");

	// Desktop breakpoint overrides
	if (desktopCols === 3) {
		if (isOddTail) classes.push("sm:col-span-1");
		classes.push(isLastDesktopRow ? "sm:border-b-0" : "sm:border-b");
		classes.push(isLastInDesktopRow ? "sm:border-r-0" : "sm:border-r");
	} else if (desktopCols > 3) {
		if (isOddTail) classes.push("lg:col-span-1");
		classes.push(isLastDesktopRow ? "lg:border-b-0" : "lg:border-b");
		classes.push(isLastInDesktopRow ? "lg:border-r-0" : "lg:border-r");
	}

	return classes.join(" ");
}

export function KpiStrip({ items, columns, className }: KpiStripProps) {
	if (items.length === 0) return null;

	const resolvedCols =
		columns ?? (Math.min(Math.max(items.length, 2), 5) as 2 | 3 | 4 | 5);

	return (
		<div className={cn("rounded-xl", className)}>
			<dl className={cn("grid", COLUMN_CLASSES[resolvedCols])}>
				{items.map((item, index) => {
					const Icon = item.icon;
					const tone = item.tone ?? "neutral";

					return (
						<div
							key={item.key}
							title={item.tooltip ?? item.caption}
							className={cn(
								// Hide icon column below 380px to prevent clipping labels on 320px screens
								"grid grid-cols-[minmax(0,1fr)] items-center gap-y-0.5 px-2.5 py-1.5 sm:px-3 sm:py-1.5 min-w-0 select-text",
								Icon &&
									"min-[380px]:grid-cols-[auto_minmax(0,1fr)] min-[380px]:gap-x-2",
								getMetricBorderClasses(index, items.length, resolvedCols),
							)}
						>
							{Icon && (
								<span
									aria-hidden="true"
									className="hidden min-[380px]:flex row-span-2 w-5 h-5 rounded-full border items-center justify-center shrink-0 bg-theme-soft border-theme-border text-theme-primary"
								>
									<Icon className="w-2.5 h-2.5" />
								</span>
							)}

							<dt className="text-[9px] font-semibold uppercase tracking-wider text-t-text-tertiary leading-none truncate min-w-0">
								{item.label}
							</dt>

							<dd className="flex flex-col min-w-0 gap-0.5">
								<span
									className={cn(
										"text-[13px] sm:text-sm font-black tracking-tight tabular-nums leading-tight whitespace-nowrap truncate",
										TONE_CLASSES[tone],
									)}
								>
									{item.value}
									{item.unit && (
										<span className="ml-1 text-[9px] font-bold uppercase tracking-wider opacity-70">
											{item.unit}
										</span>
									)}
								</span>

								{item.caption && (
									<span className="text-[9.5px] text-t-text-tertiary leading-none truncate">
										{item.caption}
									</span>
								)}
							</dd>
						</div>
					);
				})}
			</dl>
		</div>
	);
}
