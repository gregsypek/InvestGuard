"use client";

import {
	Activity,
	CalendarClock,
	Camera,
	ChevronLeft,
	Edit3,
	Info,
	Loader2,
	Lock,
	PieChart,
	Save,
	Settings2,
	ShieldAlert,
	Star,
	Target,
	TrendingUp,
	User,
	UserCog,
	Wallet,
} from "lucide-react";
import {
	RESERVED_CONSOLIDATED_THEME,
	SELECTABLE_PORTFOLIO_THEMES,
	getPortfolioThemeHex,
} from "@/app/lib/portfolio-themes";
import React, {
	useEffect,
	useId,
	useMemo,
	useState,
	useTransition,
} from "react";
import {
	UtilityHeaderLayout,
	UtilityHeaderTile,
} from "@/components/shared/UtilityHeaderLayout";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import {
	setDefaultPortfolio,
	updatePortfolioThemes,
} from "@/lib/actions/portfolio.actions";
import { updateUserAlerts, updateUserData } from "@/lib/actions/user.actions";

import { Button } from "@/components/ui/button";
import { ChangePasswordModal } from "@/app/(root)/settings/ChangePasswordModal";
import { FilterBadge } from "@/components/shared/FilterBadge";
import Image from "next/image";
import Link from "next/link";
import { SafeActionButton } from "@/components/ui/SafeActionButton";
import { SectionLayout } from "../shared/SectionLayout";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { runSmartAlerts } from "@/lib/actions/alerts.actions";
import { toast } from "sonner";
import { useChartContext } from "../providers/ChartProvider";
import { useRouter } from "next/navigation";

const ALLOWED_AVATAR_MIME_TYPES = new Set([
	"image/jpeg",
	"image/png",
	"image/webp",
]);
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

const TABS = [
	{ id: "overview", label: "Przegląd strategii" },
	{ id: "appearance", label: "Wygląd i konto" },
	{ id: "alerts", label: "Powiadomienia" },
] as const;

type ProfileTabId = (typeof TABS)[number]["id"];

const TAB_HINTS: Record<ProfileTabId, string> = {
	overview: "Skonsolidowany obraz wszystkich portfeli",
	appearance: "Dane konta, hasło i kolorystyka portfeli",
	alerts: "Powiadomienia e-mail i ręczne skanowanie",
};

export interface UserProfileData {
	name: string;
	email: string;
	plan: string;
	avatarUrl?: string;
	planExpiresAt?: string;
	hasPassword?: boolean;
	alertBonds?: boolean;
	alertRebalancing?: boolean;
	alertPlans?: boolean;
	defaultPortfolioId?: string | null;
}

export interface PortfolioData {
	id: string;
	name: string;
	colorTheme: string;
	currentValue: number;
	goal: number | null;
	tenure: string;
}

export interface AllocationData {
	category: string;
	label: string;
	percent: number;
	colorClass: string;
}

export interface SummaryData {
	totalInvested: number;
	currentValue: number;
	totalGoal: number;
	globalTenure: string;
	globalMwr: number;
}

interface InvestorProfileClientProps {
	initialTab?: string;
	user: UserProfileData;
	initialPortfolios: PortfolioData[];
	allocations: AllocationData[];
	summary: SummaryData;
}

const inputStyles =
	"h-11 w-full bg-black/5 dark:bg-white/5 border border-t-border-subtle hover:border-t-border focus:border-theme-primary rounded-xl px-4 text-sm font-medium text-t-text-primary transition-colors outline-none focus:ring-2 focus:ring-theme-primary/25";

const buildThemeSnapshot = (items: PortfolioData[]): Record<string, string> =>
	Object.fromEntries(items.map((p) => [p.id, p.colorTheme]));

