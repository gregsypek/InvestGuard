"use client";

import {
	ChevronLeft,
	ChevronRight,
	Layers,
	LayoutGrid,
	Pause,
	Play,
} from "lucide-react";
import React, {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";

import PortfolioCard from "./PortfolioCard";
import { PortfolioWithAssets } from "@/lib/types";
import { cn } from "@/lib/utils";

type PortfolioItem = PortfolioWithAssets & { colorTheme?: string };

interface PortfolioOrbitCarouselProps {
	portfolios: PortfolioItem[];
	isDemo?: boolean;
	defaultPortfolioId?: string | null;
	totalAllPortfoliosValue?: number;
	headerSelectedIds?: string[];
	isAllSelected?: boolean;
	autoPlayIntervalMs?: number;
}

type DeckGeom = {
	x: number;
	y: number;
	rot: number;
	scale: number;
	opacity: number;
	zIndex: number;
	depth: number;
};

// Keep fixed height aligned with PortfolioCard layout and room for tilted wing cards
const CARD_HEIGHT_PX = 342;
const DRAG_THRESHOLD_PX = 6;
const LERP_FACTOR = 0.14;

const THEME_GLOW_MAP: Record<string, string> = {
	emerald: "rgba(16, 185, 129, 0.20)",
	blue: "rgba(59, 130, 246, 0.20)",
	violet: "rgba(139, 92, 246, 0.20)",
	amber: "rgba(245, 158, 11, 0.18)",
	rose: "rgba(244, 63, 94, 0.18)",
	slate: "rgba(148, 163, 184, 0.16)",
};

function getPortfolioValue(portfolio: PortfolioItem): number {
	return portfolio.assets.reduce(
		(sum, asset) => sum + (asset.currentValue || 0),
		0,
	);
}

function wrapIndex(index: number, count: number): number {
	if (count <= 0) return 0;
	return ((index % count) + count) % count;
}

function signedCircularOffset(
	index: number,
	angle: number,
	count: number,
): number {
	const raw = (((index - angle) % count) + count) % count;
	return raw >= count / 2 ? raw - count : raw;
}

function shortestSignedDelta(from: number, to: number, count: number): number {
	return signedCircularOffset(to, from, count);
}

function getResponsiveCardWidth(stageWidth: number): number {
	if (stageWidth < 480) return Math.max(248, Math.min(304, stageWidth - 72));
	if (stageWidth < 768) return Math.min(312, stageWidth - 96);
	if (stageWidth < 1200) return 336;
	return 356;
}
// Keep neighboring cards clearly peeking on mobile without clipping rotated corners
function computeMobileWingX(
	stageWidth: number,
	cardWidth: number,
	rotDeg: number,
	scale: number,
	desiredPeek = 30,
): number {
	const rad = (Math.abs(rotDeg) * Math.PI) / 180;
	const rotatedHalfWidth =
		((cardWidth * scale) / 2) * Math.cos(rad) +
		((CARD_HEIGHT_PX * scale) / 2) * Math.sin(rad);
	const centerHalfWidth = cardWidth / 2;
	const maxWingX = Math.max(22, stageWidth / 2 - 6 - rotatedHalfWidth);
	const desiredWingX =
		stageWidth < 480
			? centerHalfWidth + desiredPeek - rotatedHalfWidth
			: cardWidth * 0.36;
	return Math.min(maxWingX, desiredWingX);
}

// Compute fanned playing-card geometry smoothly for any portfolio count (1, 2, 3, 4, 5+)
function computeDeckGeometry(
	index: number,
	angle: number,
	count: number,
	stageWidth: number,
	cardWidth: number,
): DeckGeom {
	if (count <= 1) {
		return {
			x: 0,
			y: 0,
			rot: 0,
			scale: 1,
			opacity: 1,
			zIndex: 100,
			depth: 1,
		};
	}

	const isMobile = stageWidth < 640;

	// Keep both cards side-by-side around the center on tablet/desktop, softened stack on mobile
	if (count === 2) {
		const clamped = Math.max(-0.15, Math.min(1.15, angle));
		const focus =
			index === 0
				? Math.max(0, Math.min(1, 1 - clamped))
				: Math.max(0, Math.min(1, clamped));

		if (isMobile) {
			const side = index === 0 ? -1 : 1;
			const wingX = computeMobileWingX(stageWidth, cardWidth, 3, 0.9);
			return {
				x: (1 - focus) * (side * wingX),
				y: (1 - focus) * 10 - focus * 8,
				rot: (1 - focus) * (side * 3),
				scale: 0.9 + 0.1 * focus,
				opacity: 0.84 + 0.16 * focus,
				zIndex: Math.round(65 + focus * 35),
				depth: focus,
			};
		}

		const maxHalfSpread = Math.max(
			36,
			(stageWidth - cardWidth * 1.02) / 2 - 20,
		);
		const halfSpread = Math.min(maxHalfSpread, cardWidth * 0.62);
		const baseX = index === 0 ? -halfSpread : halfSpread;
		const centerPull = stageWidth >= 740 ? 0 : focus * (-baseX * 0.55);

		return {
			x: baseX + centerPull,
			y: (1 - focus) * 16 - focus * 10,
			rot: (1 - focus) * (index === 0 ? -4.5 : 4.5),
			scale: 0.94 + 0.08 * focus,
			opacity: 0.86 + 0.14 * focus,
			zIndex: Math.round(65 + focus * 35),
			depth: focus,
		};
	}

	const rel = signedCircularOffset(index, angle, count);
	const absRel = Math.abs(rel);

	// 3-card fan: full spread on desktop, subtle muted wing peek on mobile
	if (count === 3) {
		const theta = (rel * 2 * Math.PI) / 3;
		const sinT = Math.sin(theta);
		const cosT = Math.cos(theta);
		const depth = (cosT + 1) / 2;
		const normalized = sinT / 0.8660254;

		if (isMobile) {
			const wingX = computeMobileWingX(stageWidth, cardWidth, 3, 0.9);
			return {
				x: normalized * wingX,
				y: 14 - depth * 22,
				rot: normalized * 3,
				scale: 0.86 + 0.14 * depth,
				opacity: 0.78 + 0.22 * depth,
				zIndex: Math.round(40 + depth * 60),
				depth,
			};
		}

		const outerHalf = cardWidth * 0.95 * 0.53;
		const maxWingX = Math.max(40, stageWidth / 2 - outerHalf - 20);
		const idealWingX = Math.min(
			cardWidth * 1.06,
			Math.max(cardWidth * 0.95, stageWidth * 0.275),
		);
		const wingX = Math.min(maxWingX, idealWingX);

		return {
			x: normalized * wingX,
			y: 18 - depth * 28,
			rot: normalized * 5,
			scale: 0.89 + 0.14 * depth,
			opacity: 0.6 + 0.4 * Math.pow(depth, 0.45),
			zIndex: Math.round(40 + depth * 60),
			depth,
		};
	}

	// 4-card deck: 3 fanned cards across the front, 4th peeking symmetrically behind
	if (count === 4) {
		const theta = rel * (Math.PI / 2);
		const sinT = Math.sin(theta);
		const cosT = Math.cos(theta);
		const depth = (cosT + 1) / 2;

		if (isMobile) {
			const wingX = computeMobileWingX(stageWidth, cardWidth, 3, 0.9);
			return {
				x: sinT * wingX,
				y: 14 - depth * 22,
				rot: sinT * 3,
				scale: 0.8 + 0.2 * depth, // 0.90 on side cards -> >= 6px margin even at 320px
				opacity: 0.68 + 0.32 * depth,
				zIndex: Math.round(30 + depth * 70),
				depth,
			};
		}

		const outerHalf = cardWidth * 0.93 * 0.53;
		const maxWingX = Math.max(40, stageWidth / 2 - outerHalf - 20);
		const idealWingX = Math.min(
			cardWidth * 1.02,
			Math.max(cardWidth * 0.92, stageWidth * 0.27),
		);
		const wingX = Math.min(maxWingX, idealWingX);

		return {
			x: sinT * wingX,
			y: 16 - depth * 26 - (1 - depth) * (absRel <= 1 ? 0 : 18 * (absRel - 1)),
			rot: sinT * 5.2,
			scale: 0.8 + 0.23 * depth,
			opacity: 0.5 + 0.5 * Math.pow(depth, 0.55),
			zIndex: Math.round(30 + depth * 70),
			depth,
		};
	}

	// 5+ cards: compact muted stack on mobile, classic poker-hand fan on tablet/desktop
	const sign = rel < 0 ? -1 : rel > 0 ? 1 : 0;

	if (isMobile) {
		const wingX = computeMobileWingX(stageWidth, cardWidth, 3, 0.9);
		if (absRel <= 1) {
			return {
				x: sign * (absRel * wingX),
				y: -8 + absRel * 16,
				rot: sign * (absRel * 3),
				scale: 1 - absRel * 0.1,
				opacity: 1 - absRel * 0.16,
				zIndex: Math.round(100 - absRel * 25),
				depth: 1 - absRel * 0.5,
			};
		}
		const t = Math.min(1, absRel - 1);
		return {
			x: sign * (wingX + t * 8),
			y: 8 + t * 12,
			rot: sign * (3 + t),
			scale: 0.9 - t * 0.06,
			opacity: Math.max(0, 0.84 * (1 - t)),
			zIndex: Math.round(75 - t * 25),
			depth: Math.max(0, 0.5 * (1 - t)),
		};
	}

	const maxHalf = Math.max(48, stageWidth / 2 - cardWidth * 0.84 * 0.55 - 20);
	const step1 = Math.min(maxHalf * 0.54, cardWidth * 0.8);
	const step2 = Math.min(maxHalf, cardWidth * 1.48);

	if (absRel <= 1) {
		return {
			x: sign * (absRel * step1),
			y: -10 + absRel * 20,
			rot: sign * (absRel * 5),
			scale: 1.02 - absRel * 0.09,
			opacity: 1 - absRel * 0.12,
			zIndex: Math.round(100 - absRel * 25),
			depth: 1 - absRel * 0.35,
		};
	}

	if (absRel <= 2) {
		const t = absRel - 1;
		return {
			x: sign * (step1 + t * (step2 - step1)),
			y: 10 + t * 28,
			rot: sign * (5 + t * 5),
			scale: 0.93 - t * 0.09,
			opacity: 0.88 - t * 0.2,
			zIndex: Math.round(75 - t * 25),
			depth: 0.65 - t * 0.3,
		};
	}

	const t = Math.min(1, (absRel - 2) / 0.5);
	return {
		x: sign * (step2 * (1 - 0.15 * t)),
		y: 38 + t * 18,
		rot: sign * (10 + t * 3),
		scale: 0.84 - t * 0.08,
		opacity: Math.max(0, 0.68 * (1 - t)),
		zIndex: Math.round(50 - t * 35),
		depth: Math.max(0, 0.35 * (1 - t)),
	};
}

export default function PortfolioOrbitCarousel({
	portfolios,
	isDemo = false,
	defaultPortfolioId,
	totalAllPortfoliosValue,
	headerSelectedIds = [],
	isAllSelected = true,
	autoPlayIntervalMs = 5500,
}: PortfolioOrbitCarouselProps) {
	// Prioritize default portfolio first, then highest total value, keeping original order on ties
	const orderedPortfolios = useMemo(() => {
		return [...portfolios]
			.map((portfolio, originalIndex) => ({
				portfolio,
				originalIndex,
				totalValue: getPortfolioValue(portfolio),
				isDefault: Boolean(
					defaultPortfolioId && portfolio.id === defaultPortfolioId,
				),
			}))
			.sort((a, b) => {
				if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
				if (b.totalValue !== a.totalValue) return b.totalValue - a.totalValue;
				return a.originalIndex - b.originalIndex;
			})
			.map((entry) => entry.portfolio);
	}, [portfolios, defaultPortfolioId]);

	const count = orderedPortfolios.length;
	const orderKey = useMemo(
		() => orderedPortfolios.map((p) => p.id).join("|"),
		[orderedPortfolios],
	);

	const [viewMode, setViewMode] = useState<"deck" | "grid">("deck");
	const [activeId, setActiveId] = useState<string | null>(
		() => orderedPortfolios[0]?.id ?? null,
	);
	const [isAutoPlay, setIsAutoPlay] = useState(false);
	const [isPaused, setIsPaused] = useState(false);
	const [isDragging, setIsDragging] = useState(false);
	const [reducedMotion, setReducedMotion] = useState(false);
	// Start with a desktop-friendly default to avoid cramped initial layout before ResizeObserver fires
	const [stageWidth, setStageWidth] = useState(1100);

	const stageRef = useRef<HTMLDivElement>(null);
	const itemRefs = useRef<(HTMLDivElement | null)[]>([]);
	const currentAngleRef = useRef(0);
	const targetAngleRef = useRef(0);
	const rafRef = useRef<number | null>(null);
	const suppressClickRef = useRef(false);
	const prevOrderKeyRef = useRef(orderKey);

	const dragRef = useRef<{
		pointerId: number | null;
		startX: number;
		startAngle: number;
		hasMoved: boolean;
	}>({
		pointerId: null,
		startX: 0,
		startAngle: 0,
		hasMoved: false,
	});

	const safeActiveIndex = useMemo(() => {
		if (count === 0) return 0;
		const found = activeId
			? orderedPortfolios.findIndex((p) => p.id === activeId)
			: -1;
		return found >= 0 ? found : 0;
	}, [activeId, count, orderedPortfolios]);

	const cardWidth = useMemo(
		() => getResponsiveCardWidth(stageWidth),
		[stageWidth],
	);

	// Detect prefers-reduced-motion
	useEffect(() => {
		if (typeof window === "undefined") return;
		const media = window.matchMedia("(prefers-reduced-motion: reduce)");
		const update = () => setReducedMotion(media.matches);
		update();
		media.addEventListener("change", update);
		return () => media.removeEventListener("change", update);
	}, []);

	// Measure full available stage width dynamically
	useEffect(() => {
		if (viewMode !== "deck" || count <= 1) return;
		const el = stageRef.current;
		if (!el) return;

		const updateSize = () => {
			const nextWidth = Math.round(el.getBoundingClientRect().width);
			if (nextWidth > 0) setStageWidth(nextWidth);
		};

		updateSize();
		const observer = new ResizeObserver(updateSize);
		observer.observe(el);
		return () => observer.disconnect();
	}, [viewMode, count]);

	// Apply computed transforms directly to DOM nodes for smooth 60fps animation
	const applyTransforms = useCallback(
		(angle: number) => {
			itemRefs.current.forEach((node, index) => {
				if (!node || index >= count) return;
				const g = computeDeckGeometry(
					index,
					angle,
					count,
					stageWidth,
					cardWidth,
				);
				node.style.transform = `translate3d(-50%, -50%, 0) translate3d(${g.x.toFixed(2)}px, ${g.y.toFixed(2)}px, 0) rotate(${g.rot.toFixed(2)}deg) scale(${g.scale.toFixed(3)})`;
				node.style.opacity = g.opacity.toFixed(3);
				node.style.zIndex = String(g.zIndex);
				node.style.pointerEvents = g.opacity < 0.15 ? "none" : "auto";
			});
		},
		[cardWidth, count, stageWidth],
	);

	// Preserve focus on the same portfolio when ordering changes (e.g. starring a new default)
	useEffect(() => {
		if (count <= 0) {
			prevOrderKeyRef.current = "";
			return;
		}
		if (orderKey === prevOrderKeyRef.current) return;

		prevOrderKeyRef.current = orderKey;
		if (rafRef.current !== null) {
			window.cancelAnimationFrame(rafRef.current);
			rafRef.current = null;
		}

		const matchedIdx = activeId
			? orderedPortfolios.findIndex((p) => p.id === activeId)
			: -1;
		const nextIdx = matchedIdx >= 0 ? matchedIdx : 0;

		currentAngleRef.current = nextIdx;
		targetAngleRef.current = nextIdx;
		if (viewMode === "deck" && count > 1) {
			applyTransforms(nextIdx);
		}
	}, [activeId, applyTransforms, count, orderKey, orderedPortfolios, viewMode]);

	// Smoothly animate toward targetAngleRef
	const scheduleAnimation = useCallback(() => {
		if (rafRef.current !== null) return;

		const tick = () => {
			const diff = targetAngleRef.current - currentAngleRef.current;
			if (reducedMotion || Math.abs(diff) < 0.001) {
				currentAngleRef.current = targetAngleRef.current;
				applyTransforms(currentAngleRef.current);
				rafRef.current = null;
				return;
			}
			currentAngleRef.current += diff * LERP_FACTOR;
			applyTransforms(currentAngleRef.current);
			rafRef.current = window.requestAnimationFrame(tick);
		};

		rafRef.current = window.requestAnimationFrame(tick);
	}, [applyTransforms, reducedMotion]);

	// Reposition cards whenever dimensions, count, or view mode changes
	useEffect(() => {
		if (viewMode !== "deck" || count <= 1) return;
		applyTransforms(currentAngleRef.current);
		return () => {
			if (rafRef.current !== null) {
				window.cancelAnimationFrame(rafRef.current);
				rafRef.current = null;
			}
		};
	}, [applyTransforms, count, viewMode]);

	const goToIndex = useCallback(
		(nextIndex: number) => {
			if (count <= 1) return;
			const targetIdx = wrapIndex(nextIndex, count);

			if (count === 2) {
				targetAngleRef.current = targetIdx;
			} else {
				const delta = shortestSignedDelta(
					targetAngleRef.current,
					targetIdx,
					count,
				);
				targetAngleRef.current += delta;
			}

			const targetPortfolio = orderedPortfolios[targetIdx];
			if (targetPortfolio) setActiveId(targetPortfolio.id);
			scheduleAnimation();
		},
		[count, orderedPortfolios, scheduleAnimation],
	);

	const step = useCallback(
		(delta: number) => {
			if (count <= 1) return;
			goToIndex(safeActiveIndex + delta);
		},
		[count, goToIndex, safeActiveIndex],
	);

	// Optional auto-rotation
	useEffect(() => {
		if (
			!isAutoPlay ||
			isPaused ||
			isDragging ||
			reducedMotion ||
			viewMode !== "deck" ||
			count <= 1
		) {
			return;
		}
		const id = window.setInterval(() => {
			step(1);
		}, autoPlayIntervalMs);
		return () => window.clearInterval(id);
	}, [
		autoPlayIntervalMs,
		count,
		isAutoPlay,
		isDragging,
		isPaused,
		reducedMotion,
		step,
		viewMode,
	]);

	// Pointer drag handlers for tactile deck shuffling
	const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
		if (count <= 1 || viewMode !== "deck") return;
		if (e.button !== 0 && e.pointerType === "mouse") return;

		suppressClickRef.current = false;

		const target = e.target as HTMLElement | null;
		const isAllowedDragHandle = Boolean(
			target?.closest("[data-deck-drag='allow']"),
		);
		const isInteractive = Boolean(
			target?.closest("button, a, input, [role='dialog']"),
		);
		if (isInteractive && !isAllowedDragHandle) return;

		dragRef.current = {
			pointerId: e.pointerId,
			startX: e.clientX,
			startAngle: currentAngleRef.current,
			hasMoved: false,
		};
		setIsDragging(false);
	};

	const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
		const drag = dragRef.current;
		if (drag.pointerId !== e.pointerId) return;

		const dx = e.clientX - drag.startX;
		if (!drag.hasMoved && Math.abs(dx) <= DRAG_THRESHOLD_PX) return;

		if (!drag.hasMoved) {
			drag.hasMoved = true;
			suppressClickRef.current = true;
			setIsDragging(true);
			e.currentTarget.setPointerCapture(e.pointerId);
		}

		// Map horizontal drag distance to deck position smoothly
		const dragSensitivity = Math.max(190, cardWidth * 0.72);
		let nextAngle = drag.startAngle - dx / dragSensitivity;
		if (count === 2) {
			nextAngle = Math.max(-0.1, Math.min(1.1, nextAngle));
		}

		targetAngleRef.current = nextAngle;
		currentAngleRef.current = nextAngle;
		applyTransforms(nextAngle);
	};

	const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
		const drag = dragRef.current;
		if (drag.pointerId !== e.pointerId) return;

		if (drag.hasMoved) {
			if (e.currentTarget.hasPointerCapture(e.pointerId)) {
				e.currentTarget.releasePointerCapture(e.pointerId);
			}
			const snapped =
				count === 2
					? Math.max(0, Math.min(1, Math.round(currentAngleRef.current)))
					: Math.round(currentAngleRef.current);
			targetAngleRef.current = snapped;
			const nextIdx = wrapIndex(snapped, count);
			const nextPortfolio = orderedPortfolios[nextIdx];
			if (nextPortfolio) setActiveId(nextPortfolio.id);
			scheduleAnimation();
		}

		dragRef.current.pointerId = null;
		dragRef.current.hasMoved = false;
		setIsDragging(false);
	};

	const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
		if (viewMode !== "deck" || count <= 1) return;
		if (e.key === "ArrowRight") {
			e.preventDefault();
			step(1);
		} else if (e.key === "ArrowLeft") {
			e.preventDefault();
			step(-1);
		}
	};

	const activePortfolio = orderedPortfolios[safeActiveIndex];
	const activeTheme = isDemo
		? "emerald"
		: activePortfolio?.colorTheme || "blue";
	const glowColor = THEME_GLOW_MAP[activeTheme] || THEME_GLOW_MAP.blue;

	if (count === 0) return null;

	// Single portfolio: keep clean full-card layout without deck controls
	if (count === 1) {
		const single = orderedPortfolios[0];
		return (
			<div className="col-span-full w-full min-w-0">
				<div className="max-w-xl">
					<PortfolioCard
						portfolio={single}
						isDemo={isDemo}
						defaultPortfolioId={defaultPortfolioId}
						totalAllPortfoliosValue={totalAllPortfoliosValue}
						isDimmed={!isAllSelected && !headerSelectedIds.includes(single.id)}
					/>
				</div>
			</div>
		);
	}

	return (
		<div
			className="col-span-full w-full min-w-0"
			onMouseEnter={() => setIsPaused(true)}
			onMouseLeave={() => setIsPaused(false)}
			onFocus={() => setIsPaused(true)}
			onBlur={() => setIsPaused(false)}
			onKeyDown={handleKeyDown}
			tabIndex={0}
			aria-label="Przeglądarka portfeli"
		>
			{viewMode === "grid" ? (
				<div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
					{orderedPortfolios.map((p) => (
						<div key={p.id} className="w-full min-w-0">
							<PortfolioCard
								portfolio={p}
								isDemo={isDemo}
								defaultPortfolioId={defaultPortfolioId}
								totalAllPortfoliosValue={totalAllPortfoliosValue}
								isDimmed={!isAllSelected && !headerSelectedIds.includes(p.id)}
							/>
						</div>
					))}
				</div>
			) : (
				<div
					ref={stageRef}
					onPointerDown={handlePointerDown}
					onPointerMove={handlePointerMove}
					onPointerUp={finishDrag}
					onPointerCancel={finishDrag}
					className={cn(
						"relative isolate z-0 w-full h-[440px] sm:h-[468px] select-none overflow-x-clip touch-pan-y",
						isDragging ? "cursor-grabbing" : "cursor-grab",
					)}
				>
					{/* Subtle radial ambient glow tinted by the active portfolio theme */}
					<div
						aria-hidden="true"
						className="pointer-events-none absolute inset-x-0 bottom-4 mx-auto h-52 w-[78%] max-w-4xl rounded-full blur-3xl transition-colors duration-500"
						style={{
							background: `radial-gradient(ellipse at center, ${glowColor} 0%, transparent 72%)`,
						}}
					/>

					{/* Faint curved table line anchoring the fanned deck */}
					<div
						aria-hidden="true"
						className="pointer-events-none absolute inset-x-8 bottom-8 mx-auto h-px max-w-5xl bg-gradient-to-r from-transparent via-t-border-subtle/60 to-transparent"
					/>

					{/* Desktop floating wing buttons utilizing outer margins */}
					<button
						type="button"
						onClick={() => step(-1)}
						aria-label="Poprzedni portfel"
						className="hidden lg:flex absolute left-2 xl:left-4 top-1/2 z-[120] h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-t-border-subtle bg-t-bg-surface/85 text-t-text-secondary backdrop-blur-sm transition-colors hover:border-t-text-secondary hover:text-t-text-primary cursor-pointer"
					>
						<ChevronLeft className="h-5 w-5" />
					</button>
					<button
						type="button"
						onClick={() => step(1)}
						aria-label="Następny portfel"
						className="hidden lg:flex absolute right-2 xl:right-4 top-1/2 z-[120] h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-t-border-subtle bg-t-bg-surface/85 text-t-text-secondary backdrop-blur-sm transition-colors hover:border-t-text-secondary hover:text-t-text-primary cursor-pointer"
					>
						<ChevronRight className="h-5 w-5" />
					</button>

					{/* Fanned card slots */}
					{orderedPortfolios.map((p, index) => {
						const isActive = index === safeActiveIndex;
						const isDimmed =
							!isAllSelected && !headerSelectedIds.includes(p.id);

						return (
							<div
								key={p.id}
								ref={(node) => {
									itemRefs.current[index] = node;
								}}
								style={{
									width: `${cardWidth}px`,
									height: `${CARD_HEIGHT_PX}px`,
								}}
								className="group/slot absolute left-1/2 top-1/2 will-change-transform origin-center"
							>
								{/* Inner wrapper handles CSS hover lift independently from rAF transforms */}
								<div
									className={cn(
										"relative h-full w-full rounded-2xl transition-transform duration-200 ease-out",
										!isActive &&
											!isDragging &&
											"group-hover/slot:-translate-y-3",
										isActive && "shadow-[0_24px_55px_-16px_rgba(0,0,0,0.65)]",
									)}
								>
									<div
										className={cn(
											"h-full w-full",
											!isActive && "pointer-events-none",
										)}
									>
										<PortfolioCard
											portfolio={p}
											isDemo={isDemo}
											defaultPortfolioId={defaultPortfolioId}
											totalAllPortfoliosValue={totalAllPortfoliosValue}
											isDimmed={isDimmed}
										/>
									</div>

									{/* Intercept clicks on background cards so selecting them brings them forward safely */}
									{!isActive && (
										<button
											type="button"
											data-deck-drag="allow"
											onClick={() => {
												if (suppressClickRef.current) {
													suppressClickRef.current = false;
													return;
												}
												goToIndex(index);
											}}
											aria-label={`Wysuń portfel ${p.name}`}
											className="absolute inset-0 z-20 cursor-pointer rounded-2xl bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-t-accent-blue"
										/>
									)}
								</div>
							</div>
						);
					})}
				</div>
			)}

			{/* Unified full-width control dock */}
			<div className="mt-2 flex flex-wrap items-center justify-between gap-3 pt-1">
				<div className="flex flex-wrap items-center gap-1.5">
					{viewMode === "deck" && (
						<>
							<button
								type="button"
								onClick={() => step(-1)}
								aria-label="Poprzedni portfel"
								className="flex h-8 w-8 items-center justify-center rounded-lg border border-t-border-subtle bg-t-bg-surface text-t-text-secondary transition-colors hover:border-t-text-secondary hover:text-t-text-primary cursor-pointer"
							>
								<ChevronLeft className="h-4 w-4" />
							</button>

							<div className="flex flex-wrap items-center gap-1.5">
								{orderedPortfolios.map((p, index) => {
									const isActive = index === safeActiveIndex;
									return (
										<button
											key={p.id}
											type="button"
											// Inherit portfolio-specific palette from globals.css [data-theme] rules
											data-theme={isDemo ? "emerald" : p.colorTheme || "blue"}
											onClick={() => goToIndex(index)}
											className={cn(
												"max-w-[170px] truncate rounded-full border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-primary/40",
												isActive
													? "border-theme-border bg-theme-soft text-theme-primary"
													: "border-t-border-subtle bg-t-bg-panel text-t-text-secondary hover:border-theme-border hover:bg-t-hover hover:text-t-text-primary",
											)}
										>
											{p.name}
										</button>
									);
								})}
							</div>

							<button
								type="button"
								onClick={() => step(1)}
								aria-label="Następny portfel"
								className="flex h-8 w-8 items-center justify-center rounded-lg border border-t-border-subtle bg-t-bg-surface text-t-text-secondary transition-colors hover:border-t-text-secondary hover:text-t-text-primary cursor-pointer"
							>
								<ChevronRight className="h-4 w-4" />
							</button>
						</>
					)}
				</div>

				<div className="flex items-center gap-2 ml-auto">
					{viewMode === "deck" && (
						<>
							<span className="text-xs font-medium tabular-nums text-t-text-tertiary">
								{safeActiveIndex + 1} / {count}
							</span>
							<button
								type="button"
								onClick={() => setIsAutoPlay((prev) => !prev)}
								className={cn(
									"flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer",
									isAutoPlay
										? "border-t-accent-blue/50 bg-t-accent-blue/10 text-t-accent-blue"
										: "border-t-border-subtle bg-t-bg-surface text-t-text-secondary hover:text-t-text-primary",
								)}
							>
								{isAutoPlay ? (
									<Pause className="h-3.5 w-3.5" />
								) : (
									<Play className="h-3.5 w-3.5" />
								)}
								Auto
							</button>
						</>
					)}

					<button
						type="button"
						onClick={() =>
							setViewMode((prev) => (prev === "deck" ? "grid" : "deck"))
						}
						className="flex items-center gap-1.5 rounded-lg border border-t-border-subtle bg-t-bg-surface px-2.5 py-1.5 text-xs font-medium text-t-text-secondary transition-colors hover:text-t-text-primary cursor-pointer"
					>
						{viewMode === "deck" ? (
							<>
								<LayoutGrid className="h-3.5 w-3.5" />
								Siatka
							</>
						) : (
							<>
								<Layers className="h-3.5 w-3.5" />
								Talia
							</>
						)}
					</button>
				</div>
			</div>
		</div>
	);
}
