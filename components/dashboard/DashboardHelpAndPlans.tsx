"use client";

import {
	ArrowUpRight,
	BookOpen,
	CheckCircle2,
	Circle,
	Layers,
	LifeBuoy,
	ShieldCheck,
	X,
} from "lucide-react";
import { useEffect, useState } from "react";

import { APP_NAME } from "@/lib/constants";
import FaqSection from "@/components/home/FaqSection";
import Link from "next/link";
import PricingSection from "@/components/home/PricingSection";
import { SectionLayout } from "@/components/shared/SectionLayout";
import { cn } from "@/lib/utils";

interface DashboardHelpAndPlansProps {
	userRole?: string;
	portfoliosCount: number;
	assetsCount: number;
	hasGoalConfigured: boolean;
	hasRadarConfigured: boolean;
	primaryPortfolioId?: string;
}

export function DashboardHelpAndPlans({
	userRole = "REGULAR",
	portfoliosCount,
	assetsCount,
	hasGoalConfigured,
	hasRadarConfigured,
	primaryPortfolioId,
}: DashboardHelpAndPlansProps) {
	const [activeModal, setActiveModal] = useState<"guide" | "plans" | null>(
		null,
	);

	// Close modal on Escape key press
	useEffect(() => {
		if (!activeModal) return;
		const handleKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") setActiveModal(null);
		};
		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [activeModal]);

	const isProOrAdmin = userRole === "SUBSCRIBER" || userRole === "ADMIN";
	const planBadge =
		userRole === "ADMIN" ? "ADMIN" : userRole === "SUBSCRIBER" ? "PRO" : "FREE";

	const onboardingSteps = [
		{
			label: "Utwórz pierwszy portfel inwestycyjny (np. IKE, XTB, Obligacje)",
			done: portfoliosCount > 0,
			href: "/portfolios/new",
		},
		{
			label: "Zaimportuj raport CSV z XTB / PKO BP lub dodaj pozycję ręcznie",
			done: assetsCount > 0,
			href: primaryPortfolioId
				? `/dashboard/${primaryPortfolioId}/add-asset?source=overview`
				: "/portfolios",
		},
		{
			label: "Skonfiguruj Radar Rynkowy (indeksy i obserwowane walory)",
			done: hasRadarConfigured,
			href: "/settings?from=overview",
		},
		{
			label: "Zdefiniuj docelowy kapitał lub horyzont strategii w portfelu",
			done: hasGoalConfigured,
			href: primaryPortfolioId
				? `/dashboard/${primaryPortfolioId}/settings`
				: "/portfolios",
		},
	];

	const completedSteps = onboardingSteps.filter((s) => s.done).length;

	return (
		<>
			{/* Section wrapper consistent with other dashboard modules */}
			<SectionLayout
				title="Centrum Pomocy i Plany"
				titleIcon={LifeBuoy}
				subtitle="Wsparcie i subskrypcja"
				description="Przewodnik konfiguracji, baza pytań FAQ, status Twojego planu oraz środowisko modelowe."
			>
				<div className="grid grid-cols-1 md:grid-cols-3 gap-3">
					{/* Tile 1: Quick Start Guide & FAQ */}
					<button
						type="button"
						onClick={() => setActiveModal("guide")}
						className="group flex items-center justify-between gap-4 p-4 rounded-2xl border border-t-border bg-t-bg-panel hover:border-t-text-tertiary/50 transition-colors text-left cursor-pointer"
					>
						<div className="flex items-start gap-3 min-w-0">
							<div className="w-9 h-9 rounded-xl bg-t-bg-sticky border border-t-border-subtle flex items-center justify-center shrink-0">
								<BookOpen className="w-4 h-4 text-t-text-secondary" />
							</div>
							<div className="min-w-0">
								<div className="flex items-center gap-2">
									<h3 className="text-xs sm:text-sm font-bold text-t-text-primary truncate">
										Przewodnik Szybkiego Startu
									</h3>
									<span className="px-1.5 py-0.5 rounded bg-t-bg-sticky border border-t-border-subtle text-[9px] font-mono font-bold text-t-text-tertiary num shrink-0">
										{completedSteps}/{onboardingSteps.length}
									</span>
								</div>
								<p className="text-[11px] text-t-text-tertiary mt-0.5 line-clamp-1">
									Import XTB/PKO BP, cele strategii oraz baza pytań FAQ
								</p>
							</div>
						</div>
						<ArrowUpRight className="w-4 h-4 text-t-text-tertiary group-hover:text-t-text-primary shrink-0 transition-colors" />
					</button>

					{/* Tile 2: Account Tier & Refresh Limits */}
					<button
						type="button"
						onClick={() => setActiveModal("plans")}
						className="group flex items-center justify-between gap-4 p-4 rounded-2xl border border-t-border bg-t-bg-panel hover:border-t-text-tertiary/50 transition-colors text-left cursor-pointer"
					>
						<div className="flex items-start gap-3 min-w-0">
							<div className="w-9 h-9 rounded-xl bg-t-bg-sticky border border-t-border-subtle flex items-center justify-center shrink-0">
								<ShieldCheck className="w-4 h-4 text-t-text-secondary" />
							</div>
							<div className="min-w-0">
								<div className="flex items-center gap-2">
									<h3 className="text-xs sm:text-sm font-bold text-t-text-primary truncate">
										Status konta
									</h3>
									<span className="px-1.5 py-0.5 rounded bg-theme-soft border border-theme-border text-[9px] font-mono font-bold text-theme-primary uppercase tracking-wider shrink-0">
										{planBadge}
									</span>
								</div>
								<p className="text-[11px] text-t-text-tertiary mt-0.5 line-clamp-1">
									{isProOrAdmin
										? "Odświeżanie kursów bez limitu • Porównaj pakiety"
										: "Limit odświeżania kursów: 1x na 6h • Zobacz plany"}
								</p>
							</div>
						</div>
						<ArrowUpRight className="w-4 h-4 text-t-text-tertiary group-hover:text-t-text-primary shrink-0 transition-colors" />
					</button>

					{/* Tile 3: Sandbox / Strategy Comparison */}
					<Link
						href="/demo?s=dalio"
						className="group flex items-center justify-between gap-4 p-4 rounded-2xl border border-t-border bg-t-bg-panel hover:border-t-text-tertiary/50 transition-colors text-left"
					>
						<div className="flex items-start gap-3 min-w-0">
							<div className="w-9 h-9 rounded-xl bg-t-bg-sticky border border-t-border-subtle flex items-center justify-center shrink-0">
								<Layers className="w-4 h-4 text-t-text-secondary" />
							</div>
							<div className="min-w-0">
								<h3 className="text-xs sm:text-sm font-bold text-t-text-primary truncate">
									Środowisko Modelowe (Demo)
								</h3>
								<p className="text-[11px] text-t-text-tertiary mt-0.5 line-clamp-1">
									Przetestuj portfel All Weather bez ingerencji w swoje dane
								</p>
							</div>
						</div>
						<ArrowUpRight className="w-4 h-4 text-t-text-tertiary group-hover:text-t-text-primary shrink-0 transition-colors" />
					</Link>
				</div>
			</SectionLayout>

			{/* Modal: Quick Start Checklist + FAQ */}
			{activeModal === "guide" && (
				<div
					onClick={() => setActiveModal(null)}
					className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-6 animate-in fade-in duration-150"
				>
					<div
						onClick={(e) => e.stopPropagation()}
						className="relative w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-2xl border border-t-border bg-t-bg-base p-5 sm:p-8 shadow-2xl space-y-6"
					>
						<div className="flex items-start justify-between gap-4 border-b border-t-border-subtle pb-4">
							<div>
								<p className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
									Centrum Pomocy
								</p>
								<h2 className="text-xl sm:text-2xl font-black tracking-tight text-t-text-primary mt-0.5">
									Przewodnik Szybkiego Startu i FAQ
								</h2>
							</div>
							<button
								type="button"
								onClick={() => setActiveModal(null)}
								aria-label="Zamknij"
								className="p-2 rounded-xl border border-t-border bg-t-bg-panel text-t-text-secondary hover:text-t-text-primary transition-colors cursor-pointer"
							>
								<X className="w-4 h-4" />
							</button>
						</div>

						{/* Dynamic onboarding checklist without strikethrough */}
						<div className="space-y-3">
							<div className="flex items-center justify-between">
								<h3 className="text-xs font-bold uppercase tracking-widest text-t-text-secondary">
									Konfiguracja konta ({completedSteps}/{onboardingSteps.length})
								</h3>
							</div>

							<div className="divide-y divide-t-border-subtle rounded-xl border border-t-border bg-t-bg-panel overflow-hidden">
								{onboardingSteps.map((step, idx) => (
									<Link
										key={idx}
										href={step.href}
										onClick={() => setActiveModal(null)}
										className="group flex items-center justify-between gap-3 p-3.5 hover:bg-t-hover transition-colors"
									>
										<div className="flex items-center gap-3 min-w-0">
											{step.done ? (
												<CheckCircle2 className="w-4 h-4 text-gain shrink-0" />
											) : (
												<Circle className="w-4 h-4 text-t-text-tertiary shrink-0" />
											)}
											<span
												className={cn(
													"text-xs sm:text-sm font-medium truncate transition-colors",
													step.done
														? "text-t-text-secondary group-hover:text-t-text-primary"
														: "text-t-text-primary",
												)}
											>
												{step.label}
											</span>
										</div>

										<div className="flex items-center gap-2 shrink-0">
											{step.done && (
												<span className="px-1.5 py-0.5 rounded bg-gain/10 text-[9px] font-mono font-semibold uppercase tracking-wider text-gain">
													Gotowe
												</span>
											)}
											<ArrowUpRight className="w-3.5 h-3.5 text-t-text-tertiary group-hover:text-t-text-primary transition-colors" />
										</div>
									</Link>
								))}
							</div>
						</div>

						<FaqSection compact />
					</div>
				</div>
			)}

			{/* Modal: Account Plans & Limits */}
			{activeModal === "plans" && (
				<div
					onClick={() => setActiveModal(null)}
					className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-6 animate-in fade-in duration-150"
				>
					<div
						onClick={(e) => e.stopPropagation()}
						className="relative w-full max-w-5xl max-h-[88vh] overflow-y-auto rounded-2xl border border-t-border bg-t-bg-base p-5 sm:p-8 shadow-2xl space-y-6"
					>
						<div className="flex items-start justify-between gap-4 border-b border-t-border-subtle pb-4">
							<div>
								<p className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary">
									Subskrypcja i Limity
								</p>
								<h2 className="text-xl sm:text-2xl font-black tracking-tight text-t-text-primary mt-0.5">
									Porównanie planów {APP_NAME}
								</h2>
							</div>
							<button
								type="button"
								onClick={() => setActiveModal(null)}
								aria-label="Zamknij"
								className="p-2 rounded-xl border border-t-border bg-t-bg-panel text-t-text-secondary hover:text-t-text-primary transition-colors cursor-pointer"
							>
								<X className="w-4 h-4" />
							</button>
						</div>

						<PricingSection currentRole={userRole} compact />
					</div>
				</div>
			)}
		</>
	);
}
