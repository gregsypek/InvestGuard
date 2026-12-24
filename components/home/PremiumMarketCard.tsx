"use client";

import React, { useId } from "react";

import { ArrowUpRight } from "lucide-react";
import Image from "next/image";
import { cn } from "@/lib/utils";

/* =========================================
   SPARKLINE (monochrome line + radar endpoint dot)
   ========================================= */
function Sparkline({
	data,
	className,
}: {
	data: number[];
	className?: string;
}) {
	const gradientId = `spark-${useId().replace(/:/g, "")}`;

	if (!data || data.length < 2) return null;

	const W = 100;
	const H = 40;
	const PAD = 4;

	const min = Math.min(...data);
	const max = Math.max(...data);
	const range = max - min || 1;

	const coords = data.map((val, i) => {
		const x = (i / (data.length - 1)) * W;
		const y = H - PAD - ((val - min) / range) * (H - PAD * 2);
		return [x, y] as const;
	});

	const line = coords
		.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`)
		.join(" ");
	const area = `${line} L${W},${H} L0,${H} Z`;
	const last = coords[coords.length - 1];

	return (
		<svg
			viewBox={`0 0 ${W} ${H}`}
			preserveAspectRatio="none"
			className={cn(
				"w-full h-10 overflow-visible text-t-text-tertiary group-hover:text-theme-primary transition-colors duration-300",
				className,
			)}
			aria-hidden="true"
		>
			<defs>
				<linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
					<stop offset="0%" stopColor="currentColor" stopOpacity="0.16" />
					<stop offset="100%" stopColor="currentColor" stopOpacity="0" />
				</linearGradient>
			</defs>
			<path d={area} fill={`url(#${gradientId})`} />
			<path
				d={line}
				fill="none"
				stroke="currentColor"
				strokeWidth="1.5"
				strokeLinecap="round"
				strokeLinejoin="round"
				vectorEffect="non-scaling-stroke"
			/>
			{/* Subtle crosshair endpoint echoing HeaderTexture center dot */}
			<circle cx={last[0]} cy={last[1]} r="2.2" fill="currentColor" />
		</svg>
	);
}

/* =========================================
   PRICE & ASSET NAME FORMATTING
   ========================================= */
function formatMarketPrice(price: number, currency?: string | null) {
	const formatted = new Intl.NumberFormat("pl-PL", {
		minimumFractionDigits: 2,
		maximumFractionDigits: price < 10 ? 4 : 2,
	}).format(price);

	return currency ? `${formatted} ${currency}` : formatted;
}

function formatAssetName(rawName: string, isIndex: boolean) {
	const baseName = String(rawName || "");
	if (isIndex) {
		return { cleanName: baseName, isETF: false, provider: null };
	}

	let cleanName = baseName;
	let isETF = false;
	let provider = null;

	if (cleanName.includes("ETF") || cleanName.includes("UCITS")) {
		isETF = true;
	}

	const providers = [
		"iShares",
		"Vanguard",
		"Amundi",
		"Xtrackers",
		"Invesco",
		"Lyxor",
	];
	for (const p of providers) {
		if (cleanName.startsWith(p)) {
			provider = p;
			cleanName = cleanName.replace(p, "").trim();
			break;
		}
	}

	cleanName = cleanName
		.replace(/UCITS/g, "")
		.replace(/ETF/g, "")
		.replace(/USD/g, "")
		.replace(/EUR/g, "")
		.replace(/GBP/g, "")
		.replace(/\(Acc\)/gi, "")
		.replace(/\(Dist\)/gi, "")
		.replace(/\(PLN Hedged\)/gi, "")
		.replace(/\s+/g, " ")
		.trim();

	if (cleanName.length === 0) {
		cleanName = baseName;
	}

	return { cleanName, isETF, provider };
}

/* =========================================
   LOGO
   ========================================= */
function AssetLogo({
	logo,
	name,
	className,
}: {
	logo?: string | null;
	name: string;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"shrink-0 w-8 h-8 rounded-full bg-t-bg-sticky border border-t-border flex items-center justify-center overflow-hidden p-1.5",
				className,
			)}
		>
			{logo ? (
				<Image
					src={logo}
					alt={name}
					width={20}
					height={20}
					className="w-full h-full object-contain dark:invert"
				/>
			) : (
				<span className="text-[10px] font-bold text-t-text-tertiary">
					{name.charAt(0)}
				</span>
			)}
		</div>
	);
}

/* =========================================
   MARKET CARD
   ========================================= */
