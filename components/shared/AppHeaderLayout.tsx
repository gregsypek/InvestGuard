import { AmountPrivacyToggle } from "./AmountPrivacyToggle";
import { AnimatedStat } from "./AnimatedStat";
import { HeaderTexture } from "./HeaderTexture";
import Link from "next/link";
import { ReactNode } from "react";
import { Wrench } from "lucide-react";
import { cn } from "@/lib/utils";

interface AppHeaderLayoutProps {
	breadcrumbs?: ReactNode;
	/** Optional discreet timestamp/status rendered on the right of the breadcrumbs row */
	metaBadge?: ReactNode;
	title: ReactNode;
	description?: ReactNode;
	actions?: ReactNode;
	/** Optional link to render the built-in Management button (without bell icon) */
	manageHref?: string;
	manageLabel?: string;
	filters?: ReactNode;
	mainStatLabel: ReactNode;
	mainStatValue: ReactNode;
	mainStatSuffix?: ReactNode;
	secondaryStats?: ReactNode;
	/** Optional compact sparkline displayed inline next to the main KPI on xl+ screens */
	sparkline?: ReactNode;
	/** Shows the eye toggle button next to mainStatLabel (defaults to true) */
	showPrivacyToggle?: boolean;
	className?: string;
}

export function AppHeaderLayout({
	breadcrumbs,
	metaBadge,
	title,
	description,
	actions,
	manageHref,
	manageLabel = "Zarządzanie",
	filters,
	mainStatLabel,
	mainStatValue,
	mainStatSuffix = "PLN",
	secondaryStats,
	sparkline,
	showPrivacyToggle = true,
	className,
}: AppHeaderLayoutProps) {
	return (
		<header
			className={cn(
				"relative overflow-hidden flex flex-col gap-5 md:gap-6 -mx-3 md:-mx-10 px-4 md:px-10 py-4 md:py-6 rounded-b-2xl shadow-xl shadow-slate-950/25 border-b border-white/10 dark:border-t-border-subtle dark:bg-header-dark-gradient bg-linear-to-r from-theme-primary-dark via-slate-900 to-slate-950 text-slate-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]",
				className,
			)}
		>
			<HeaderTexture />

			<div className="relative z-10 flex flex-col gap-2">
				{(breadcrumbs || metaBadge) && (
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="min-w-0">{breadcrumbs}</div>
						{metaBadge && <div className="shrink-0">{metaBadge}</div>}
					</div>
				)}

				<div className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-4 mt-1 sm:mt-2">
					<div className="flex-1 min-w-0">
						<h1 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight capitalize flex items-center gap-3 drop-shadow-sm text-white">
							{title}
						</h1>
						{description && (
							<p className="text-slate-300/80 font-medium mt-1 text-[11px] sm:text-sm md:text-base leading-snug">
								{description}
							</p>
						)}
					</div>

					{(actions || manageHref) && (
						<div className="flex items-center gap-2 shrink-0">
							{actions}
							{manageHref && (
								<Link
									href={manageHref}
									className="inline-flex h-9 sm:h-10 items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 text-[11px] font-bold uppercase tracking-widest text-slate-200 backdrop-blur-sm transition-colors duration-200 hover:border-theme-border hover:bg-white/[0.12] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-primary/50"
								>
									<Wrench
										className="h-3.5 w-3.5 text-slate-300"
										aria-hidden="true"
									/>
									<span>{manageLabel}</span>
								</Link>
							)}
						</div>
					)}
				</div>

				{filters && (
					<div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 mt-2 sm:mt-3 p-2 sm:p-2.5 bg-white/5 border border-white/10 rounded-xl backdrop-blur-md shadow-inner w-full min-w-0 overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
						{filters}
					</div>
				)}
			</div>

			<div className="relative z-10 flex flex-col md:flex-row items-start md:items-end justify-between gap-4 md:gap-6 pb-1 mt-1">
				<div className="flex items-end gap-6 lg:gap-8 w-full md:w-auto min-w-0">
					<div className="space-y-1 shrink-0">
						<div className="flex items-center gap-1.5 font-bold tracking-widest text-[9px] sm:text-[10px] uppercase mb-1">
							<span className="text-slate-400 flex items-center gap-1.5">
								{mainStatLabel}
							</span>
							{showPrivacyToggle && <AmountPrivacyToggle />}
						</div>
						<div className="flex items-baseline gap-1.5 sm:gap-2">
							<h2 className="num text-3xl xs:text-4xl sm:text-5xl md:text-6xl font-black tracking-tighter leading-[1.08] pb-0.5 text-white drop-shadow-md">
								<AnimatedStat
									animationKey="app-header-main-stat"
									unitKey={
										typeof mainStatSuffix === "string" ? mainStatSuffix : ""
									}
									maskText="••• •••,••"
								>
									{mainStatValue}
								</AnimatedStat>
							</h2>
							{mainStatSuffix && (
								<span className="text-base sm:text-xl md:text-2xl text-slate-400 font-bold uppercase">
									{mainStatSuffix}
								</span>
							)}
						</div>
					</div>

					{sparkline && (
						<div
							data-sensitive-visual="true"
							className="hidden xl:flex items-end h-14 w-44 shrink-0 pb-1 opacity-90 transition-[filter,opacity] duration-200"
						>
							{sparkline}
						</div>
					)}
				</div>

				{secondaryStats && (
					<div className="flex self-start md:self-end sm:justify-end flex-wrap gap-4 sm:gap-6 md:gap-10 w-full md:w-auto mt-2 md:mt-0">
						{secondaryStats}
					</div>
				)}
			</div>
		</header>
	);
}
