"use client";

import { ReactNode, useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";
import { usePrivacyHidden } from "./AmountPrivacyToggle";

interface ParsedNumber {
	value: number;
	decimals: number;
	signed: boolean;
	suffix: string;
}

// Module-level cache survives Next.js SPA route transitions between portfolios
const lastStatCache = new Map<
	string,
	{ value: number; unitKey: string; ts: number }
>();
const CACHE_TTL_MS = 60_000;

function parseNumericValue(input: ReactNode): ParsedNumber | null {
	if (typeof input === "number" && Number.isFinite(input)) {
		return { value: input, decimals: 2, signed: false, suffix: "" };
	}
	if (typeof input !== "string") return null;

	const trimmed = input.trim();
	const match = trimmed.match(/^([+-]?)\s*([\d\s\u00A0\u202F.,]+)\s*(%?)$/);
	if (!match) return null;

	const [, sign, rawNumber, suffix] = match;
	const compact = rawNumber.replace(/[\s\u00A0\u202F]/g, "");
	if (!compact || !/\d/.test(compact)) return null;

	const lastComma = compact.lastIndexOf(",");
	const lastDot = compact.lastIndexOf(".");
	let normalized = compact;
	let decimals = 0;

	if (lastComma > -1 && lastDot > -1) {
		if (lastComma > lastDot) {
			normalized = compact.replace(/\./g, "").replace(",", ".");
			decimals = compact.length - lastComma - 1;
		} else {
			normalized = compact.replace(/,/g, "");
			decimals = compact.length - lastDot - 1;
		}
	} else if (lastComma > -1) {
		normalized = compact.replace(",", ".");
		decimals = compact.length - lastComma - 1;
	} else if (lastDot > -1) {
		const afterDot = compact.slice(lastDot + 1);
		const dotCount = (compact.match(/\./g) || []).length;
		if (dotCount > 1 || (afterDot.length === 3 && compact.indexOf(".") <= 3)) {
			normalized = compact.replace(/\./g, "");
			decimals = 0;
		} else {
			normalized = compact;
			decimals = afterDot.length;
		}
	}

	const value = Number(normalized);
	if (!Number.isFinite(value)) return null;

	return {
		value: sign === "-" ? -Math.abs(value) : value,
		decimals: Math.min(decimals, 4),
		signed: sign === "+",
		suffix,
	};
}

function formatPlNumber(
	value: number,
	decimals: number,
	signed: boolean,
	suffix: string,
): string {
	const safeValue = Object.is(value, -0) ? 0 : value;
	const formatted = new Intl.NumberFormat("pl-PL", {
		minimumFractionDigits: decimals,
		maximumFractionDigits: decimals,
	}).format(safeValue);
	const prefix = signed && safeValue > 0 ? "+" : "";
	return `${prefix}${formatted}${suffix}`;
}

interface AnimatedStatProps {
	children: ReactNode;
	/** Optional key enabling smooth transitions across Next.js route changes */
	animationKey?: string;
	/** Currency or unit string to avoid animating unrelated units across routes */
	unitKey?: string;
	durationMs?: number;
	className?: string;
	/** Replace numeric output with crisp dots when privacy mode is active */
	sensitive?: boolean;
	/** Override the default dot mask pattern (e.g. "•• •••,••" or "••,••%") */
	maskText?: string;
}

export function AnimatedStat({
	children,
	animationKey,
	unitKey = "",
	durationMs = 650,
	className,
	sensitive = true,
	maskText,
}: AnimatedStatProps) {
	const isHidden = usePrivacyHidden();
	const parsed = parseNumericValue(children);
	const targetValue = parsed ? parsed.value : null;

	const [displayValue, setDisplayValue] = useState<number | null>(targetValue);
	const currentRef = useRef<number | null>(targetValue);
	const initialStartRef = useRef<number | null>(null);
	const prevTargetRef = useRef<number | null>(targetValue);

	useEffect(() => {
		if (targetValue === null) return;

		let fromValue: number;

		if (initialStartRef.current === null) {
			const cached = animationKey ? lastStatCache.get(animationKey) : undefined;
			if (
				cached &&
				cached.unitKey === unitKey &&
				Date.now() - cached.ts < CACHE_TTL_MS &&
				cached.value !== targetValue
			) {
				fromValue = cached.value;
			} else {
				fromValue = targetValue;
			}
			initialStartRef.current = fromValue;
			currentRef.current = fromValue;
		} else if (prevTargetRef.current !== targetValue) {
			fromValue = currentRef.current ?? prevTargetRef.current ?? targetValue;
			prevTargetRef.current = targetValue;
		} else {
			fromValue = currentRef.current ?? targetValue;
		}

		if (animationKey) {
			lastStatCache.set(animationKey, {
				value: targetValue,
				unitKey,
				ts: Date.now(),
			});
		}

		if (fromValue === targetValue) {
			const frame = requestAnimationFrame(() => setDisplayValue(targetValue));
			return () => cancelAnimationFrame(frame);
		}

		const prefersReduced =
			typeof window !== "undefined" &&
			window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		const effectiveDuration = prefersReduced ? 0 : durationMs;

		let rafId = 0;
		const startTime = performance.now();

		const tick = (now: number) => {
			const progress =
				effectiveDuration === 0
					? 1
					: Math.min((now - startTime) / effectiveDuration, 1);
			// Cubic ease-out
			const eased = 1 - Math.pow(1 - progress, 3);
			const next = fromValue + (targetValue - fromValue) * eased;

			currentRef.current = next;
			setDisplayValue(next);

			if (progress < 1) {
				rafId = requestAnimationFrame(tick);
			} else {
				currentRef.current = targetValue;
			}
		};

		rafId = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(rafId);
	}, [targetValue, animationKey, unitKey, durationMs]);

	// Render sharp dots instead of CSS blur when privacy mode is enabled
	if (sensitive && isHidden) {
		const isPercent =
			parsed?.suffix === "%" ||
			(typeof children === "string" && children.trim().endsWith("%"));
		const resolvedMask = maskText ?? (isPercent ? "••,••%" : "••• •••,••");

		return (
			<span
				aria-label="Wartość ukryta"
				className={cn(
					"inline-block num select-none tracking-[0.06em] text-slate-300/90",
					className,
				)}
			>
				{resolvedMask}
			</span>
		);
	}

	const renderedContent =
		parsed && displayValue !== null
			? formatPlNumber(
					displayValue,
					parsed.decimals,
					parsed.signed,
					parsed.suffix,
				)
			: children;

	return (
		<span className={cn("inline-block", className)}>{renderedContent}</span>
	);
}