export function PremiumMarketCard({
	name,
	ticker,
	change,
	price,
	currency,
	sessionLabel,
	sparklineRangeLabel,
	logo,
	historyData,
	variant,
	isSelected = false,
}: {
	name: string;
	ticker?: string | null;
	change: number;
	price?: number | null;
	currency?: string | null;
	sessionLabel?: string | null;
	sparklineRangeLabel?: string | null;
	logo?: string | null;
	historyData?: number[];
	variant?: "index" | "asset";
	isSelected?: boolean;
}) {
	const resolvedVariant =
		variant ?? (historyData && historyData.length > 1 ? "index" : "asset");
	const { cleanName, isETF } = formatAssetName(
		name,
		resolvedVariant === "index",
	);

	const formattedChange = `${change > 0 ? "+" : ""}${change.toFixed(2)}%`;
	const changeColorClass =
		change > 0
			? "text-gain"
			: change < 0
				? "text-loss"
				: "text-t-text-tertiary";

	const cardState = isSelected
		? "border-theme-border bg-t-bg-panel shadow-sm"
		: "border-t-border bg-t-bg-panel hover:border-theme-border/75 hover:bg-t-hover/25";

	const subtitleText = [ticker, sessionLabel].filter(Boolean).join(" • ");

	/* Ambient corner glow shared by both variants */
	const radarGlow = (
		<div
			aria-hidden="true"
			className={cn(
				"pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full transition-opacity duration-300",
				isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-80",
			)}
			style={{
				background:
					"radial-gradient(circle, color-mix(in oklab, var(--theme-primary) 18%, transparent) 0%, transparent 70%)",
			}}
		/>
	);

	/* ---------- VARIANT: INDEX ---------- */
	if (resolvedVariant === "index") {
		return (
			<div
				className={cn(
					"relative flex flex-col gap-3 w-full min-w-0 overflow-hidden rounded-2xl border p-3.5 sm:p-4 transition-all duration-200",
					cardState,
				)}
			>
				{radarGlow}

				{/* Header */}
				<div className="relative z-10 flex items-center gap-2.5 min-w-0">
					<AssetLogo logo={logo} name={name} />
					<div className="flex flex-col min-w-0 flex-1">
						<p
							className="text-xs font-semibold text-t-text-primary tracking-tight truncate"
							title={cleanName}
						>
							{cleanName}
						</p>
						{subtitleText && (
							<p className="text-[9px] font-medium uppercase tracking-wider text-t-text-tertiary truncate">
								{subtitleText}
							</p>
						)}
					</div>
					<ArrowUpRight
						className={cn(
							"w-3.5 h-3.5 shrink-0 transition-all duration-200",
							isSelected
								? "text-theme-primary opacity-100"
								: "text-t-text-tertiary opacity-0 group-hover:opacity-100",
						)}
					/>
				</div>

				{/* Change % + Current Quote */}
				<div className="relative z-10 flex items-baseline justify-between gap-2">
					<p
						className={cn(
							"font-mono num text-xl sm:text-2xl font-semibold tracking-tight",
							changeColorClass,
						)}
					>
						{formattedChange}
					</p>

					{price != null && price > 0 && (
						<span className="font-mono num text-xs sm:text-sm font-medium text-t-text-secondary truncate">
							{formatMarketPrice(price, currency)}
						</span>
					)}
				</div>

				{/* Sparkline with Range Tag */}
				{historyData && historyData.length > 1 && (
					<div className="relative z-10 -mx-1 mt-auto">
						{sparklineRangeLabel && (
							<span className="pointer-events-none absolute top-0 right-1 z-10 px-1.5 py-0.5 rounded bg-t-bg-panel/90 border border-t-border-subtle text-[8px] font-mono font-semibold uppercase tracking-wider text-t-text-tertiary">
								{sparklineRangeLabel}
							</span>
						)}
						<div className={cn(isSelected ? "opacity-95" : "opacity-65")}>
							<Sparkline data={historyData} />
						</div>
					</div>
				)}
			</div>
		);
	}

	/* ---------- VARIANT: ASSET ---------- */
	const meterWidth = Math.min(Math.abs(change) / 10, 1) * 100;

	return (
		<div
			className={cn(
				"relative flex flex-col gap-2.5 w-full min-w-0 overflow-hidden rounded-xl border p-2.5 sm:p-3 transition-all duration-200",
				cardState,
			)}
		>
			{radarGlow}

			<div className="relative z-10 flex items-center gap-2 min-w-0">
				<AssetLogo logo={logo} name={name} className="w-7 h-7 p-1.5" />
				<div className="flex flex-col min-w-0 flex-1">
					<div className="flex items-center gap-1.5 min-w-0">
						<p
							className="text-[11px] font-semibold text-t-text-primary tracking-tight truncate"
							title={cleanName}
						>
							{cleanName}
						</p>
						{isETF && (
							<span className="shrink-0 px-1 rounded bg-t-bg-sticky border border-t-border-subtle text-[7px] font-bold uppercase text-t-text-tertiary tracking-widest hidden xs:inline-block">
								ETF
							</span>
						)}
					</div>
					{subtitleText && (
						<p className="text-[9px] font-medium uppercase tracking-wider text-t-text-tertiary truncate">
							{subtitleText}
						</p>
					)}
				</div>
				{isSelected && (
					<span
						className="h-1.5 w-1.5 rounded-full bg-theme-primary shrink-0"
						aria-hidden="true"
					/>
				)}
			</div>

			{/* Change % + Unit Price */}
			<div className="relative z-10 flex items-baseline justify-between gap-2">
				<p
					className={cn(
						"font-mono num text-sm font-semibold tracking-tight",
						changeColorClass,
					)}
				>
					{formattedChange}
				</p>

				{price != null && price > 0 && (
					<span className="font-mono num text-xs font-medium text-t-text-secondary truncate">
						{formatMarketPrice(price, currency)}
					</span>
				)}
			</div>

			{/* Mini-sparkline with Range Tag (or neutral fallback bar) */}
			{historyData && historyData.length > 1 ? (
				<div className="relative z-10 -mx-1 mt-auto">
					{sparklineRangeLabel && (
						<span className="pointer-events-none absolute -top-0.5 right-1 z-10 px-1 py-0.2 rounded bg-t-bg-panel/90 border border-t-border-subtle text-[8px] font-mono font-semibold uppercase tracking-wider text-t-text-tertiary">
							{sparklineRangeLabel}
						</span>
					)}
					<div className={cn(isSelected ? "opacity-95" : "opacity-65")}>
						<Sparkline data={historyData} className="h-5" />
					</div>
				</div>
			) : (
				<div className="relative z-10 h-0.5 w-full rounded-full bg-t-border-subtle overflow-hidden">
					<div
						className="h-full rounded-full bg-t-text-tertiary/40 transition-all duration-500"
						style={{ width: `${Math.max(meterWidth, 4)}%` }}
					/>
				</div>
			)}
		</div>
	);
}