export default function InvestorProfileClient({
	initialTab,
	user,
	initialPortfolios,
	allocations,
	summary,
}: InvestorProfileClientProps) {
	const router = useRouter();
	const baseId = useId();
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	const resolvedInitialTab: ProfileTabId = TABS.some((t) => t.id === initialTab)
		? (initialTab as ProfileTabId)
		: "overview";

	const [activeTab, setActiveTab] = useState<ProfileTabId>(resolvedInitialTab);
	const [isAnimated, setIsAnimated] = useState(false);

	const [portfolios, setPortfolios] =
		useState<PortfolioData[]>(initialPortfolios);
	const [isPending, startTransition] = useTransition();
	const [updatingDefaultId, setUpdatingDefaultId] = useState<string | null>(
		null,
	);
	const [isSavingAlerts, setIsSavingAlerts] = useState(false);
	const [isTestingEmail, setIsTestingEmail] = useState(false);

	const [userName, setUserName] = useState(user.name || "");
	const [avatarFile, setAvatarFile] = useState<File | null>(null);
	const [avatarPreview, setAvatarPreview] = useState<string | null>(
		user.avatarUrl || null,
	);

	const [baseline, setBaseline] = useState(() => ({
		name: user.name || "",
		themes: buildThemeSnapshot(initialPortfolios),
	}));

	const initialAlertState = useMemo(
		() => ({
			bonds: user.alertBonds ?? true,
			rebalancing: user.alertRebalancing ?? true,
			plans: user.alertPlans ?? true,
		}),
		[user.alertBonds, user.alertRebalancing, user.alertPlans],
	);

	const [alerts, setAlerts] = useState(initialAlertState);
	const [alertsBaseline, setAlertsBaseline] = useState(initialAlertState);

	const [defaultPortfolio, setDefaultPortfolioState] = useState<string | null>(
		user.defaultPortfolioId || null,
	);

	const hasThemeChanges = portfolios.some(
		(p) => baseline.themes[p.id] !== p.colorTheme,
	);
	const hasUserChanges =
		userName.trim() !== baseline.name.trim() || avatarFile !== null;
	const hasAppearanceChanges = hasThemeChanges || hasUserChanges;

	const hasAlertChanges =
		alerts.bonds !== alertsBaseline.bonds ||
		alerts.rebalancing !== alertsBaseline.rebalancing ||
		alerts.plans !== alertsBaseline.plans;

	useEffect(() => {
		if (activeTab !== "overview") return;
		const timer = setTimeout(() => setIsAnimated(true), 80);
		return () => clearTimeout(timer);
	}, [activeTab]);

	const handleTabChange = (nextTab: ProfileTabId) => {
		if (nextTab === activeTab) return;
		if (nextTab === "overview") setIsAnimated(false);
		setActiveTab(nextTab);
	};

	const handleSetDefault = async (portfolioId: string) => {
		if (portfolioId === defaultPortfolio || updatingDefaultId || isPending) {
			return;
		}
		setUpdatingDefaultId(portfolioId);

		try {
			const result = await setDefaultPortfolio(portfolioId);
			if (result.success) {
				setDefaultPortfolioState(portfolioId);
				toast.success("Ustawiono jako portfel domyślny.");
				router.refresh();
			} else {
				toast.error(result.error || "Nie udało się zmienić portfela głównego.");
			}
		} catch {
			toast.error("Błąd połączenia podczas zmiany portfela głównego.");
		} finally {
			setUpdatingDefaultId(null);
		}
	};

	const toggleAlert = (key: keyof typeof alerts) => {
		if (isSavingAlerts) return;
		setAlerts((prev) => ({ ...prev, [key]: !prev[key] }));
	};

	const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		// Clear input value so re-selecting the same file still fires onChange
		e.target.value = "";
		if (!file) return;

		if (!ALLOWED_AVATAR_MIME_TYPES.has(file.type)) {
			toast.error("Dozwolone formaty zdjęcia to JPG, PNG lub WebP.");
			return;
		}
		if (file.size > MAX_AVATAR_BYTES) {
			toast.error("Zdjęcie nie może przekraczać 2 MB.");
			return;
		}

		setAvatarFile(file);
		const reader = new FileReader();
		reader.onloadend = () => {
			if (typeof reader.result === "string") {
				setAvatarPreview(reader.result);
			}
		};
		reader.readAsDataURL(file);
	};

	const handleSaveAlerts = async () => {
		if (!hasAlertChanges || isSavingAlerts) return;
		setIsSavingAlerts(true);
		const nextAlerts = { ...alerts };
		const toastId = toast.loading("Zapisywanie preferencji...");

		try {
			const result = await updateUserAlerts({
				alertBonds: nextAlerts.bonds,
				alertRebalancing: nextAlerts.rebalancing,
				alertPlans: nextAlerts.plans,
			});

			if (result.success) {
				setAlertsBaseline(nextAlerts);
				toast.success("Ustawienia powiadomień zostały zapisane.", {
					id: toastId,
				});
				router.refresh();
			} else {
				toast.error(result.error || "Nie udało się zapisać ustawień.", {
					id: toastId,
				});
			}
		} catch {
			toast.error("Błąd połączenia podczas zapisu powiadomień.", {
				id: toastId,
			});
		} finally {
			setIsSavingAlerts(false);
		}
	};

	const handleSaveSettings = (e: React.FormEvent<HTMLFormElement>) => {
		e.preventDefault();
		if (isPending || !hasAppearanceChanges) return;

		const trimmedName = userName.trim();
		if (trimmedName.length > 0 && trimmedName.length < 2) {
			toast.error("Imię i nazwisko musi mieć co najmniej 2 znaki.");
			return;
		}

		const nextThemes = buildThemeSnapshot(portfolios);
		const shouldSaveThemes = hasThemeChanges;
		const shouldSaveUser = hasUserChanges;

		startTransition(async () => {
			try {
				const themePromise = shouldSaveThemes
					? updatePortfolioThemes(
							portfolios.map((p) => ({
								id: p.id,
								colorTheme: p.colorTheme,
							})),
						)
					: Promise.resolve({ success: true as const });

				let userPromise: Promise<{ success: boolean; error?: string }> =
					Promise.resolve({ success: true });

				if (shouldSaveUser) {
					const formData = new FormData();
					if (trimmedName) formData.append("name", trimmedName);
					if (avatarFile) formData.append("avatar", avatarFile);
					userPromise = updateUserData(formData);
				}

				const [themeResult, userResult] = await Promise.all([
					themePromise,
					userPromise,
				]);

				const savedThemes = shouldSaveThemes && themeResult.success;
				const savedUser = shouldSaveUser && userResult.success;

				if (savedThemes || savedUser) {
					setBaseline((prev) => ({
						name: savedUser ? trimmedName || prev.name : prev.name,
						themes: savedThemes ? nextThemes : prev.themes,
					}));
					if (savedUser) {
						setUserName(trimmedName || userName);
						setAvatarFile(null);
					}
					router.refresh();
				}

				if (themeResult.success && userResult.success) {
					toast.success("Profil został pomyślnie zaktualizowany.");
					return;
				}

				if (!userResult.success) {
					toast.error(
						userResult.error || "Nie udało się zaktualizować danych konta.",
					);
				}
				if (!themeResult.success) {
					toast.error("Nie udało się zapisać motywów portfeli.");
				}
			} catch {
				toast.error("Wystąpił błąd połączenia podczas zapisu profilu.");
			}
		});
	};

	const handleTestEmail = async () => {
		if (isTestingEmail) return;
		setIsTestingEmail(true);
		const toastId = toast.loading("Wysyłanie wiadomości testowej...");

		try {
			const result = await runSmartAlerts(true);
			if (result.success) {
				toast.success("E-mail wysłany. Sprawdź skrzynkę (również SPAM).", {
					id: toastId,
				});
			} else {
				toast.error(result.error || "Wystąpił błąd wysyłki.", { id: toastId });
			}
		} catch {
			toast.error("Błąd połączenia podczas wysyłki maila testowego.", {
				id: toastId,
			});
		} finally {
			setIsTestingEmail(false);
		}
	};

	const profit = summary.currentValue - summary.totalInvested;
	const profitPercent =
		summary.totalInvested > 0 ? (profit / summary.totalInvested) * 100 : 0;
	const globalGoalProgress =
		summary.totalGoal > 0
			? (summary.currentValue / summary.totalGoal) * 100
			: 0;

	const portfoliosWithGoal = portfolios.filter(
		(p): p is PortfolioData & { goal: number } =>
			typeof p.goal === "number" && p.goal > 0,
	);

	const alertItems: {
		key: keyof typeof alerts;
		title: string;
		desc: string;
		icon: React.ElementType;
		iconWrap: string;
	}[] = [
		{
			key: "bonds",
			title: "Zapadalność obligacji",
			desc: "Otrzymaj alert w aplikacji i na e-mail, gdy do wykupu pozostanie mniej niż 30 dni lub zmieni się oprocentowanie emisji.",
			icon: ShieldAlert,
			iconWrap: "bg-indigo-500/10 border-indigo-500/25 text-indigo-500",
		},
		{
			key: "rebalancing",
			title: "Rebalancing i alokacja",
			desc: "Powiadomienia, gdy wybrane klasy aktywów przekroczą założony udział procentowy w portfelu.",
			icon: PieChart,
			iconWrap: "bg-theme-primary/10 border-theme-border text-theme-primary",
		},
		{
			key: "plans",
			title: "Dyscyplina planu",
			desc: "Przypomnienie pod koniec miesiąca, jeśli założony Plan Inwestycyjny wciąż nie został zrealizowany.",
			icon: CalendarClock,
			iconWrap: "bg-fuchsia-500/10 border-fuchsia-500/25 text-fuchsia-500",
		},
	];

	return (
		<div className="max-w-7xl mx-auto w-full space-y-6 animate-in fade-in duration-500 pb-24">
			<UtilityHeaderLayout
				breadcrumbs={
					<nav className="flex items-center gap-1.5 text-[10px] sm:text-xs md:text-sm text-slate-400 italic">
						<Link
							href="/"
							className="inline-flex items-center transition-opacity text-theme-primary hover:opacity-80 cursor-pointer font-medium mr-1"
						>
							<ChevronLeft className="h-4 w-4" />
							<span>Pulpit</span>
						</Link>
						<span className="text-slate-500">/</span>
						<span className="text-slate-200 font-medium">Profil inwestora</span>
					</nav>
				}
				metaBadge={
					<span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-theme-primary/20 border border-theme-primary/35 text-white text-[9px] font-black uppercase tracking-widest">
						{user.plan}
					</span>
				}
				title={
					<span className="flex items-center gap-3.5 min-w-0">
						<span className="relative w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-linear-to-br from-theme-primary to-indigo-600 p-0.5 shrink-0 shadow-lg overflow-hidden">
							<span className="w-full h-full bg-slate-900 rounded-full flex items-center justify-center overflow-hidden">
								{user.avatarUrl ? (
									<Image
										src={user.avatarUrl}
										alt={user.name || "Avatar"}
										width={48}
										height={48}
										unoptimized
										className="w-full h-full object-cover"
									/>
								) : (
									<User className="w-5 h-5 sm:w-6 sm:h-6 text-slate-300" />
								)}
							</span>
						</span>
						<span className="truncate">{user.name || "Inwestor"}</span>
					</span>
				}
				description={
					<>
						Kapitał pracuje od:{" "}
						<span className="font-bold text-slate-100">
							{summary.globalTenure}
						</span>
					</>
				}
				actions={
					activeTab !== "appearance" ? (
						<div className="hidden sm:block">
							<SafeActionButton
								label="Aktualizuj profil"
								icon={Edit3}
								isDemo={false}
								variant="outline"
								className="border-white/20 bg-white/5 text-white hover:bg-white/10 shadow-sm"
								onClick={() => handleTabChange("appearance")}
							/>
						</div>
					) : undefined
				}
				tabs={
					<div className="flex items-center gap-2 sm:gap-3 w-max">
						<span className="flex items-center gap-1.5 text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-widest shrink-0 px-0.5">
							<Settings2 className="w-3.5 h-3.5 text-theme-primary" /> Sekcja:
						</span>
						<div className="flex items-center gap-1.5 sm:gap-2">
							{TABS.map((t) => (
								<FilterBadge
									key={t.id}
									id={t.id}
									label={t.label}
									isSelected={activeTab === t.id}
									onToggle={(id) => {
										const matched = TABS.find((tab) => tab.id === id);
										if (matched) handleTabChange(matched.id);
									}}
									className={cn(
										"py-1.5 px-3 text-[9px] sm:text-[10px] font-bold tracking-widest rounded-lg transition-all shrink-0 border whitespace-nowrap",
										activeTab === t.id
											? "bg-theme-primary text-white border-transparent shadow-sm"
											: "bg-transparent text-slate-300 border-white/20 hover:bg-white/10",
									)}
								/>
							))}
						</div>
					</div>
				}
				tabHint={<span className="text-slate-400">{TAB_HINTS[activeTab]}</span>}
				footerLead={
					<div className="space-y-1 min-w-0">
						<span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-slate-400">
							Adres e-mail konta
						</span>
						<p className="text-sm sm:text-base font-bold tracking-tight text-slate-100 truncate max-w-[300px] sm:max-w-md leading-tight">
							{user.email || "Brak przypisanego adresu"}
						</p>
					</div>
				}
				summaryTiles={
					<>
						<UtilityHeaderTile
							label="Wartość łącznie"
							icon={<Wallet className="w-3 h-3 text-slate-400 shrink-0" />}
							value={
								<span className="text-xs sm:text-sm font-black tabular-nums whitespace-nowrap">
									{formatCurrency(convertPLN(summary.currentValue))}{" "}
									<span className="text-[10px] font-bold text-slate-400">
										{currencySymbol}
									</span>
								</span>
							}
						/>
						<UtilityHeaderTile
							label="Stopa prosta"
							icon={<TrendingUp className="w-3 h-3 text-slate-400 shrink-0" />}
							value={
								<span
									className={cn(
										"text-xs sm:text-sm font-black tabular-nums whitespace-nowrap",
										profit >= 0 ? "text-emerald-400" : "text-rose-400",
									)}
								>
									{profit > 0 ? "+" : ""}
									{profitPercent.toFixed(2)}%
								</span>
							}
						/>
						<UtilityHeaderTile
							label="Portfele"
							icon={<PieChart className="w-3 h-3 text-slate-400 shrink-0" />}
							value={
								<span className="text-xs sm:text-sm font-black tabular-nums">
									{portfolios.length}
								</span>
							}
						/>
					</>
				}
			/>

			<div className="w-full pt-1">
				{/* TAB 1: STRATEGY OVERVIEW */}
				{activeTab === "overview" && (
					<div className="space-y-6 animate-in slide-in-from-right-4 fade-in duration-300">
						<div className="bg-theme-soft/50 border border-theme-border rounded-2xl p-4 flex items-start gap-3.5">
							<div className="bg-theme-primary/10 p-2 rounded-xl border border-theme-border shrink-0">
								<Info className="w-4 h-4 text-theme-primary" />
							</div>
							<div className="min-w-0">
								<h4 className="text-sm font-bold text-t-text-primary">
									Skonsolidowany widok majątku
								</h4>
								<p className="text-xs text-t-text-tertiary mt-1 leading-relaxed max-w-3xl">
									Dane w tej sekcji sumują wszystkie Twoje portfele i pozwalają
									ocenić łączną kondycję finansową oraz realizację celów z lotu
									ptaka.
								</p>
							</div>
						</div>

						<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
							<ProfileCard
								icon={TrendingUp}
								title="Całkowita wycena (suma portfeli)"
								color="text-emerald-500"
								bgColor="bg-emerald-500/10"
							>
								<div className="space-y-3.5 mt-2">
									<div className="flex flex-wrap justify-between items-end gap-2">
										<p className="text-[10px] text-t-text-tertiary font-bold uppercase tracking-widest">
											Obecna wycena
										</p>
										<p className="text-2xl font-black text-t-text-primary tracking-tighter tabular-nums">
											{formatCurrency(convertPLN(summary.currentValue))}{" "}
											<span className="text-sm text-t-text-tertiary font-bold">
												{currencySymbol}
											</span>
										</p>
									</div>
									<div className="h-px w-full bg-t-border-subtle" />
									<div className="flex justify-between items-center text-sm font-medium">
										<span className="text-t-text-secondary">
											Zainwestowano:
										</span>
										<span className="text-t-text-primary tabular-nums">
											{formatCurrency(convertPLN(summary.totalInvested))}{" "}
											{currencySymbol}
										</span>
									</div>
									<div className="flex justify-between items-center text-sm font-bold">
										<span className="text-t-text-secondary">
											Całkowity zysk:
										</span>
										<span
											className={cn(
												"tabular-nums",
												profit >= 0 ? "text-emerald-500" : "text-rose-500",
											)}
										>
											{profit > 0 ? "+" : ""}
											{formatCurrency(convertPLN(profit))} {currencySymbol}
										</span>
									</div>
									<div className="flex justify-between items-center text-sm font-bold">
										<span className="text-t-text-secondary">Stopa prosta</span>
										<span
											className={cn(
												"tabular-nums",
												profit >= 0 ? "text-emerald-500" : "text-rose-500",
											)}
										>
											{profit > 0 ? "+" : ""}
											{profitPercent.toFixed(2)}%
										</span>
									</div>
									<div className="flex justify-between items-center text-sm font-bold group/mwr relative">
										<span className="text-t-text-secondary flex items-center gap-1.5 cursor-help">
											Stopa MWR
											<Info className="w-3.5 h-3.5 text-t-text-tertiary group-hover/mwr:text-theme-primary transition-colors" />
										</span>
										<div className="absolute left-0 bottom-6 w-64 p-2.5 bg-t-bg-panel border border-t-border rounded-xl shadow-xl opacity-0 invisible group-hover/mwr:opacity-100 group-hover/mwr:visible transition-all z-40 text-[10px] font-medium text-t-text-tertiary leading-snug pointer-events-none">
											<span className="font-bold text-t-text-primary block mb-1">
												Money-Weighted Return (XIRR)
											</span>
											Roczna stopa zwrotu uwzględniająca kwoty i daty wszystkich
											wpłat oraz wypłat. Przy stażu krótszym niż 12 miesięcy
											wynik jest annualizowany.
										</div>
										<span
											className={cn(
												"tabular-nums",
												summary.globalMwr >= 0
													? "text-emerald-500"
													: "text-rose-500",
											)}
										>
											{summary.globalMwr > 0 ? "+" : ""}
											{summary.globalMwr.toFixed(2)}%
										</span>
									</div>
								</div>
							</ProfileCard>

							<ProfileCard
								icon={Wallet}
								title="Twoje portfele (wartość i staż)"
								color="text-purple-500"
								bgColor="bg-purple-500/10"
							>
								{portfolios.length === 0 ? (
									<p className="text-xs text-t-text-tertiary italic py-6 text-center">
										Nie masz jeszcze żadnych portfeli.
									</p>
								) : (
									<div className="space-y-3.5 mt-2">
										{portfolios.map((p) => (
											<div
												key={p.id}
												className="flex justify-between items-center gap-3 border-b border-t-border-subtle pb-3 last:border-0 last:pb-0"
											>
												<div className="min-w-0">
													<div className="flex items-center gap-2 min-w-0">
														<span
															className="w-2 h-2 rounded-full shrink-0"
															style={{
																backgroundColor: getPortfolioThemeHex(
																	p.colorTheme,
																),
															}}
														/>
														<span
															className="font-bold text-sm text-t-text-primary truncate"
															title={p.name}
														>
															{p.name}
														</span>
													</div>
													<p className="text-[10px] text-t-text-tertiary font-bold uppercase tracking-widest mt-1">
														Na rynku od: {p.tenure}
													</p>
												</div>
												<span className="font-black text-sm text-t-text-primary tabular-nums whitespace-nowrap shrink-0">
													{formatCurrency(convertPLN(p.currentValue))}{" "}
													<span className="text-[10px] text-t-text-tertiary font-bold">
														{currencySymbol}
													</span>
												</span>
											</div>
										))}
									</div>
								)}
							</ProfileCard>

							<ProfileCard
								icon={Target}
								title="Realizacja celów"
								color="text-theme-primary"
								bgColor="bg-theme-primary/10"
							>
								<div className="space-y-5 mt-2">
									{summary.totalGoal > 0 ? (
										<div>
											<div className="flex justify-between items-center text-xs font-bold mb-2">
												<span className="text-t-text-secondary uppercase tracking-widest">
													Globalny cel
												</span>
												<span
													className={cn(
														"tabular-nums",
														globalGoalProgress >= 100
															? "text-emerald-500"
															: "text-theme-primary",
													)}
												>
													{globalGoalProgress.toFixed(1)}%
												</span>
											</div>
											<div className="h-2 w-full bg-black/5 dark:bg-white/5 rounded-full overflow-hidden shadow-inner">
												<div
													className={cn(
														"h-full rounded-full transition-all duration-1000 ease-out",
														globalGoalProgress >= 100
															? "bg-emerald-500"
															: "bg-linear-to-r from-theme-primary to-cyan-400",
													)}
													style={{
														width: isAnimated
															? `${Math.max(0, Math.min(globalGoalProgress, 100))}%`
															: "0%",
													}}
												/>
											</div>
											<p className="text-[10px] text-t-text-tertiary text-right mt-1.5 font-bold uppercase tracking-widest tabular-nums">
												Cel: {formatCurrency(convertPLN(summary.totalGoal))}{" "}
												{currencySymbol}
											</p>
										</div>
									) : (
										<p className="text-xs text-t-text-tertiary text-center italic py-4">
											Brak zdefiniowanych celów globalnych.
										</p>
									)}

									{portfoliosWithGoal.length > 0 && (
										<div className="space-y-3.5 pt-4 border-t border-t-border-subtle">
											{portfoliosWithGoal.map((p) => {
												const portProgress = (p.currentValue / p.goal) * 100;
												const isReached = portProgress >= 100;
												return (
													<div key={p.id}>
														<div className="flex justify-between items-center gap-2 text-[10px] font-bold mb-1.5">
															<span
																className="text-t-text-secondary truncate flex items-center gap-1.5 min-w-0"
																title={p.name}
															>
																<span className="truncate">{p.name}</span>
																{isReached && (
																	<span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 text-[8px] uppercase tracking-wider shrink-0">
																		Osiągnięty
																	</span>
																)}
															</span>
															<span className="text-t-text-primary tabular-nums shrink-0 whitespace-nowrap">
																<span className="text-t-text-tertiary font-medium mr-1.5">
																	{formatCurrency(convertPLN(p.goal))}{" "}
																	{currencySymbol}
																</span>
																<span
																	className={cn(
																		isReached && "text-emerald-500",
																	)}
																>
																	{portProgress.toFixed(1)}%
																</span>
															</span>
														</div>
														<div className="h-1.5 w-full bg-black/5 dark:bg-white/5 rounded-full overflow-hidden">
															<div
																className="h-full rounded-full transition-all duration-1000 ease-out"
																style={{
																	width: isAnimated
																		? `${Math.max(0, Math.min(portProgress, 100))}%`
																		: "0%",
																	// Loop variable is `p` in portfoliosWithGoal.map((p) => ...)
																	backgroundColor: isReached
																		? "#10b981"
																		: getPortfolioThemeHex(p.colorTheme),
																}}
															/>
														</div>
													</div>
												);
											})}
										</div>
									)}
								</div>
							</ProfileCard>

							<ProfileCard
								icon={PieChart}
								title="Rzeczywista alokacja"
								color="text-amber-500"
								bgColor="bg-amber-500/10"
							>
								{allocations.length === 0 ? (
									<p className="text-xs text-t-text-tertiary italic py-6 text-center">
										Brak aktywów do wyliczenia alokacji.
									</p>
								) : (
									<div className="space-y-3 mt-2 max-h-[220px] overflow-y-auto pr-2 custom-scrollbar">
										{allocations.map((alloc, index) => (
											<AllocationBar
												key={alloc.category}
												label={alloc.label}
												percent={alloc.percent}
												color={alloc.colorClass}
												isAnimated={isAnimated}
												index={index}
											/>
										))}
									</div>
								)}
							</ProfileCard>
						</div>
					</div>
				)}

				{/* TAB 2: APPEARANCE & ACCOUNT */}
				{activeTab === "appearance" && (
					<div className="animate-in slide-in-from-right-4 fade-in duration-300">
						<SectionLayout
							title="Dane konta i wygląd"
							titleIcon={UserCog}
							subtitle="Zarządzaj swoją tożsamością"
							description="Zaktualizuj swoje dane osobowe, zarządzaj hasłem logowania oraz przypisz motywy kolorystyczne i portfel główny."
						>
							<form
								onSubmit={handleSaveSettings}
								className="space-y-8 w-full bg-t-bg-panel border border-t-border-subtle rounded-2xl p-5 sm:p-6 shadow-sm"
							>
								<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 sm:p-5 rounded-xl bg-black/[0.03] dark:bg-white/[0.03] border border-t-border-subtle">
									<div className="space-y-1">
										<p className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
											Status konta
										</p>
										<div className="flex items-center gap-2 pt-0.5">
											<p className="text-sm font-medium text-t-text-primary">
												Aktywny plan:
											</p>
											<span className="inline-block px-2 py-0.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 rounded-md font-bold uppercase text-[10px]">
												{user.plan}
											</span>
										</div>
										<p className="text-xs font-medium text-t-text-tertiary">
											Ważność:{" "}
											<span className="font-bold text-t-text-secondary">
												{user.planExpiresAt || "Bezterminowo"}
											</span>
										</p>
									</div>
									<Button
										type="button"
										variant="outline"
										className="border-emerald-500/30 text-emerald-600 dark:text-emerald-400 font-bold rounded-xl shadow-sm cursor-not-allowed opacity-50"
										disabled
									>
										Zarządzaj subskrypcją
									</Button>
								</div>

								{/* Personal info */}
								<div className="pt-6 border-t border-t-border-subtle space-y-5">
									<div>
										<h3 className="text-base font-black tracking-tight text-t-text-primary">
											Dane osobowe
										</h3>
										<p className="text-xs font-medium text-t-text-tertiary mt-0.5">
											Zdjęcie (JPG, PNG lub WebP, max 2 MB) oraz nazwa
											wyświetlana.
										</p>
									</div>

									<div className="flex flex-col md:flex-row gap-6 sm:gap-8">
										<div className="flex flex-col items-center gap-2.5 shrink-0">
											<label
												htmlFor={`${baseId}-avatar`}
												className="relative group cursor-pointer focus-within:ring-2 focus-within:ring-theme-primary rounded-2xl"
											>
												<div className="w-28 h-28 rounded-2xl border-2 border-t-border-subtle bg-black/5 dark:bg-white/5 flex items-center justify-center overflow-hidden shadow-sm">
													{avatarPreview ? (
														<Image
															src={avatarPreview}
															alt="Podgląd avatara"
															width={112}
															height={112}
															unoptimized
															className="w-full h-full object-cover group-hover:opacity-50 transition-opacity"
														/>
													) : (
														<User className="w-12 h-12 text-t-text-tertiary group-hover:opacity-50 transition-opacity" />
													)}
												</div>
												<div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/30 rounded-2xl">
													<Camera className="w-7 h-7 text-white" />
												</div>
												<input
													id={`${baseId}-avatar`}
													type="file"
													className="sr-only"
													accept="image/jpeg,image/png,image/webp"
													disabled={isPending}
													onChange={handleAvatarChange}
												/>
											</label>
											<span className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary">
												{avatarFile ? "Nowe zdjęcie" : "Zmień avatar"}
											</span>
										</div>

										<div className="flex-1 space-y-5 min-w-0">
											<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
												<div className="space-y-1.5">
													<label
														htmlFor={`${baseId}-name`}
														className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary block"
													>
														Imię i nazwisko
													</label>
													<input
														id={`${baseId}-name`}
														type="text"
														maxLength={80}
														disabled={isPending}
														value={userName}
														onChange={(e) => setUserName(e.target.value)}
														className={inputStyles}
														placeholder="Wpisz swoje dane"
													/>
												</div>
												<div className="space-y-1.5">
													<label
														htmlFor={`${baseId}-email`}
														className="text-[10px] font-bold uppercase tracking-widest text-t-text-secondary block"
													>
														Adres e-mail
													</label>
													<input
														id={`${baseId}-email`}
														type="email"
														value={user.email}
														disabled
														className={cn(
															inputStyles,
															"opacity-70 cursor-not-allowed",
														)}
													/>
												</div>
											</div>

											<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-black/[0.03] dark:bg-white/[0.03] border border-t-border-subtle">
												<div className="flex items-center gap-3.5 min-w-0">
													<div className="w-10 h-10 rounded-xl bg-theme-primary/10 border border-theme-border text-theme-primary flex items-center justify-center shrink-0">
														<Lock className="w-4 h-4" />
													</div>
													<div className="min-w-0">
														<p className="text-sm font-bold text-t-text-primary">
															Ustawienia logowania
														</p>
														<p className="text-xs text-t-text-tertiary mt-0.5">
															{user.hasPassword
																? "Konto zabezpieczone hasłem"
																: "Zalogowano za pomocą Google OAuth"}
														</p>
													</div>
												</div>
												<ChangePasswordModal hasPassword={!!user.hasPassword} />
											</div>
										</div>
									</div>
								</div>

								{/* Portfolio colors & default portfolio */}
								<div className="pt-6 border-t border-t-border-subtle space-y-5">
									<div>
										<h3 className="text-base font-black tracking-tight text-t-text-primary">
											Kolorystyka i portfel główny
										</h3>
										<p className="text-xs font-medium text-t-text-tertiary mt-0.5">
											Wybierz motyw kolorystyczny każdego portfela oraz oznacz
											gwiazdką ten, który otwiera się domyślnie.
										</p>
									</div>
									<div className="flex items-center justify-between gap-3 p-4 rounded-xl bg-black/[0.03] dark:bg-white/[0.03] border border-t-border-subtle">
										<div className="flex items-center gap-3 min-w-0">
											<span
												className="w-6 h-6 rounded-full shrink-0 ring-2 ring-offset-2 ring-offset-t-bg-panel ring-white/20"
												style={{
													backgroundColor: getPortfolioThemeHex(
														RESERVED_CONSOLIDATED_THEME,
													),
												}}
											/>
											<div className="min-w-0">
												<p className="text-xs font-bold uppercase tracking-widest text-t-text-primary">
													Widok skonsolidowany
												</p>
												<p className="text-[11px] text-t-text-tertiary">
													Stały kolor systemowy — zarezerwowany wyłącznie dla
													podsumowania wszystkich portfeli.
												</p>
											</div>
										</div>
										<span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/5 dark:bg-white/5 border border-t-border-subtle text-[10px] font-bold uppercase tracking-wider text-t-text-secondary shrink-0">
											<Lock className="w-3 h-3" />
											Stały
										</span>
									</div>

									{portfolios.length === 0 ? (
										<p className="text-xs text-t-text-tertiary italic py-4">
											Brak portfeli do konfiguracji.
										</p>
									) : (
										<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
											{portfolios.map((portfolio) => {
												const isDefault = defaultPortfolio === portfolio.id;
												const isUpdatingThis =
													updatingDefaultId === portfolio.id;

												return (
													<div
														key={portfolio.id}
														className="p-4 sm:p-5 border border-t-border-subtle rounded-xl bg-black/[0.03] dark:bg-white/[0.03] space-y-4"
													>
														<div className="flex items-center justify-between gap-2">
															<span className="text-[11px] font-bold uppercase tracking-widest text-t-text-secondary flex items-center gap-2 min-w-0">
																<span
																	className="w-2.5 h-2.5 rounded-full shrink-0"
																	style={{
																		backgroundColor: getPortfolioThemeHex(
																			portfolio.colorTheme,
																		),
																	}}
																/>
																<span
																	className="truncate"
																	title={portfolio.name}
																>
																	{portfolio.name}
																</span>
															</span>

															<button
																type="button"
																disabled={
																	isPending ||
																	updatingDefaultId !== null ||
																	isDefault
																}
																onClick={() =>
																	void handleSetDefault(portfolio.id)
																}
																className={cn(
																	"px-2 py-1 rounded-lg transition-colors flex items-center gap-1.5 shrink-0",
																	isDefault
																		? "text-amber-500 bg-amber-500/10 cursor-default"
																		: "text-t-text-tertiary hover:bg-black/5 dark:hover:bg-white/5 hover:text-amber-500 cursor-pointer disabled:opacity-50",
																)}
																title={
																	isDefault
																		? "To jest główny portfel"
																		: "Ustaw jako główny"
																}
															>
																{isUpdatingThis ? (
																	<Loader2 className="h-3.5 w-3.5 animate-spin" />
																) : (
																	<Star
																		className={cn(
																			"h-3.5 w-3.5",
																			isDefault && "fill-current",
																		)}
																	/>
																)}
																{isDefault && (
																	<span className="text-[9px] uppercase tracking-widest font-bold">
																		Główny
																	</span>
																)}
															</button>
														</div>

														<div className="flex flex-wrap gap-2">
															{Object.entries(SELECTABLE_PORTFOLIO_THEMES).map(
																([themeName, hexColor]) => (
																	<button
																		key={themeName}
																		type="button"
																		aria-label={`Kolor ${themeName} dla ${portfolio.name}`}
																		aria-pressed={
																			portfolio.colorTheme === themeName
																		}
																		onClick={() => {
																			setPortfolios((prev) =>
																				prev.map((p) =>
																					p.id === portfolio.id
																						? { ...p, colorTheme: themeName }
																						: p,
																				),
																			);
																		}}
																		className={cn(
																			"w-7 h-7 rounded-full transition-all duration-150 border-2 cursor-pointer",
																			portfolio.colorTheme === themeName
																				? "scale-110 shadow-md ring-2 ring-offset-2 ring-offset-t-bg-panel ring-t-text-primary/25 border-white"
																				: "border-transparent opacity-75 hover:opacity-100 hover:scale-105",
																		)}
																		style={{ backgroundColor: hexColor }}
																		title={themeName}
																	/>
																),
															)}
														</div>
													</div>
												);
											})}
										</div>
									)}
								</div>

								<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-6 border-t border-t-border-subtle">
									<p className="text-[11px] font-medium text-t-text-tertiary">
										{hasAppearanceChanges ? (
											<span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-bold">
												<span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
												Masz niezapisane zmiany
											</span>
										) : (
											"Wszystkie zmiany profilu są zapisane."
										)}
									</p>
									<Button
										type="submit"
										disabled={isPending || !hasAppearanceChanges}
										className="h-11 px-6 rounded-xl bg-theme-primary hover:opacity-90 text-white font-bold uppercase tracking-wider text-xs transition-all shadow-sm disabled:opacity-50 flex items-center gap-2 cursor-pointer"
									>
										{isPending ? (
											<Loader2 className="w-4 h-4 animate-spin" />
										) : (
											<Save className="w-4 h-4" />
										)}
										{isPending ? "Zapisywanie..." : "Zapisz zmiany profilu"}
									</Button>
								</div>
							</form>
						</SectionLayout>
					</div>
				)}

				{/* TAB 3: ALERTS */}
				{activeTab === "alerts" && (
					<div className="animate-in slide-in-from-right-4 fade-in duration-300">
						<SectionLayout
							title="Konfiguracja powiadomień"
							titleIcon={ShieldAlert}
							subtitle="Kontroluj przepływ informacji"
							description="Zdecyduj, o jakich zdarzeniach system ma Cię informować za pomocą wiadomości e-mail."
						>
							<div className="w-full bg-t-bg-panel border border-t-border-subtle rounded-2xl p-5 sm:p-6 shadow-sm space-y-6">
								<div className="space-y-3">
									{alertItems.map((item) => {
										const Icon = item.icon;
										const switchId = `${baseId}-alert-${item.key}`;
										const checked = alerts[item.key];
										return (
											<label
												key={item.key}
												htmlFor={switchId}
												className={cn(
													"flex items-center justify-between gap-4 p-4 sm:p-5 rounded-xl bg-black/[0.03] dark:bg-white/[0.03] border border-t-border-subtle transition-colors hover:border-theme-primary/35",
													isSavingAlerts
														? "cursor-wait opacity-60"
														: "cursor-pointer",
												)}
											>
												<div className="flex items-start sm:items-center gap-3.5 min-w-0">
													<div
														className={cn(
															"w-10 h-10 rounded-xl border flex items-center justify-center shrink-0",
															item.iconWrap,
														)}
													>
														<Icon className="w-5 h-5" />
													</div>
													<div className="min-w-0">
														<p className="text-sm font-bold text-t-text-primary">
															{item.title}
														</p>
														<p className="text-xs text-t-text-tertiary mt-0.5 max-w-xl leading-relaxed">
															{item.desc}
														</p>
													</div>
												</div>
												<Switch
													id={switchId}
													checked={checked}
													disabled={isSavingAlerts}
													onCheckedChange={() => toggleAlert(item.key)}
													className="shrink-0"
												/>
											</label>
										);
									})}
								</div>

								<div className="flex flex-col sm:flex-row sm:items-center justify-between pt-6 border-t border-t-border-subtle gap-3">
									<Button
										type="button"
										variant="outline"
										disabled={isTestingEmail}
										onClick={() => void handleTestEmail()}
										className="w-full sm:w-auto h-11 px-5 rounded-xl border-t-border-subtle text-t-text-secondary hover:text-t-text-primary font-bold shadow-sm flex items-center justify-center gap-2 cursor-pointer"
									>
										{isTestingEmail ? (
											<Loader2 className="w-4 h-4 animate-spin" />
										) : (
											<Activity className="w-4 h-4" />
										)}
										{isTestingEmail ? "Wysyłanie..." : "Wymuś skanowanie"}
									</Button>

									<Button
										type="button"
										disabled={isSavingAlerts || !hasAlertChanges}
										onClick={() => void handleSaveAlerts()}
										className="w-full sm:w-auto h-11 px-6 rounded-xl bg-theme-primary hover:opacity-90 text-white font-bold uppercase tracking-wider text-xs transition-all shadow-sm disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
									>
										{isSavingAlerts ? (
											<Loader2 className="w-4 h-4 animate-spin" />
										) : (
											<Save className="w-4 h-4" />
										)}
										{isSavingAlerts ? "Zapisywanie..." : "Zapisz ustawienia"}
									</Button>
								</div>
							</div>
						</SectionLayout>
					</div>
				)}
			</div>
		</div>
	);
}

