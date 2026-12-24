import { CheckCircle2, Circle } from "lucide-react";

import React from "react";
import { cn } from "@/lib/utils";

interface FilterBadgeProps {
	label: string;
	id: string;
	isSelected: boolean;
	onToggle: (id: string) => void;
	showIcon?: boolean;
	className?: string;
}

export function FilterBadge({
	label,
	id,
	isSelected,
	onToggle,
	showIcon = true,
	className,
}: FilterBadgeProps) {
	return (
		<button
			type="button"
			aria-pressed={isSelected}
			onClick={() => onToggle(id)}
			className={cn(
				"inline-flex items-center gap-1.5 px-2.5 py-1 sm:py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 transition-all duration-200 border cursor-pointer outline-none",
				isSelected
					? "bg-theme-soft text-theme-primary border-theme-border shadow-xs hover:opacity-90"
					: "bg-transparent text-t-text-tertiary border-t-border hover:text-t-text-primary hover:bg-t-hover",
				className,
			)}
		>
			{showIcon &&
				(isSelected ? (
					<CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
				) : (
					<Circle className="w-3.5 h-3.5 shrink-0" />
				))}
			{label}
		</button>
	);
}
