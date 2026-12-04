"use client";

import { APP_NAME, NAV_ITEMS } from "@/lib/constants";
import {
	AlertCircle,
	Coins,
	Globe2,
	GraduationCap,
	Menu as HamburgerIcon,
	LayoutDashboard,
	Settings,
	Wallet2,
	WalletCards,
	Wrench,
} from "lucide-react";
import {
	NotificationBell,
	NotificationItem,
} from "./shared/header/NotificationBell";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectSeparator,
	SelectTrigger,
	SelectValue,
} from "./ui/select";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetTitle,
	SheetTrigger,
} from "@/components/ui/sheet";
import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import Cookies from "js-cookie";
import Image from "next/image";
import Link from "next/link";
import Menu from "./shared/DesktopNav";
import ModeToggle from "./shared/header/ModeToggle";
import { RefreshButton } from "./RefreshButton";
import { cn } from "@/lib/utils";
import { useChartContext } from "@/components/providers/ChartProvider"; // EN: Import context for global currency management

interface HeaderProps {
	portfolios: { id: string; name: string; colorTheme?: string }[];
	userButton: React.ReactNode;
	selectedPortfolioId: string;
	userRole: string;
	lastUpdated?: string | null;
	colorTheme?: string;
	notifications?: NotificationItem[];
}

