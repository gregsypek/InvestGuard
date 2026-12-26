"use client";

import {
	Activity,
	Banknote,
	BarChart2,
	BarChart3,
	Briefcase,
	Calculator,
	ChartArea,
	Compass,
	Eye,
	EyeOff,
	Globe,
	History,
	Landmark,
	Layers,
	LifeBuoy,
	ListOrdered,
	LucideIcon,
	PieChart,
	PiggyBank,
	ShieldCheck,
	Sparkles,
	Target,
	TrendingUp,
	WalletCards,
} from "lucide-react";
import React, {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";

import { cn } from "@/lib/utils";

const ICON_MAP: Record<string, LucideIcon> = {
	Calculator,
	Banknote,
	History,
	PieChart,
	ChartArea,
	ListOrdered,
	Briefcase,
	WalletCards,
	BarChart2,
	Globe,
	Target,
	PiggyBank,
	TrendingUp,
	BarChart3,
	Activity,
	ShieldCheck,
	Landmark,
	Compass,
	Layers,
	LifeBuoy,
	Sparkles,
};

export interface SectionTab {
	id: string;
	label: string;
	/** Krótsza etykieta wyświetlana poniżej breakpointu sm (np. "Radar" zamiast "Radar Rynkowy") */
	shortLabel?: string;
	/** Nazwa ikony z ICON_MAP — wymagana przy przekazywaniu z Server Component */
	iconName?: keyof typeof ICON_MAP;
	/** Kompatybilność wsteczna dla Client Components */
	icon?: LucideIcon;
	/** Opcjonalny licznik lub wskaźnik (np. liczba aktywów) */
	badge?: string | number;
}

interface SectionNavTabsProps {
	sections: SectionTab[];
	/** Klucz localStorage (domyślnie wspólny dla całej aplikacji) */
	storageKey?: string;
	/** Klasa offsetu sticky — zmień np. na "top-16", jeśli topbar jest sticky w tym samym kontenerze */
	stickyTopClassName?: string;
	className?: string;
}

const DEFAULT_STORAGE_KEY = "gregfolio_navtabs_hidden";
const VISIBILITY_EVENT = "gregfolio:navtabs-visibility";

function subscribeVisibility(onStoreChange: () => void) {
	if (typeof window === "undefined") return () => {};
	window.addEventListener("storage", onStoreChange);
	window.addEventListener(VISIBILITY_EVENT, onStoreChange);
	return () => {
		window.removeEventListener("storage", onStoreChange);
		window.removeEventListener(VISIBILITY_EVENT, onStoreChange);
	};
}

function readHiddenPreference(storageKey: string): boolean {
	try {
		return window.localStorage.getItem(storageKey) === "true";
	} catch {
		return false;
	}
}

function findScrollParent(el: HTMLElement | null): HTMLElement | null {
	let current = el?.parentElement ?? null;
	while (current && current !== document.body) {
		const { overflowY } = window.getComputedStyle(current);
		if (
			(overflowY === "auto" || overflowY === "scroll") &&
			current.scrollHeight > current.clientHeight
		) {
			return current;
		}
		current = current.parentElement;
	}
	return null;
}

export function SectionNavTabs({
	sections,
	storageKey = DEFAULT_STORAGE_KEY,
	stickyTopClassName = "top-0",
	className,
}: SectionNavTabsProps) {
	const [activeSection, setActiveSection] = useState<string>(
		sections[0]?.id ?? "",
	);

	const navBarRef = useRef<HTMLDivElement>(null);
	const scrollStripRef = useRef<HTMLDivElement>(null);
	const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
	const isManualScrollingRef = useRef(false);
	const manualScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
		null,
	);

	const getSnapshot = useCallback(
		() => readHiddenPreference(storageKey),
		[storageKey],
	);
	const isHidden = useSyncExternalStore(
		subscribeVisibility,
		getSnapshot,
		() => false,
	);
	const isVisible = !isHidden;

	const toggleVisibility = () => {
		try {
			window.localStorage.setItem(storageKey, String(!isHidden));
		} catch {
			// Tryb prywatny lub zablokowane localStorage
		}
		window.dispatchEvent(new Event(VISIBILITY_EVENT));
	};

	// Stabilna lista ID, żeby inline'owa tablica w rodzicu nie resetowała efektu
	const sectionIdsKey = sections.map((s) => s.id).join("|");
	const sectionIds = useMemo(
		() => (sectionIdsKey ? sectionIdsKey.split("|") : []),
		[sectionIdsKey],
	);

	const effectiveActiveId = sectionIds.includes(activeSection)
		? activeSection
		: (sectionIds[0] ?? "");

	const computeActiveSection = useCallback(() => {
		if (isManualScrollingRef.current || !sectionIds.length) return;

		const elements = sectionIds
			.map((id) => ({ id, el: document.getElementById(id) }))
			.filter(
				(item): item is { id: string; el: HTMLElement } => item.el !== null,
			);

		if (!elements.length) return;

		const scrollParent = findScrollParent(elements[0].el);
		const navBottom = navBarRef.current?.getBoundingClientRect().bottom ?? 0;
		const activationLine = navBottom + 36;

		const isAtBottom = scrollParent
			? scrollParent.scrollTop + scrollParent.clientHeight >=
				scrollParent.scrollHeight - 24
			: window.innerHeight + window.scrollY >=
				document.documentElement.scrollHeight - 24;

		if (isAtBottom) {
			setActiveSection(elements[elements.length - 1].id);
			return;
		}

		let currentId = elements[0].id;
		let closestTop = -Infinity;

		for (const { id, el } of elements) {
			const top = el.getBoundingClientRect().top;
			if (top <= activationLine && top > closestTop) {
				closestTop = top;
				currentId = id;
			}
		}

		setActiveSection(currentId);
	}, [sectionIds]);

	useEffect(() => {
		if (!sectionIds.length || !isVisible) return;

		const firstEl = sectionIds
			.map((id) => document.getElementById(id))
			.find((el): el is HTMLElement => el !== null);

		const scrollTarget: HTMLElement | Window =
			findScrollParent(firstEl ?? null) ?? window;

		let rafId: number | null = null;
		const handleScroll = () => {
			if (rafId !== null) return;
			rafId = window.requestAnimationFrame(() => {
				rafId = null;
				computeActiveSection();
			});
		};

		const observer = new IntersectionObserver(handleScroll, {
			threshold: [0, 0.1, 0.5],
			rootMargin: "-64px 0px -10% 0px",
		});

		sectionIds.forEach((id) => {
			const el = document.getElementById(id);
			if (el) observer.observe(el);
		});

		scrollTarget.addEventListener("scroll", handleScroll, { passive: true });
		window.addEventListener("resize", handleScroll, { passive: true });
		handleScroll();

		return () => {
			observer.disconnect();
			scrollTarget.removeEventListener("scroll", handleScroll);
			window.removeEventListener("resize", handleScroll);
			if (rafId !== null) window.cancelAnimationFrame(rafId);
		};
	}, [sectionIds, isVisible, computeActiveSection]);

	// Sprzątanie timera przy odmontowaniu
	useEffect(() => {
		return () => {
			if (manualScrollTimerRef.current) {
				clearTimeout(manualScrollTimerRef.current);
			}
		};
	}, []);

	// Na mobile centruje aktywną zakładkę wyłącznie w poziomie (bez wpływu na scroll strony)
	useEffect(() => {
		if (!isVisible || !effectiveActiveId) return;
		const strip = scrollStripRef.current;
		const activeBtn = tabRefs.current[effectiveActiveId];
		if (!strip || !activeBtn) return;

		const stripRect = strip.getBoundingClientRect();
		const btnRect = activeBtn.getBoundingClientRect();
		const isClipped =
			btnRect.left < stripRect.left + 8 || btnRect.right > stripRect.right - 8;

		if (isClipped) {
			const targetLeft =
				strip.scrollLeft +
				(btnRect.left - stripRect.left) -
				(strip.clientWidth - btnRect.width) / 2;

			strip.scrollTo({
				left: Math.max(0, targetLeft),
				behavior: "smooth",
			});
		}
	}, [effectiveActiveId, isVisible]);

	const scrollToSection = (id: string) => {
		const el = document.getElementById(id);
		if (!el) return;

		const prefersReduced = window.matchMedia(
			"(prefers-reduced-motion: reduce)",
		).matches;

		isManualScrollingRef.current = true;
		setActiveSection(id);

		if (manualScrollTimerRef.current) {
			clearTimeout(manualScrollTimerRef.current);
		}
		manualScrollTimerRef.current = setTimeout(
			() => {
				isManualScrollingRef.current = false;
				computeActiveSection();
			},
			prefersReduced ? 50 : 750,
		);

		el.scrollIntoView({
			behavior: prefersReduced ? "auto" : "smooth",
			block: "start",
		});
	};

	if (!sections || sections.length === 0) return null;

	// Stan ukryty: kompaktowa pigułka w prawym rogu z pełnym tłem (nie wychodzi poza kontener)
	if (!isVisible) {
		return (
			<div
				className={cn(
					"sticky z-30 w-full flex justify-end py-2 pointer-events-none",
					stickyTopClassName,
					className,
				)}
			>
				<button
					type="button"
					onClick={toggleVisibility}
					aria-label="Pokaż pasek nawigacji po sekcjach"
					title="Pokaż pasek sekcji"
					className="pointer-events-auto inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-t-border bg-t-bg-panel/90 backdrop-blur-xl text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary hover:text-t-text-primary hover:border-theme-border hover:bg-theme-soft/50 shadow-xs transition-all cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-theme-primary/40"
				>
					<Eye className="w-3.5 h-3.5 text-theme-primary" aria-hidden="true" />
					<span>Sekcje</span>
				</button>
			</div>
		);
	}

	return (
		<div
			ref={navBarRef}
			className={cn(
				"w-full border-b border-t-border-subtle bg-t-bg-base/95 backdrop-blur-md",
				"md:sticky md:top-0 md:z-30", // na mobile przewija się z treścią
				className,
			)}
		>
			<nav
				aria-label="Nawigacja po sekcjach"
				className="flex items-center gap-4 h-10 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
			>
				{sections.map((tab) => {
					const isActive = effectiveActiveId === tab.id;
					return (
						<button
							key={tab.id}
							type="button"
							onClick={() => scrollToSection(tab.id)}
							aria-current={isActive ? "location" : undefined}
							className={cn(
								"relative shrink-0 h-full inline-flex items-center text-xs whitespace-nowrap transition-colors cursor-pointer",
								"border-b-2 -mb-px",
								isActive
									? "border-theme-primary text-t-text-primary font-semibold"
									: "border-transparent text-t-text-tertiary hover:text-t-text-primary font-medium",
							)}
						>
							{tab.shortLabel ?? tab.label}
						</button>
					);
				})}
			</nav>
		</div>
	);
}
