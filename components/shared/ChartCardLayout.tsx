"use client";

import { Camera, Maximize2, Minimize2, Wallet2 } from "lucide-react";
import React, { useRef, useState } from "react";

import { APP_NAME } from "@/lib/constants";
import { ChartContainer } from "./ChartContainer";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { toPng } from "html-to-image";
import { toast } from "sonner";

export interface ChartCardLayoutProps {
	title?: string;
	subtitle?: React.ReactNode;
	icon?: React.ElementType;
	controls?: React.ReactNode;
	headerExtra?: React.ReactNode;
	// Optional block (e.g. KpiStrip) rendered strictly in fullscreen and PNG exports
	expandedHeaderExtra?: React.ReactNode;
	topOverlay?: React.ReactNode;
	footer?: React.ReactNode;
	watermarkVariant?: "full" | "logo" | "none";
	children: React.ReactNode;
}

export function ChartCardLayout({
	title,
	subtitle,
	icon: Icon = Wallet2,
	controls,
	headerExtra,
	expandedHeaderExtra,
	topOverlay,
	footer,
	watermarkVariant = "full",
	children,
}: ChartCardLayoutProps) {
	const [isExpanded, setIsExpanded] = useState(false);
	const [isCapturing, setIsCapturing] = useState(false);
	const [capturedPlotHeight, setCapturedPlotHeight] = useState<number | null>(
		null,
	);
	const chartRef = useRef<HTMLDivElement>(null);
	const plotAreaRef = useRef<HTMLDivElement>(null);

	const handleDownload = async () => {
		if (!chartRef.current) return;
		const toastId = toast.loading("Generowanie zrzutu ekranu...");
		const needsTempExtra = !isExpanded && Boolean(expandedHeaderExtra);

		try {
			if (needsTempExtra) {
				// Freeze plot height so inserting KPI strip during capture never squeezes the chart
				const currentPlotHeight =
					plotAreaRef.current?.getBoundingClientRect().height ?? null;
				setCapturedPlotHeight(
					currentPlotHeight && currentPlotHeight > 0 ? currentPlotHeight : null,
				);
				setIsCapturing(true);
				await new Promise<void>((resolve) =>
					requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
				);
			}

			const computedBg = window.getComputedStyle(
				chartRef.current,
			).backgroundColor;
			const fallbackBg = document.documentElement.classList.contains("dark")
				? "#0f172a"
				: "#ffffff";
			const bgColor =
				computedBg && computedBg !== "rgba(0, 0, 0, 0)"
					? computedBg
					: fallbackBg;

			const dataUrl = await toPng(chartRef.current, {
				cacheBust: true,
				backgroundColor: bgColor,
				pixelRatio: 2,
				filter: (node) => {
					if (node?.classList?.contains("recharts-brush")) return false;
					return true;
				},
			});
			const link = document.createElement("a");
			link.download = `GregFolio-${format(new Date(), "yyyy-MM-dd")}.png`;
			link.href = dataUrl;
			link.click();
			toast.success("Wykres zapisany jako obraz.", { id: toastId });
		} catch (err) {
			console.error("Screenshot error:", err);
			toast.error("Nie udało się utworzyć obrazu. Spróbuj ponownie.", {
				id: toastId,
			});
		} finally {
			if (needsTempExtra) {
				setIsCapturing(false);
				setCapturedPlotHeight(null);
			}
		}
	};

	const actionButtons = (
		<div className="flex items-center gap-1">
			<button
				type="button"
				onClick={handleDownload}
				title="Zapisz wykres jako PNG"
				aria-label="Zapisz wykres jako PNG"
				className="flex items-center justify-center p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg text-xs font-bold transition-colors border cursor-pointer text-t-text-tertiary border-t-border bg-transparent hover:text-t-text-primary hover:bg-t-hover"
			>
				<Camera className="w-4 h-4" />
			</button>
			<button
				type="button"
				onClick={() => setIsExpanded((prev) => !prev)}
				title={isExpanded ? "Zwiń wykres" : "Powiększ wykres"}
				aria-label={isExpanded ? "Zwiń wykres" : "Powiększ wykres"}
				className={cn(
					"flex items-center justify-center p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg text-xs font-bold transition-colors border cursor-pointer",
					isExpanded
						? "bg-theme-soft text-theme-primary border-theme-border shadow-xs hover:opacity-90"
						: "text-t-text-tertiary border-t-border bg-transparent hover:text-t-text-primary hover:bg-t-hover",
				)}
			>
				{isExpanded ? (
					<Minimize2 className="w-4 h-4" />
				) : (
					<Maximize2 className="w-4 h-4" />
				)}
			</button>
		</div>
	);

	const showExpandedExtra =
		Boolean(expandedHeaderExtra) && (isExpanded || isCapturing);

	const renderHeader = (expanded: boolean) => (
		<div
			className={cn(
				"flex flex-col z-20 w-full gap-2.5 shrink-0",
				expanded
					? "mb-4"
					: "px-2 sm:px-3 pt-1 pb-2.5 border-b border-t-border-subtle",
			)}
		>
			<div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 w-full">
				{(title || subtitle) && (
					<div className="flex items-center gap-3 min-w-0 justify-center md:justify-start">
						{expanded && (
							<div className="p-2 rounded-xl bg-theme-soft border border-theme-border hidden sm:flex items-center justify-center shrink-0">
								<Icon className="w-5 h-5 text-theme-primary" />
							</div>
						)}
						<div className="flex flex-col items-center md:items-start min-w-0">
							{title && (
								<h3
									className={cn(
										"font-bold text-t-text-primary tracking-tight truncate",
										expanded ? "text-lg sm:text-xl" : "text-sm sm:text-base",
									)}
								>
									{title}
								</h3>
							)}
							{subtitle && (
								<div
									className={cn(
										"font-medium text-t-text-tertiary leading-tight text-center md:text-left",
										expanded
											? "text-xs sm:text-sm mt-0.5"
											: "text-[11px] mt-0.5",
									)}
								>
									{subtitle}
								</div>
							)}
						</div>
					</div>
				)}

				<div className="flex flex-wrap items-center gap-2 justify-center md:justify-end shrink-0">
					{controls}
					{controls && (
						<div className="w-px h-5 bg-t-border mx-0.5 hidden sm:block" />
					)}
					{actionButtons}
				</div>
			</div>

			{showExpandedExtra && (
				<div className="w-full rounded-xl border border-t-border-subtle bg-t-bg-base/40 px-1 py-0.5">
					{expandedHeaderExtra}
				</div>
			)}

			{headerExtra && <div className="w-full">{headerExtra}</div>}
		</div>
	);

	const footerBar = footer ? (
		<div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 mt-2 pt-2.5 px-1 sm:px-3 border-t border-t-border-subtle shrink-0">
			{footer}
		</div>
	) : null;

	const chartContent = (
		<ChartContainer className="h-full min-h-0 w-full flex-1 flex flex-col gap-2">
			{topOverlay && (
				<div className="relative z-20 flex flex-wrap items-center justify-center md:justify-end w-full gap-1.5 px-1 shrink-0">
					{topOverlay}
				</div>
			)}

			<div
				ref={plotAreaRef}
				style={
					capturedPlotHeight
						? { height: `${capturedPlotHeight}px`, flex: "none" }
						: undefined
				}
				className="relative flex-1 min-h-0 w-full flex flex-col"
			>
				{watermarkVariant !== "none" && (
					<div className="absolute inset-0 flex items-center justify-center pointer-events-none z-0 opacity-[0.06] dark:opacity-[0.08]">
						<div className="flex items-center gap-2 grayscale select-none">
							<Image
								src="/logo.svg"
								alt=""
								width={watermarkVariant === "logo" ? 56 : 48}
								height={watermarkVariant === "logo" ? 56 : 48}
								aria-hidden="true"
								className={cn(
									"block dark:hidden object-contain",
									watermarkVariant === "logo"
										? "w-11 h-11 sm:w-14 sm:h-14"
										: "w-10 h-10 sm:w-12 sm:h-12",
								)}
							/>
							<Image
								src="/logo-light.svg"
								alt=""
								width={watermarkVariant === "logo" ? 56 : 48}
								height={watermarkVariant === "logo" ? 56 : 48}
								aria-hidden="true"
								className={cn(
									"hidden dark:block object-contain",
									watermarkVariant === "logo"
										? "w-11 h-11 sm:w-14 sm:h-14"
										: "w-10 h-10 sm:w-12 sm:h-12",
								)}
							/>
							{watermarkVariant === "full" && (
								<span className="text-xl sm:text-2xl font-black tracking-tighter text-t-text-primary">
									{APP_NAME}.
								</span>
							)}
						</div>
					</div>
				)}

				<div className="relative z-10 flex-1 min-h-0 w-full [&_*:focus]:outline-none flex flex-col">
					{children}
				</div>
			</div>
		</ChartContainer>
	);

	if (isExpanded) {
		return (
			<div className="fixed inset-0 z-[100] bg-t-bg-base/95 backdrop-blur-xl p-4 sm:p-8 md:p-10 flex flex-col animate-in fade-in duration-200">
				<div
					className="pointer-events-none absolute inset-0 opacity-40"
					style={{
						background:
							"radial-gradient(circle at 15% 10%, var(--theme-soft), transparent 45%)",
					}}
				/>
				<div
					ref={chartRef}
					className="relative flex flex-col flex-1 min-h-0 w-full rounded-2xl p-4 sm:p-6 bg-t-bg-panel border border-t-border shadow-2xl"
				>
					{renderHeader(true)}
					<div className="flex-1 min-h-0 w-full relative flex flex-col">
						{chartContent}
					</div>
					{footerBar}
				</div>
			</div>
		);
	}

	return (
		<div
			ref={chartRef}
			className={cn(
				"relative w-full flex flex-col group bg-t-bg-panel border border-t-border rounded-2xl p-3 sm:p-4 shadow-sm",
				isCapturing ? "h-auto min-h-full z-40" : "h-full",
			)}
		>
			{renderHeader(false)}
			<div className="flex-1 w-full min-h-0 relative z-10 flex flex-col pt-2">
				{chartContent}
			</div>
			{footerBar}
		</div>
	);
}
// ============================================================================
// REUSABLE CHART PILLS (Recharts end labels)
// ============================================================================

