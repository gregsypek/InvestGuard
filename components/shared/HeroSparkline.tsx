"use client";

import { useId, useMemo } from "react";

import { cn } from "@/lib/utils";
import { usePrivacyHidden } from "./AmountPrivacyToggle";

interface HeroSparklineProps {
	/** Ordered series of historical portfolio values (at least 2 points) */
	data: number[];
	className?: string;
	/** Optional override for trend direction (defaults to last >= first) */
	positive?: boolean;
	/** Visual intensity: quiet monochrome slate (default) or muted semantic tint */
	tone?: "monochrome" | "tinted";
}

const WIDTH = 256;
const HEIGHT = 64;
const PAD_X = 6;
const PAD_Y = 12;

/** Builds a smooth SVG path through points using midpoint quadratic curves */
function buildSmoothPath(points: { x: number; y: number }[]): string {
	if (points.length === 0) return "";
	if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

	let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
	for (let i = 1; i < points.length - 1; i++) {
		const midX = (points[i].x + points[i + 1].x) / 2;
		const midY = (points[i].y + points[i + 1].y) / 2;
		d += ` Q ${points[i].x.toFixed(2)} ${points[i].y.toFixed(2)}, ${midX.toFixed(2)} ${midY.toFixed(2)}`;
	}
	const last = points[points.length - 1];
	d += ` T ${last.x.toFixed(2)} ${last.y.toFixed(2)}`;
	return d;
}

export function HeroSparkline({
	data,
	className,
	positive,
	tone = "monochrome",
}: HeroSparklineProps) {
	const isHidden = usePrivacyHidden();
	const rawId = useId().replace(/:/g, "");
	const strokeGradId = `ig-spark-stroke-${rawId}`;
	const fillGradId = `ig-spark-fill-${rawId}`;

	const chart = useMemo(() => {
		if (!data || data.length < 2) return null;

		const min = Math.min(...data);
		const max = Math.max(...data);
		const range = max - min;
		const innerW = WIDTH - PAD_X * 2;
		const innerH = HEIGHT - PAD_Y * 2;

		const points = data.map((val, idx) => ({
			x: PAD_X + (idx / (data.length - 1)) * innerW,
			// Center horizontally when all values are identical
			y:
				range === 0
					? HEIGHT / 2
					: PAD_Y + innerH - ((val - min) / range) * innerH,
		}));

		const linePath = buildSmoothPath(points);
		const first = points[0];
		const last = points[points.length - 1];
		const areaPath = `${linePath} L ${last.x.toFixed(2)} ${HEIGHT} L ${first.x.toFixed(2)} ${HEIGHT} Z`;
		const isPositive =
			positive !== undefined ? positive : data[data.length - 1] >= data[0];

		return { linePath, areaPath, last, isPositive };
	}, [data, positive]);

	if (!chart) return null;

	// Use cool slate by default, or desaturated pastel tones when explicitly requested
	const strokeColor =
		tone === "tinted" ? (chart.isPositive ? "#6ee7b7" : "#fca5a5") : "#cbd5e1";

	const fillColor =
		tone === "tinted" ? (chart.isPositive ? "#6ee7b7" : "#fca5a5") : "#94a3b8";

	// Render a faint flat dashed line when privacy mode is active
	if (isHidden) {
		return (
			<svg
				viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
				className={cn("h-12 w-48 select-none", className)}
				aria-label="Wykres ukryty"
			>
				<line
					x1={PAD_X}
					y1={HEIGHT / 2}
					x2={WIDTH - PAD_X}
					y2={HEIGHT / 2}
					stroke="#64748b"
					strokeOpacity="0.32"
					strokeWidth="1.25"
					strokeDasharray="3 6"
					strokeLinecap="round"
				/>
				<circle
					cx={WIDTH / 2}
					cy={HEIGHT / 2}
					r="2"
					fill="#94a3b8"
					fillOpacity="0.55"
				/>
			</svg>
		);
	}

	return (
		<svg
			viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
			className={cn("h-12 w-48 overflow-visible select-none", className)}
			aria-hidden="true"
		>
			<defs>
				<linearGradient id={strokeGradId} x1="0%" y1="0%" x2="100%" y2="0%">
					<stop offset="0%" stopColor={strokeColor} stopOpacity="0.16" />
					<stop offset="55%" stopColor={strokeColor} stopOpacity="0.45" />
					<stop offset="100%" stopColor={strokeColor} stopOpacity="0.72" />
				</linearGradient>
				<linearGradient id={fillGradId} x1="0%" y1="0%" x2="0%" y2="100%">
					<stop offset="0%" stopColor={fillColor} stopOpacity="0.08" />
					<stop offset="100%" stopColor={fillColor} stopOpacity="0" />
				</linearGradient>
			</defs>

			<path d={chart.areaPath} fill={`url(#${fillGradId})`} />
			<path
				d={chart.linePath}
				fill="none"
				stroke={`url(#${strokeGradId})`}
				strokeWidth="1.5"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>

			{/* Quiet endpoint indicator without heavy glow */}
			<circle
				cx={chart.last.x}
				cy={chart.last.y}
				r="4.5"
				fill={strokeColor}
				fillOpacity="0.1"
			/>
			<circle
				cx={chart.last.x}
				cy={chart.last.y}
				r="2"
				fill={strokeColor}
				fillOpacity="0.82"
			/>
		</svg>
	);
}
