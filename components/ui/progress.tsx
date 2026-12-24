"use client";

import * as ProgressPrimitive from "@radix-ui/react-progress";
import * as React from "react";

import { cn } from "@/lib/utils";

// EN: Extend props to include optional indicatorColor
const Progress = React.forwardRef<
	React.ElementRef<typeof ProgressPrimitive.Root>,
	React.ComponentPropsWithoutRef<typeof ProgressPrimitive.Root> & {
		indicatorColor?: string;
	}
>(({ className, value, indicatorColor, ...props }, ref) => {
	const trimmedColor = indicatorColor?.trim();
	// Recognize raw CSS colors (#hex, var(), color-mix(), rgb/hsl/oklch/oklab, etc.)
	const isRawColor = Boolean(
		trimmedColor &&
		/^(#|var\(|color-mix\(|color\(|rgba?\(|hsla?\(|oklch\(|oklab\(|lch\(|lab\()/i.test(
			trimmedColor,
		),
	);

	return (
		<ProgressPrimitive.Root
			ref={ref}
			className={cn(
				"relative h-4 w-full overflow-hidden rounded-full bg-secondary border border-border",
				className,
			)}
			{...props}
		>
			<ProgressPrimitive.Indicator
				className={cn(
					"h-full w-full flex-1 transition-all rounded-xl",
					// Treat anything else as a Tailwind utility class (e.g. bg-blue-500)
					!isRawColor && (trimmedColor || "bg-primary"),
				)}
				style={{
					transform: `translateX(-${100 - (value || 0)}%)`,
					backgroundColor: isRawColor ? trimmedColor : undefined,
				}}
			/>
		</ProgressPrimitive.Root>
	);
});
Progress.displayName = ProgressPrimitive.Root.displayName;

export { Progress };
