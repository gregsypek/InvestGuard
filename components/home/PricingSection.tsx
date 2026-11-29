"use client";

import { Check, Sparkles } from "lucide-react";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";

import { Button } from "@/components/ui/button";
import { PRICING_PLANS } from "@/lib/constants/pricing";
import { cn } from "@/lib/utils";
import { useChartContext } from "@/components/providers/ChartProvider";
import { useState } from "react";

interface PricingSectionProps {
	currentRole?: string;
	compact?: boolean;
}

export default function PricingSection({
	currentRole,
	compact = false,
}: PricingSectionProps) {
	const [isYearly, setIsYearly] = useState(true);
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const getDisplayPrice = (pricePLN: number) => {
		if (pricePLN === 0) return "0";
		const converted = convertPLN(pricePLN);
		return formatCurrency(converted, 0);
	};

	const resolvePlanAction = (plan: (typeof PRICING_PLANS)[number]) => {
		if (!currentRole) {
			return {
				label: plan.buttonText,
				disabled: false,
				isCurrent: false,
			};
		}

		const isFreePlan = plan.pricePLN.monthly === 0;
		const isProPlan =
			!isFreePlan &&
			(plan.isPopular ||
				plan.id.toLowerCase().includes("pro") ||
				plan.id.toLowerCase().includes("sub"));

		if (currentRole === "REGULAR") {
			if (isFreePlan) {
				return { label: "Twój obecny plan", disabled: true, isCurrent: true };
			}
			return { label: "Wkrótce dostępne", disabled: true, isCurrent: false };
		}

		if (currentRole === "SUBSCRIBER") {
			if (isProPlan) {
				return { label: "Twój obecny plan", disabled: true, isCurrent: true };
			}
			if (isFreePlan) {
				return { label: "Plan podstawowy", disabled: true, isCurrent: false };
			}
			return { label: "Wkrótce dostępne", disabled: true, isCurrent: false };
		}

		// ADMIN role
		if (!isFreePlan && !isProPlan) {
			return { label: "Twój obecny plan", disabled: true, isCurrent: true };
		}
		return { label: "W pakiecie Admin", disabled: true, isCurrent: false };
	};

	return (
		<section
			className={cn(
				"relative z-10 w-full",
				compact ? "py-2" : "py-24 container mx-auto px-4 max-w-6xl",
			)}
		>
			<div className={cn("text-center", compact ? "mb-8" : "mb-16")}>
				{!compact && (
					<>
						<h2 className="text-3xl md:text-5xl font-black tracking-tighter text-t-text-primary mb-4">
							Prosty cennik,{" "}
							<span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-500 to-cyan-400">
								żadnych ukrytych opłat
							</span>
						</h2>
						<p className="text-t-text-secondary text-lg max-w-2xl mx-auto font-medium">
							Wybierz plan dopasowany do Twojego stylu inwestowania. Oszczędź
							16% wybierając rozliczenie roczne (2 miesiące gratis).
						</p>
					</>
				)}

				{/* Billing period switch */}
				<div
					className={cn(
						"flex items-center justify-center gap-3",
						compact ? "mt-2" : "mt-10",
					)}
				>
					<span
						className={cn(
							"text-xs sm:text-sm font-bold transition-colors",
							!isYearly ? "text-t-text-primary" : "text-t-text-tertiary",
						)}
					>
						Miesięcznie
					</span>
					<button
						type="button"
						onClick={() => setIsYearly(!isYearly)}
						aria-label="Przełącz okres rozliczeniowy"
						className="relative w-12 h-6 rounded-full bg-t-bg-sticky border border-t-border transition-colors focus:outline-none cursor-pointer"
					>
						<div
							className={cn(
								"absolute top-[2px] left-[3px] w-4.5 h-4.5 rounded-full bg-theme-primary transition-transform duration-300 shadow-xs",
								isYearly ? "translate-x-6" : "translate-x-0",
							)}
						/>
					</button>
					<div className="flex items-center gap-2">
						<span
							className={cn(
								"text-xs sm:text-sm font-bold transition-colors",
								isYearly ? "text-t-text-primary" : "text-t-text-tertiary",
							)}
						>
							Rocznie
						</span>
						<span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500 text-[10px] font-black uppercase tracking-widest border border-emerald-500/20">
							-16%
						</span>
					</div>
				</div>
			</div>

			{/* Pricing cards */}
			<div
				className={cn(
					"grid grid-cols-1 md:grid-cols-3 items-stretch",
					compact ? "gap-4" : "gap-6 md:gap-8 items-start",
				)}
			>
				{PRICING_PLANS.map((plan) => {
					const basePrice = isYearly
						? plan.pricePLN.yearly / 12
						: plan.pricePLN.monthly;
					const displayPrice = getDisplayPrice(basePrice);
					const { label, disabled, isCurrent } = resolvePlanAction(plan);

					return (
						<div
							key={plan.id}
							className={cn(
								"relative flex flex-col rounded-2xl border transition-all duration-300 bg-t-bg-panel",
								compact ? "p-5" : "p-8 rounded-3xl shadow-lg",
								isCurrent
									? "border-theme-border ring-1 ring-theme-primary/30"
									: plan.isPopular && !compact
										? "border-blue-500 shadow-[0_0_40px_rgba(59,130,246,0.15)] md:-translate-y-4"
										: "border-t-border",
							)}
						>
							{(plan.badge || isCurrent) && (
								<div
									className={cn(
										"absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-0.5 text-[9px] font-black uppercase tracking-widest rounded-full flex items-center gap-1 whitespace-nowrap",
										isCurrent
											? "bg-theme-soft text-theme-primary border border-theme-border"
											: "bg-blue-500 text-white shadow-sm",
									)}
								>
									{!isCurrent && plan.isPopular && (
										<Sparkles className="w-2.5 h-2.5" />
									)}
									{isCurrent ? "Aktywny pakiet" : plan.badge}
								</div>
							)}

							<div className={cn(compact ? "mb-4" : "mb-8")}>
								<h3 className="text-lg font-black text-t-text-primary mb-1">
									{plan.name}
								</h3>
								<p className="text-xs text-t-text-tertiary leading-relaxed font-medium min-h-[2.5rem]">
									{plan.description}
								</p>
							</div>

							<div
								className={cn(
									"flex items-baseline gap-1 font-mono num",
									compact ? "mb-5" : "mb-8",
								)}
							>
								<span
									className={cn(
										"font-black tracking-tighter text-t-text-primary",
										compact ? "text-3xl" : "text-4xl",
									)}
								>
									{displayPrice}
								</span>
								<span className="text-sm font-bold text-t-text-secondary mr-1">
									{currencySymbol}
								</span>
								<span className="text-xs font-medium text-t-text-tertiary">
									/ mc
								</span>
							</div>

							<Button
								variant={isCurrent ? "outline" : plan.buttonVariant}
								disabled={disabled}
								className={cn(
									"w-full h-10 rounded-xl font-bold uppercase tracking-widest text-[10px] transition-all",
									compact ? "mb-5" : "h-12 text-[11px] mb-8",
									isCurrent
										? "border-theme-border bg-theme-soft text-theme-primary opacity-100"
										: disabled
											? "border-t-border bg-t-bg-base text-t-text-tertiary opacity-70 cursor-not-allowed"
											: plan.isPopular
												? "bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-500/25 border-0"
												: "border-t-border bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10",
								)}
							>
								{label}
							</Button>

							<div className="flex flex-col gap-2.5 grow">
								<p className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary mb-0.5">
									Zawiera:
								</p>
								{plan.features.map((feature, i) => (
									<div key={i} className="flex items-start gap-2.5">
										<div className="mt-0.5 rounded-full bg-t-bg-sticky border border-t-border-subtle p-0.5 shrink-0">
											<Check className="w-3 h-3 text-t-text-secondary" />
										</div>
										<span className="text-xs font-medium text-t-text-secondary leading-snug">
											{feature}
										</span>
									</div>
								))}
							</div>
						</div>
					);
				})}
			</div>
		</section>
	);
}
