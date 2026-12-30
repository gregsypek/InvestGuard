import { HeaderTexture } from "./HeaderTexture";
import { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface UtilityHeaderLayoutProps {
	breadcrumbs?: ReactNode;
	/** Optional discreet badge/status rendered on the right of the breadcrumbs row */
	metaBadge?: ReactNode;
	title: ReactNode;
	description?: ReactNode;
	/** Optional right-aligned action buttons next to the title */
	actions?: ReactNode;
	/** Optional module tab bar rendered inside the frosted strip matching AppHeaderLayout filters */
	tabs?: ReactNode;
	/** Optional short helper note aligned to the right edge of the tabs row on lg+ screens */
	tabHint?: ReactNode;
	/** Optional left-side focal block rendered in the bottom row (mirrors mainStat slot) */
	footerLead?: ReactNode;
	/** Optional compact context tiles rendered in the bottom row */
	summaryTiles?: ReactNode;
	/** Optional secondary metadata line (e.g. account email) */
	submeta?: ReactNode;
	className?: string;
}

export function UtilityHeaderLayout({
	breadcrumbs,
	metaBadge,
	title,
	description,
	actions,
	tabs,
	tabHint,
	footerLead,
	summaryTiles,
	submeta,
	className,
}: UtilityHeaderLayoutProps) {
	const hasBottomRow = Boolean(footerLead || summaryTiles || submeta);
	const alignBetween = Boolean(footerLead || (summaryTiles && submeta));

	return (
		<header
			className={cn(
				"relative overflow-hidden flex flex-col gap-5 md:gap-6 -mx-3 md:-mx-10 px-4 md:px-10 py-4 md:py-6 rounded-b-2xl shadow-xl shadow-slate-950/25 ring-1 ring-inset ring-white/5 border-b border-white/10 dark:border-t-border-subtle dark:bg-header-dark-gradient bg-linear-to-r from-theme-primary-dark via-slate-900 to-slate-950 text-slate-200",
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
						<h1 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight flex items-center gap-3 drop-shadow-sm text-white">
							{title}
						</h1>
						{description && (
							<p className="text-slate-300/80 font-medium mt-1 text-[11px] sm:text-sm md:text-base leading-snug max-w-2xl">
								{description}
							</p>
						)}
					</div>

					{actions && (
						<div className="flex items-center gap-2 shrink-0">{actions}</div>
					)}
				</div>

				{(tabs || tabHint) && (
					<div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 mt-2 sm:mt-3 p-2 sm:p-2.5 bg-white/5 border border-white/10 rounded-xl backdrop-blur-md shadow-inner w-full min-w-0">
						<div className="min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
							{tabs}
						</div>
						{tabHint && (
							<div className="hidden lg:flex items-center text-[11px] font-medium shrink-0 pr-1.5">
								{tabHint}
							</div>
						)}
					</div>
				)}
			</div>

			{hasBottomRow && (
				<div
					className={cn(
						"relative z-10 flex flex-col md:flex-row items-start md:items-end gap-4 md:gap-6 pb-1 mt-1",
						alignBetween ? "justify-between" : "justify-start",
					)}
				>
					{footerLead && (
						<div className="min-w-0 w-full md:w-auto">{footerLead}</div>
					)}

					{footerLead ? (
						(summaryTiles || submeta) && (
							<div className="flex flex-col md:items-end gap-2 shrink-0 w-full md:w-auto">
								{summaryTiles && (
									<div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5 w-full md:w-auto">
										{summaryTiles}
									</div>
								)}
								{submeta && (
									<div className="text-[10px] sm:text-[11px] font-medium text-slate-400 px-0.5 truncate max-w-full">
										{submeta}
									</div>
								)}
							</div>
						)
					) : (
						<>
							{summaryTiles && (
								<div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5 w-full md:w-auto shrink-0">
									{summaryTiles}
								</div>
							)}
							{submeta && (
								<div className="text-[10px] sm:text-[11px] font-medium text-slate-400 px-0.5 truncate max-w-full md:text-right">
									{submeta}
								</div>
							)}
						</>
					)}
				</div>
			)}
		</header>
	);
}

interface UtilityHeaderTileProps {
	label: ReactNode;
	icon?: ReactNode;
	value: ReactNode;
	className?: string;
}

export function UtilityHeaderTile({
	label,
	icon,
	value,
	className,
}: UtilityHeaderTileProps) {
	return (
		<div
			className={cn(
				"rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2 sm:px-4 sm:py-2.5 backdrop-blur-sm min-w-[104px]",
				className,
			)}
		>
			<div className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-widest text-slate-400">
				{icon}
				<span className="truncate">{label}</span>
			</div>
			<div className="mt-1 flex items-center gap-1.5 text-white">{value}</div>
		</div>
	);
}
