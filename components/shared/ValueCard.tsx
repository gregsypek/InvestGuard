"use client";

import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";

import { AnimatedStat } from "./AnimatedStat"; // Adjust import path if needed
import { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useChartContext } from "../providers/ChartProvider";

interface ValueCardProps {
	label: string;
	value?: number;
	icon?: LucideIcon;
	className?: string;
	suffix?: string;
	formatString?: boolean;
	children?: React.ReactNode;
	/** Mask value with crisp dots when privacy mode is enabled */
	sensitive?: boolean;
	/** Key enabling smooth transitions across Next.js route changes */
	animationKey?: string;
	/** Custom dot mask text (defaults to "••• •••,••") */
	maskText?: string;
}

export function ValueCard({
	label,
	value,
	icon: Icon,
	className,
	suffix,
	formatString = false,
	children,
	sensitive = false,
	animationKey,
	maskText = "••• •••,••",
}: ValueCardProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	// Check whether value represents currency in base PLN to convert safely
	const isCurrencyMode = suffix === "PLN" || suffix === "zł";

	// Convert only when base PLN currency suffix is provided
	const displayValue =
		isCurrencyMode && typeof value === "number" ? convertPLN(value) : value;

	const formattedValue =
		formatString && typeof displayValue === "number"
			? formatCurrency(displayValue)
			: displayValue;

	return (
		<div className={cn("flex flex-col gap-1 shrink-0", className)}>
			{/* Technical label */}
			<p className="text-slate-500 text-[10px] uppercase font-bold tracking-widest flex items-center gap-1.5">
				{Icon && <Icon className="h-3 w-3" />}
				{label}
			</p>

			{/* Value */}
			<div className="flex items-center gap-2 text-slate-200">
				{children ? (
					children
				) : (
					<span className="font-mono num text-lg font-semibold tracking-tight">
						{sensitive || animationKey ? (
							<AnimatedStat
								animationKey={animationKey}
								unitKey={isCurrencyMode ? currency : (suffix ?? "")}
								sensitive={sensitive}
								maskText={maskText}
							>
								{formattedValue}
							</AnimatedStat>
						) : (
							formattedValue
						)}
						{suffix && (
							<span className="ml-1.5 text-[11px] font-bold text-slate-500">
								{isCurrencyMode ? currencySymbol : suffix}
							</span>
						)}
					</span>
				)}
			</div>
		</div>
	);
}