function ProfileCard({
	icon: Icon,
	title,
	color,
	bgColor,
	children,
}: {
	icon: React.ElementType;
	title: string;
	color: string;
	bgColor: string;
	children: React.ReactNode;
}) {
	return (
		<div className="bg-t-bg-panel border border-t-border-subtle rounded-2xl p-5 sm:p-6 shadow-sm transition-colors duration-200 flex flex-col h-full hover:border-theme-border">
			<div className="flex items-center gap-3 mb-4 shrink-0">
				<div className={cn("p-2 rounded-xl", bgColor)}>
					<Icon className={cn("w-4 h-4", color)} />
				</div>
				<h3 className="text-[11px] font-black uppercase tracking-widest text-t-text-primary">
					{title}
				</h3>
			</div>
			<div className="flex-1 min-w-0">{children}</div>
		</div>
	);
}

function AllocationBar({
	label,
	percent,
	color,
	isAnimated,
	index = 0,
}: {
	label: string;
	percent: number;
	color: string;
	isAnimated: boolean;
	index?: number;
}) {
	const delay = index * 80;
	const clamped = Math.max(0, Math.min(percent, 100));
	return (
		<div className="flex items-center gap-3 group/bar">
			<div
				className="w-32 text-[10px] font-bold text-t-text-secondary uppercase tracking-wider truncate transition-colors group-hover/bar:text-t-text-primary shrink-0"
				title={label}
			>
				{label}
			</div>
			<div className="flex-1 h-2 bg-black/5 dark:bg-white/5 rounded-full overflow-hidden">
				<div
					className={cn(
						"h-full rounded-full opacity-85 transition-all duration-1000 ease-out group-hover/bar:opacity-100",
						color,
					)}
					style={{
						width: isAnimated ? `${clamped}%` : "0%",
						transitionDelay: `${delay}ms`,
					}}
				/>
			</div>
			<div className="w-12 text-right text-[10px] font-black text-t-text-primary tabular-nums shrink-0">
				{percent.toFixed(1)}%
			</div>
		</div>
	);
}
