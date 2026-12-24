"use client";

import { differenceInMinutes, format } from "date-fns";
import { useEffect, useRef, useState } from "react";

import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { pl } from "date-fns/locale";
import { refreshPortfolioPrices } from "@/lib/actions/refresh-prices";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

interface RefreshButtonProps {
	portfolioId: string;
	role: string;
	lastUpdated?: Date | null;
}

const REFRESH_INTERVAL_SEC = 5 * 60;

export function RefreshButton({
	portfolioId,
	role,
	lastUpdated,
}: RefreshButtonProps) {
	const [isLoading, setIsLoading] = useState(false);
	const router = useRouter();

	// Shared state for UI countdown progress bar
	const [timeLeft, setTimeLeft] = useState<number>(REFRESH_INTERVAL_SEC);

	// Ref holds live countdown value to avoid unnecessary effect restarts
	const countdownRef = useRef<number>(REFRESH_INTERVAL_SEC);

	const isPremium = role === "ADMIN" || role === "SUBSCRIBER";

	useEffect(() => {
		const timer = setInterval(() => {
			countdownRef.current -= 1;

			if (countdownRef.current <= 0) {
				router.refresh();
				countdownRef.current = REFRESH_INTERVAL_SEC;
			}

			setTimeLeft(countdownRef.current);
		}, 1000);

		return () => clearInterval(timer);
	}, [router]);

	const parsedUpdated = lastUpdated ? new Date(lastUpdated) : null;
	const isRateLimited =
		!isPremium && parsedUpdated
			? differenceInMinutes(new Date(), parsedUpdated) < 6 * 60
			: false;

	const handleRefresh = async () => {
		setIsLoading(true);
		const result = await refreshPortfolioPrices(portfolioId);

		if (result.success) {
			toast.success(result.success);
			router.refresh();
			countdownRef.current = REFRESH_INTERVAL_SEC;
			setTimeLeft(REFRESH_INTERVAL_SEC);
		} else if (result.error) {
			toast.error(result.error);
		}
		setIsLoading(false);
	};

	const shortTime = parsedUpdated ? format(parsedUpdated, "HH:mm") : null;
	const fullTimestamp = parsedUpdated
		? format(parsedUpdated, "HH:mm, dd MMM", { locale: pl })
		: null;

	const tooltipParts = ["Odśwież wyceny"];
	if (isPremium) tooltipParts.push("(brak limitu)");
	else if (isRateLimited) tooltipParts.push("(limit 1x na 6h — poczekaj)");
	else tooltipParts.push("(limit 1x na 6h)");
	if (fullTimestamp) tooltipParts.push(`• Stan z: ${fullTimestamp}`);

	const progressPercentage = (timeLeft / REFRESH_INTERVAL_SEC) * 100;

	return (
		<button
			type="button"
			onClick={handleRefresh}
			disabled={isLoading || isRateLimited}
			title={tooltipParts.join(" ")}
			aria-label={tooltipParts.join(" ")}
			className={cn(
				"header-control relative overflow-hidden gap-2 px-2.5 md:px-3 font-bold text-xs shrink-0",
				(isLoading || isRateLimited) && "opacity-55 cursor-not-allowed",
			)}
		>
			<RefreshCw
				className={cn(
					"h-3.5 w-3.5 shrink-0 text-theme-primary",
					isLoading && "animate-spin",
				)}
				aria-hidden="true"
			/>

			<span className="hidden lg:inline text-t-text-primary leading-none">
				{isPremium ? "Odśwież" : "Odśwież (6h)"}
			</span>

			{shortTime && (
				<>
					<span
						className="hidden lg:block h-3 w-px bg-t-border"
						aria-hidden="true"
					/>
					<span
						suppressHydrationWarning
						className="hidden sm:inline num text-[11px] font-medium text-t-text-tertiary leading-none"
					>
						{shortTime}
					</span>
				</>
			)}

			{/* Subtle 2px auto-refresh countdown line docked inside the bottom edge */}
			{parsedUpdated && (
				<span
					aria-hidden="true"
					className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-black/5 dark:bg-white/[0.06]"
				>
					<span
						className="block h-full bg-theme-primary/55 transition-[width] duration-1000 ease-linear"
						style={{ width: `${progressPercentage}%` }}
					/>
				</span>
			)}
		</button>
	);
}