export const SingleValuePill = (props: any) => {
	const { x, y, value, index, customProps } = props;
	if (!customProps || x == null || y == null || value == null) return null;

	const { brushEndIndex, mode, currencySymbol, convertPLN } = customProps;
	if (index !== brushEndIndex) return null;

	const isPercentage = mode === "PERCENTAGE";
	const displayValue = isPercentage
		? `${value > 0 ? "+" : ""}${value.toFixed(2)}%`
		: `${new Intl.NumberFormat("pl-PL", {
				notation: "compact",
				maximumFractionDigits: 1,
			}).format(convertPLN(value))} ${currencySymbol}`;

	const rectWidth = Math.max(
		isPercentage ? 60 : 70,
		displayValue.length * 6.5 + 18,
	);
	const rectHeight = 22;

	return (
		<g style={{ outline: "none" }} pointerEvents="none">
			<line
				x1={x}
				y1={y}
				x2={x - 12}
				y2={y}
				stroke="var(--theme-primary)"
				strokeWidth={1.5}
				strokeDasharray="2 2"
			/>
			<rect
				x={x - 12 - rectWidth}
				y={y - rectHeight / 2}
				width={rectWidth}
				height={rectHeight}
				rx={6}
				fill="var(--theme-primary)"
			/>
			<text
				x={x - 12 - rectWidth / 2}
				y={y + 3.5}
				textAnchor="middle"
				fill="#fff"
				fontSize={10}
				fontWeight="bold"
			>
				{displayValue}
			</text>
			<circle
				cx={x}
				cy={y}
				r={4}
				fill="var(--theme-primary)"
				stroke="var(--t-bg-panel)"
				strokeWidth={2}
			/>
		</g>
	);
};