export default function Header({
	portfolios,
	userButton,
	selectedPortfolioId,
	userRole,
	lastUpdated,
	notifications,
}: HeaderProps) {
	const pathname = usePathname();
	const searchParams = useSearchParams();
	const isDemoMode = pathname.startsWith("/demo");
	const router = useRouter();

	// EN: Consume currency state and setter from global ChartContext
	const { currency, setCurrency } = useChartContext();

	const [isMobileOpen, setIsMobileOpen] = useState(false);

	// const urlPortfolioId =
	// 	searchParams.get("portfolioId") || searchParams.get("portfolio");
	// 🚀 FIX: Globalny Header reaguje TYLKO na swój własny parametr, ignorując lokalny filtr Activity
	const urlPortfolioId = searchParams.get("portfolioId");
	const strategy = searchParams.get("s");
	const segments = pathname.split("/");

	const getPathId = () => {
		const targetKeys = [
			"dashboard",
			"edit",
			"planner",
			"bond-reports",
			"portfolios",
			"alpha-selection",
			"settings",
		];
		for (let i = segments.length - 1; i >= 0; i--) {
			if (targetKeys.includes(segments[i])) {
				const possibleId = segments[i + 1];
				if (possibleId && possibleId !== "new") return possibleId;
			}
		}
		return "";
	};

	const idFromPath = getPathId();
	const currentEnvId = urlPortfolioId || idFromPath;
	const isCurrentValid = portfolios.some((p) => p.id === currentEnvId);

	const rawId = isCurrentValid ? currentEnvId : (selectedPortfolioId ?? "");
	const displayValue = isDemoMode ? "" : rawId;

	const isGlobalPage =
		pathname === "/" || pathname === "/profile" || pathname === "/settings";

	const handlePortfolioChange = (id: string) => {
		if (id === "enter-demo") {
			router.push("/demo?s=dalio");
			return;
		}

		Cookies.set("selectedPortfolioId", id, { expires: 30, path: "/" });
		document.body.style.pointerEvents = "auto";

		setTimeout(() => {
			if (pathname.startsWith("/planner")) {
				router.push(`/planner?portfolioId=${id}`);
			} else if (pathname.startsWith("/activity")) {
				router.push(`/activity?portfolioId=${id}`); // 🚀 FIX: Zmienione na portfolioId z portfolio
			} else if (pathname.startsWith("/settings")) {
				router.push(`/settings?portfolioId=${id}`);
			} else {
				router.push(`/dashboard/${id}`);
			}
		}, 150);
	};

	useEffect(() => {
		if (pathname.startsWith("/demo")) return;
		const currentId = urlPortfolioId || idFromPath;
		if (currentId && currentId !== Cookies.get("selectedPortfolioId")) {
			Cookies.set("selectedPortfolioId", currentId, { expires: 30, path: "/" });
		}
	}, [urlPortfolioId, idFromPath, pathname]);

	useEffect(() => {
		const activePortfolio = portfolios.find((p) => p.id === displayValue);
		const theme = isDemoMode
			? "emerald"
			: isGlobalPage
				? "indigo"
				: activePortfolio?.colorTheme || "blue";

		const wrapper = document.getElementById("app-wrapper");
		if (wrapper) wrapper.setAttribute("data-theme", theme);
		document.documentElement.setAttribute("data-theme", theme);
	}, [displayValue, portfolios, isDemoMode, isGlobalPage]);

	const hasNoPortfolioSelected =
		!displayValue && portfolios.length > 0 && !isDemoMode && !isGlobalPage;

	return (
		<header className="flex justify-between items-center p-3 md:px-5 border-b border-t-border-subtle sticky top-0 z-50 bg-white/70 dark:bg-t-bg-sticky backdrop-blur-md shadow-sm ">
			<div className="flex items-center gap-3 flex-1">
				{/* MOBILNY HAMBURGER */}
				<div className="md:hidden">
					<Sheet open={isMobileOpen} onOpenChange={setIsMobileOpen}>
						<SheetTrigger className="p-2 rounded-xl bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 text-t-text-secondary transition-colors">
							<HamburgerIcon className="w-5 h-5" />
						</SheetTrigger>

						<SheetContent
							side="left"
							className="md:hidden flex flex-col w-72 bg-t-bg-panel border-r border-t-border-subtle text-t-text-primary p-0 shadow-2xl"
						>
							<SheetTitle className="sr-only">Menu Mobilne</SheetTitle>
							<SheetDescription className="sr-only">
								Nawigacja i ustawienia profilu
							</SheetDescription>

							<div className="p-5 border-b border-t-border-subtle flex items-center gap-3 bg-black/5 dark:bg-white/5">
								<Link
									href={isDemoMode ? "/demo" : "/"}
									onClick={() => setIsMobileOpen(false)}
									className="flex items-center gap-3 group hover:cursor-pointer"
								>
									<div className="w-10 h-10 flex items-center justify-center ">
										<Image
											src="/logo.svg"
											alt="InvestGuard"
											width={32}
											height={32}
											className="block dark:hidden"
											style={{ width: "auto", height: "auto" }}
										/>
										<Image
											src="/logo-light.svg"
											alt="InvestGuard"
											width={32}
											height={32}
											className="hidden dark:block"
											style={{ width: "auto", height: "auto" }}
										/>
									</div>
									<span className="text-xl font-black tracking-tighter text-slate-900 dark:text-slate-100">
										{APP_NAME}
										<span className="text-slate-900 dark:text-slate-100">
											.
										</span>
									</span>
								</Link>
							</div>

							<div className="flex-1 flex flex-col p-4 space-y-1.5 overflow-y-auto">
								{/* Top-level Global Overview entry (hidden in demo mode to avoid duplicate /demo link) */}
								{!isDemoMode && (
									<Link
										href="/"
										onClick={() => setIsMobileOpen(false)}
										className={cn(
											"flex items-center gap-3 px-4 py-3.5 rounded-xl text-sm font-bold tracking-wide transition-all",
											pathname === "/"
												? "bg-theme-soft text-theme-primary"
												: "hover:bg-black/5 dark:hover:bg-white/5 text-t-text-secondary hover:text-t-text-primary",
										)}
									>
										<LayoutDashboard
											className={cn(
												"w-5 h-5",
												pathname === "/"
													? "text-theme-primary"
													: "text-t-text-tertiary",
											)}
										/>
										<span>Przegląd</span>
									</Link>
								)}

								{NAV_ITEMS.map((item) => {
									const isDashboardItem = item.href === "/dashboard";
									const isActive = isDemoMode
										? isDashboardItem
											? pathname === "/demo"
											: pathname.startsWith(`/demo${item.href}`)
										: isDashboardItem
											? pathname.startsWith("/dashboard") &&
												!pathname.includes("/settings")
											: pathname.startsWith(item.href);

									let finalHref = item.href;
									if (isDemoMode) {
										if (isDashboardItem) finalHref = "/demo";
										if (item.href === "/portfolios")
											finalHref = "/demo/portfolios";
										if (item.href === "/planner") finalHref = "/demo/planner";
										if (strategy) finalHref += `?s=${strategy}`;
									} else if (rawId) {
										if (isDashboardItem) {
											finalHref = `/dashboard/${rawId}`;
										} else {
											finalHref += `?portfolioId=${rawId}`;
										}
									}

									return (
										<Link
											key={item.href}
											href={finalHref}
											onClick={() => setIsMobileOpen(false)}
											className={cn(
												"flex items-center gap-3 px-4 py-3.5 rounded-xl text-sm font-bold tracking-wide transition-all",
												isActive
													? "bg-theme-soft text-theme-primary"
													: "hover:bg-black/5 dark:hover:bg-white/5 text-t-text-secondary hover:text-t-text-primary",
												isDemoMode &&
													!["/dashboard", "/portfolios", "/planner"].includes(
														item.href,
													) &&
													"opacity-30 pointer-events-none",
											)}
										>
											<item.icon
												className={cn(
													"w-5 h-5",
													isActive
														? "text-theme-primary"
														: "text-t-text-tertiary",
												)}
											/>
											<span>{item.name}</span>
										</Link>
									);
								})}
							</div>

							{/* DOLNA SEKCJA - NARZĘDZIA I USTAWIENIA MOBILNE */}
							<div className="p-5 border-t border-t-border-subtle flex flex-col gap-2 bg-black/5 dark:bg-white/5">
								{rawId && !isDemoMode && (
									<Link
										href={`/dashboard/${rawId}/settings`}
										onClick={() => setIsMobileOpen(false)}
										className={cn(
											"flex items-center gap-3 p-2 rounded-xl transition-colors font-bold text-sm tracking-wide",
											pathname.startsWith(`/dashboard/${rawId}/settings`)
												? "bg-theme-soft text-theme-primary"
												: "text-t-text-tertiary hover:text-t-text-primary hover:bg-black/10 dark:hover:bg-white/10",
										)}
									>
										<Wrench className="w-5 h-5" />
										<span>Narzędzia Portfela</span>
									</Link>
								)}

								<Link
									href={
										rawId && !isDemoMode
											? `/settings?portfolioId=${rawId}`
											: "/settings"
									}
									onClick={() => setIsMobileOpen(false)}
									className={cn(
										"flex items-center gap-3 p-2 rounded-xl transition-colors font-bold text-sm tracking-wide",
										pathname.startsWith("/settings")
											? "bg-theme-soft text-theme-primary"
											: "text-t-text-tertiary hover:text-t-text-primary hover:bg-black/10 dark:hover:bg-white/10",
										isDemoMode && "opacity-30 pointer-events-none",
									)}
								>
									<Settings className="w-5 h-5" />
									<span>Ustawienia Systemu</span>
								</Link>

								<div className="w-full h-px bg-t-border-subtle my-2"></div>

								{/* Profil oraz Przełącznik Motywu / Waluty w wersji mobilnej */}
								<div className="flex items-center justify-between mt-1">
									<div className="flex items-center gap-2">
										<ModeToggle />

										{/* Mobile currency selector */}
										<Select
											value={currency}
											onValueChange={(val) => setCurrency(val)}
										>
											<SelectTrigger className="w-20 h-9 rounded-xl font-bold text-xs bg-black/5 dark:bg-white/5 border-t-border-subtle focus:ring-0">
												<SelectValue placeholder="PLN" />
											</SelectTrigger>
											<SelectContent className="rounded-xl border border-theme-border bg-t-bg-panel shadow-xl">
												<SelectItem value="PLN" className="text-xs font-bold">
													PLN
												</SelectItem>
												<SelectItem value="USD" className="text-xs font-bold">
													USD
												</SelectItem>
												<SelectItem value="EUR" className="text-xs font-bold">
													EUR
												</SelectItem>
												<SelectItem value="GBP" className="text-xs font-bold">
													GBP
												</SelectItem>
											</SelectContent>
										</Select>

										<div
											onClick={() => setIsMobileOpen(false)}
											className="hover:cursor-pointer flex items-center ml-1"
										>
											{userButton}
										</div>
									</div>
								</div>
							</div>
						</SheetContent>
					</Sheet>
				</div>
				{/* KONTEKSTOWY SELEKTOR PORTFELA */}
				<div className=" md:w-full">
					{isGlobalPage ? (
						<div className="flex items-center gap-2 px-4 h-9 md:h-11 md:w-80 bg-theme-soft/50 border border-theme-border rounded-xl shadow-sm text-slate-400 cursor-default">
							<Globe2 className="h-4 w-4 shrink-0" />
							<span className="font-black text-[10px] md:text-[11px] uppercase tracking-widest mt-0.5 truncate">
								Widok Skonsolidowany
							</span>
						</div>
					) : (
						<Select
							value={displayValue || undefined}
							onValueChange={handlePortfolioChange}
						>
							<SelectTrigger
								className={cn(
									"w-full md:w-80 font-black text-[10px] md:text-[11px] uppercase tracking-widest h-11 rounded-xl transition-all duration-300 ease-in-out border outline-none focus:ring-0",
									displayValue &&
										!isDemoMode &&
										"dark:bg-t-bg-sticky border-theme-border text-theme-primary shadow-sm hover:bg-theme-soft",
									hasNoPortfolioSelected &&
										"bg-amber-500/10 border-amber-500/40 text-amber-600 dark:text-amber-500 shadow-[0_0_20px_-3px_rgba(245,158,11,0.3)] animate-pulse hover:animate-none hover:bg-amber-500/20",
									isDemoMode &&
										"bg-theme-soft/50 border-theme-border text-theme-primary shadow-sm hover:bg-theme-soft",
								)}
							>
								<div className="flex items-center gap-2 overflow-hidden">
									{isDemoMode ? (
										<GraduationCap className="h-4 w-4 shrink-0 text-theme-primary" />
									) : hasNoPortfolioSelected ? (
										<AlertCircle className="h-4 w-4 shrink-0 text-amber-500" />
									) : (
										<WalletCards className="h-4 w-4 shrink-0 text-theme-primary" />
									)}
									<div className="truncate text-left mt-1 text-theme-primary">
										<SelectValue
											placeholder={
												isDemoMode
													? "Tryb Edukacyjny"
													: portfolios.length === 0
														? "Brak portfeli"
														: "WYBIERZ PORTFEL..."
											}
										/>
									</div>
								</div>
							</SelectTrigger>

							<SelectContent className="rounded-2xl border border-theme-border bg-t-bg-panel shadow-2xl p-1.5 z-100">
								<div className="flex items-center gap-2 px-3 py-2.5 text-[10px] font-black uppercase tracking-widest text-t-text-tertiary">
									<Wallet2 className="h-3.5 w-3.5" />
									TWOJE PORTFELE
								</div>
								<SelectSeparator className="bg-t-border-subtle mx-1 mb-1" />

								{portfolios.map((p) => (
									<SelectItem
										key={p.id}
										value={p.id}
										className="text-xs font-bold tracking-wide rounded-xl cursor-pointer hover:bg-theme-soft focus:bg-theme-soft focus:text-theme-primary py-2.5 transition-colors"
									>
										{p.name}
									</SelectItem>
								))}

								<SelectSeparator className="bg-t-border-subtle mx-1 my-1" />
								<SelectItem
									value="enter-demo"
									className="text-xs font-bold tracking-wide rounded-xl text-emerald-600 dark:text-emerald-500 hover:bg-emerald-500/10 focus:bg-emerald-500/10 focus:text-emerald-600 dark:focus:text-emerald-400 cursor-pointer py-2.5 transition-colors"
								>
									<div className="flex items-center gap-2">
										<GraduationCap className="h-4 w-4" />
										ZOBACZ DEMO
									</div>
								</SelectItem>
							</SelectContent>
						</Select>
					)}
				</div>
			</div>

			{/* PRAWA STRONA (DESKTOP) - ukryte na najmniejszych telefonach (hidden sm:flex) */}
			<div className="flex items-center gap-1.5 sm:gap-2 md:gap-3">
				<NotificationBell initialNotifications={notifications ?? []} />

				<Select value={currency} onValueChange={(val) => setCurrency(val)}>
					<SelectTrigger className="hidden sm:flex w-16 sm:w-20 md:w-26 h-8 md:h-11 px-3 py-0 rounded-xl font-bold text-xs bg-black/5 dark:bg-white/5 border-t-border-subtle focus:ring-0 shrink-0 self-center">
						<div className="flex items-center gap-1">
							<Coins className="h-3.5 w-3.5 text-theme-primary shrink-0 hidden md:block" />
							<SelectValue placeholder="PLN" />
						</div>
					</SelectTrigger>
					<SelectContent className="rounded-xl border border-theme-border bg-t-bg-panel shadow-xl">
						<SelectItem
							value="PLN"
							className="text-xs font-bold cursor-pointer"
						>
							<div className="flex items-center gap-1.5">
								<span>PLN</span>
								<span className="text-[10px] text-t-text-tertiary font-normal">
									(zł)
								</span>
							</div>
						</SelectItem>

						<SelectItem
							value="USD"
							className="text-xs font-bold cursor-pointer"
						>
							<div className="flex items-center gap-1.5">
								<span>USD</span>
								<span className="text-[10px] text-t-text-tertiary font-normal">
									($)
								</span>
							</div>
						</SelectItem>

						<SelectItem
							value="EUR"
							className="text-xs font-bold cursor-pointer"
						>
							<div className="flex items-center gap-1.5">
								<span>EUR</span>
								<span className="text-[10px] text-t-text-tertiary font-normal">
									(€)
								</span>
							</div>
						</SelectItem>

						<SelectItem
							value="GBP"
							className="text-xs font-bold cursor-pointer"
						>
							<div className="flex items-center gap-1.5">
								<span>GBP</span>
								<span className="text-[10px] text-t-text-tertiary font-normal">
									(£)
								</span>
							</div>
						</SelectItem>
					</SelectContent>
				</Select>
				{!isGlobalPage && displayValue && (
					<RefreshButton
						portfolioId={displayValue}
						role={userRole}
						lastUpdated={lastUpdated ? new Date(lastUpdated) : null}
					/>
				)}
				<Menu userButton={userButton} />
			</div>
		</header>
	);
}
