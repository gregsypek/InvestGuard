"use client";

import {
	AlertTriangle,
	Check,
	ChevronDown,
	ChevronLeft,
	Globe,
	KeyRound,
	Landmark,
	LayoutDashboard,
	Loader2,
	Lock,
	Settings2,
	ShieldCheck,
	User,
} from "lucide-react";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { type ReactNode, useState, useTransition } from "react";
import {
	UtilityHeaderLayout,
	UtilityHeaderTile,
} from "@/components/shared/UtilityHeaderLayout";
import { ActiveSessions } from "@/components/settings/ActiveSessions";
import { BondsAdminPanel } from "@/components/BondAdminPanel";
import { ChangePasswordModal } from "./ChangePasswordModal";
import Cookies from "js-cookie";
import { DeleteAccountTool } from "./DeleteAccountTool";
import { ExportDataButton } from "@/components/settings/ExportDataButton";
import { FilterBadge } from "@/components/shared/FilterBadge";
import Link from "next/link";
import { ObservedMarketsManager } from "@/components/settings/ObservedMartektsManager";
import { SectionLayout } from "@/components/shared/SectionLayout";
import { TwoFactorManager } from "@/components/settings/TwoFactorManager";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { updateUserPreferences } from "@/lib/actions/user.actions";
import { useChartContext } from "@/components/providers/ChartProvider";
import { useRouter } from "next/navigation";

interface SettingsClientProps {
	userId: string;
	initialCurrency: string;
	initialLanguage: string;
	assets: { name: string; isObserved: boolean; category: string }[];
	maxLimit: number;
	userIndices: string[];
	initialShowBulbTip: boolean;
	initialShowMarketTicker: boolean;
	hasPassword: boolean;
	isTwoFactorEnabled: boolean;
	userRole: string;
	backLink?: { href: string; label: string } | null;
	fromDashboard?: boolean;
	email?: string | null;
}

const CURRENCY_OPTIONS = [
	{ value: "PLN", shortLabel: "PLN (Złoty)", label: "PLN — Złoty polski" },
	{ value: "USD", shortLabel: "USD (Dolar)", label: "USD — Dolar amerykański" },
	{ value: "EUR", shortLabel: "EUR (Euro)", label: "EUR — Euro" },
	{ value: "GBP", shortLabel: "GBP (Funt)", label: "GBP — Funt brytyjski" },
] as const;

const LANGUAGE_OPTIONS = [
	{ value: "PL", label: "Polski" },
	{ value: "EN", label: "English" },
] as const;

const COOKIE_OPTIONS = {
	expires: 365,
	path: "/",
	sameSite: "lax" as const,
};

export default function SettingsClient({
	userId,
	initialCurrency,
	initialLanguage,
	assets,
	maxLimit,
	userIndices,
	initialShowBulbTip,
	initialShowMarketTicker,
	hasPassword,
	isTwoFactorEnabled,
	userRole,
	fromDashboard,
	email,
	backLink,
}: SettingsClientProps) {
	const { setCurrency } = useChartContext();
	const router = useRouter();
	const [activeTab, setActiveTab] = useState("dashboard");

	const [settings, setSettings] = useState({
		showBulbTip: initialShowBulbTip,
		showMarketTicker: initialShowMarketTicker,
	});

	const resolvedBackLink =
		backLink ??
		(fromDashboard ? { href: "/", label: "Przegląd inwestycji" } : null);

	const [preferences, setPreferences] = useState({
		currency: initialCurrency || "PLN",
		language: initialLanguage || "PL",
	});
	const [isPending, startTransition] = useTransition();

	const toggleSetting = (key: keyof typeof settings) => {
		const newValue = !settings[key];
		const cookieName =
			key === "showBulbTip" ? "hide_bulbtip" : "hide_market_ticker";

		if (newValue) {
			Cookies.remove(cookieName, { path: "/" });
		} else {
			Cookies.set(cookieName, "true", COOKIE_OPTIONS);
		}

		setSettings((prev) => ({ ...prev, [key]: newValue }));
		router.refresh();
	};

	const isAdmin = userRole === "ADMIN";
	const tabs = [
		{ id: "dashboard", label: "Pulpit i wygląd" },
		{ id: "preferences", label: "Preferencje" },
		{ id: "account", label: "Konto użytkownika" },
		{ id: "security", label: "Bezpieczeństwo" },
		...(isAdmin ? [{ id: "bonds-admin", label: "Parametry obligacji" }] : []),
	];

	const handlePreferenceChange = (
		key: keyof typeof preferences,
		value: string,
	) => {
		if (preferences[key] === value || isPending) return;

		const previousValue = preferences[key];
		setPreferences((prev) => ({ ...prev, [key]: value }));

		if (key === "currency") {
			setCurrency(value);
		}

		startTransition(async () => {
			try {
				const result = await updateUserPreferences(userId, {
					[key === "currency" ? "mainCurrency" : "appLanguage"]: value,
				});

				if (result.success) {
					toast.success("Zapisano nowe preferencje.");
					router.refresh();
				} else {
					// Roll back optimistic state and ChartProvider if saving failed
					setPreferences((prev) => ({ ...prev, [key]: previousValue }));
					if (key === "currency") setCurrency(previousValue);
					toast.error(result.error || "Wystąpił błąd podczas zapisu.");
				}
			} catch {
				setPreferences((prev) => ({ ...prev, [key]: previousValue }));
				if (key === "currency") setCurrency(previousValue);
				toast.error("Błąd połączenia podczas zapisu preferencji.");
			}
		});
	};

	const selectedCurrency = CURRENCY_OPTIONS.find(
		(item) => item.value === preferences.currency,
	);
	const selectedLanguage = LANGUAGE_OPTIONS.find(
		(item) => item.value === preferences.language,
	);

	const tabHints: Record<string, string> = {
		dashboard: "Widoczność modułów i radaru",
		preferences: "Auto-zapis zmian w bazie",
		account: "Hasło, eksport RODO i konto",
		security: "Ochrona 2FA i aktywne sesje",
		"bonds-admin": "Parametry globalne MF i GUS",
	};

	return (
		<div className="max-w-7xl mx-auto w-full space-y-6 animate-in fade-in duration-500 pb-24">
			<UtilityHeaderLayout
				breadcrumbs={
					resolvedBackLink ? (
						<nav className="flex items-center gap-1.5 text-[10px] sm:text-xs md:text-sm text-slate-400 italic">
							<Link
								href={resolvedBackLink.href}
								className="inline-flex items-center transition-opacity text-theme-primary hover:opacity-80 cursor-pointer font-medium mr-1"
							>
								<ChevronLeft className="h-4 w-4" />
								<span>{resolvedBackLink.label}</span>
							</Link>
							<span className="text-slate-500">/</span>
							<span className="text-slate-200 font-medium">Ustawienia</span>
						</nav>
					) : undefined
				}
				title="Ustawienia aplikacji"
				description="Zarządzaj profilem, zabezpieczeniami i preferencjami systemowymi."
				tabs={
					<div className="flex items-center gap-2 sm:gap-3 w-max">
						<span className="flex items-center gap-1.5 text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-widest shrink-0 px-0.5">
							<Settings2 className="w-3.5 h-3.5 text-theme-primary" /> Sekcja:
						</span>
						<div className="flex items-center gap-1.5 sm:gap-2">
							{tabs.map((t) => (
								<FilterBadge
									key={t.id}
									id={t.id}
									label={t.label}
									isSelected={activeTab === t.id}
									onToggle={(id) => {
										if (tabs.some((tab) => tab.id === id)) {
											setActiveTab(id);
										}
									}}
									className={cn(
										"py-1.5 px-3 text-[9px] sm:text-[10px] font-bold tracking-widest rounded-lg transition-all shrink-0 border whitespace-nowrap",
										activeTab === t.id
											? t.id === "bonds-admin"
												? "bg-amber-500 text-white border-transparent shadow-sm"
												: "bg-theme-primary text-white border-transparent shadow-sm"
											: "bg-transparent text-slate-300 border-white/20 hover:bg-white/10",
									)}
								/>
							))}
						</div>
					</div>
				}
				tabHint={
					<span className="text-slate-400">{tabHints[activeTab] || ""}</span>
				}
				footerLead={
					<div className="space-y-1 min-w-0">
						<span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-slate-400">
							Konto użytkownika
						</span>
						<p className="text-lg sm:text-2xl font-black tracking-tight text-white truncate max-w-[300px] sm:max-w-md leading-tight">
							{email || "Brak przypisanego adresu"}
						</p>
					</div>
				}
				summaryTiles={
					<>
						<UtilityHeaderTile
							label="Uprawnienia"
							icon={<ShieldCheck className="w-3 h-3 text-slate-400 shrink-0" />}
							value={
								<>
									<span className="text-xs sm:text-sm font-black uppercase tracking-tight">
										{userRole}
									</span>
									{isAdmin && (
										<span
											className="flex h-2 w-2 rounded-full bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)] shrink-0"
											title="Pełen dostęp"
										/>
									)}
								</>
							}
						/>
						<UtilityHeaderTile
							label="Regionalne"
							icon={<Globe className="w-3 h-3 text-slate-400 shrink-0" />}
							value={
								<span className="text-xs sm:text-sm font-black uppercase tabular-nums">
									{preferences.currency} · {preferences.language}
								</span>
							}
						/>
						<UtilityHeaderTile
							label="Ochrona 2FA"
							icon={<Lock className="w-3 h-3 text-slate-400 shrink-0" />}
							value={
								<span
									className={cn(
										"text-xs sm:text-sm font-black uppercase tracking-tight",
										isTwoFactorEnabled ? "text-emerald-400" : "text-amber-400",
									)}
								>
									{isTwoFactorEnabled ? "Aktywne" : "Wyłączone"}
								</span>
							}
						/>
					</>
				}
			/>

			<div className="w-full pt-1">
				{activeTab === "dashboard" && (
					<div className="animate-in slide-in-from-right-4 duration-300 fade-in">
						<SectionLayout
							title="Pulpit i wygląd"
							titleIcon={LayoutDashboard}
							subtitle="Personalizacja aplikacji"
							description="Zarządzaj układem strony głównej, włączaj moduły pomocnicze oraz wybierz, które aktywa i indeksy chcesz śledzić na swoim Radarze Rynkowym."
						>
							<div className="space-y-6">
								<SettingsSubSection title="Moduły pulpitu">
									<ToggleRow
										title="Pasek Rynkowy (Market Ticker)"
										desc="Pływający pasek z notowaniami na samej górze aplikacji."
										isActive={settings.showMarketTicker}
										onClick={() => toggleSetting("showMarketTicker")}
									/>
									<ToggleRow
										title="Lekcja Inwestora (BulbTip)"
										desc="Codzienne wskazówki i definicje finansowe na pulpicie."
										isActive={settings.showBulbTip}
										onClick={() => toggleSetting("showBulbTip")}
									/>
								</SettingsSubSection>

								<ObservedMarketsManager
									assets={assets}
									maxLimit={maxLimit}
									userIndices={userIndices}
								/>
							</div>
						</SectionLayout>
					</div>
				)}

				{activeTab === "preferences" && (
					<div className="animate-in slide-in-from-right-4 duration-300 fade-in">
						<SectionLayout
							title="Preferencje"
							titleIcon={Globe}
							subtitle="Ustawienia regionalne"
							description="Dostosuj podstawowe formatowanie walut oraz domyślny język interfejsu aplikacji."
						>
							<div className="space-y-3">
								{/* Currency preference */}
								<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-t-bg-panel border border-t-border-subtle hover:border-theme-primary/40 transition-colors group">
									<div className="space-y-1 min-w-0">
										<p className="text-sm font-bold text-t-text-primary group-hover:text-theme-primary transition-colors">
											Główna waluta
										</p>
										<p className="text-xs font-medium text-t-text-tertiary">
											Wszystkie aktywa i wykresy będą przeliczane na tę walutę.
										</p>
									</div>
									<DropdownMenu>
										<DropdownMenuTrigger asChild>
											<button
												type="button"
												disabled={isPending}
												className="px-4 h-11 rounded-xl bg-black/5 dark:bg-white/5 border border-t-border-subtle text-sm font-bold text-t-text-primary flex items-center justify-between gap-2 w-full sm:w-52 outline-none hover:bg-black/10 dark:hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-theme-primary/50 transition-colors disabled:opacity-60 disabled:cursor-wait cursor-pointer shrink-0"
											>
												<span className="truncate">
													{selectedCurrency?.shortLabel ?? preferences.currency}
												</span>
												{isPending ? (
													<Loader2 className="w-4 h-4 animate-spin opacity-60 shrink-0" />
												) : (
													<ChevronDown className="w-4 h-4 opacity-50 shrink-0" />
												)}
											</button>
										</DropdownMenuTrigger>
										<DropdownMenuContent
											align="end"
											className="w-56 bg-t-bg-panel border border-t-border text-t-text-primary shadow-xl"
										>
											{CURRENCY_OPTIONS.map((option) => {
												const isSelected =
													preferences.currency === option.value;
												return (
													<DropdownMenuItem
														key={option.value}
														className={cn(
															"cursor-pointer font-medium flex items-center justify-between hover:bg-t-hover focus:bg-t-hover",
															isSelected && "bg-t-hover text-theme-primary",
														)}
														onClick={() =>
															handlePreferenceChange("currency", option.value)
														}
													>
														<span>{option.label}</span>
														{isSelected && <Check className="w-4 h-4" />}
													</DropdownMenuItem>
												);
											})}
										</DropdownMenuContent>
									</DropdownMenu>
								</div>

								{/* Language preference */}
								<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-t-bg-panel border border-t-border-subtle hover:border-theme-primary/40 transition-colors group">
									<div className="space-y-1 min-w-0">
										<p className="text-sm font-bold text-t-text-primary group-hover:text-theme-primary transition-colors">
											Język aplikacji
										</p>
										<p className="text-xs font-medium text-t-text-tertiary">
											Wybierz domyślny język interfejsu aplikacji.
										</p>
									</div>
									<DropdownMenu>
										<DropdownMenuTrigger asChild>
											<button
												type="button"
												disabled={isPending}
												className="px-4 h-11 rounded-xl bg-black/5 dark:bg-white/5 border border-t-border-subtle text-sm font-bold text-t-text-primary flex items-center justify-between gap-2 w-full sm:w-52 outline-none hover:bg-black/10 dark:hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-theme-primary/50 transition-colors disabled:opacity-60 disabled:cursor-wait cursor-pointer shrink-0"
											>
												<span className="truncate">
													{selectedLanguage?.label ?? preferences.language}
												</span>
												{isPending ? (
													<Loader2 className="w-4 h-4 animate-spin opacity-60 shrink-0" />
												) : (
													<ChevronDown className="w-4 h-4 opacity-50 shrink-0" />
												)}
											</button>
										</DropdownMenuTrigger>
										<DropdownMenuContent
											align="end"
											className="w-56 bg-t-bg-panel border border-t-border text-t-text-primary shadow-xl"
										>
											{LANGUAGE_OPTIONS.map((option) => {
												const isSelected =
													preferences.language === option.value;
												return (
													<DropdownMenuItem
														key={option.value}
														className={cn(
															"cursor-pointer font-medium flex items-center justify-between hover:bg-t-hover focus:bg-t-hover",
															isSelected && "bg-t-hover text-theme-primary",
														)}
														onClick={() =>
															handlePreferenceChange("language", option.value)
														}
													>
														<span>{option.label}</span>
														{isSelected && <Check className="w-4 h-4" />}
													</DropdownMenuItem>
												);
											})}
										</DropdownMenuContent>
									</DropdownMenu>
								</div>
							</div>
						</SectionLayout>
					</div>
				)}

				{activeTab === "account" && (
					<div className="animate-in slide-in-from-right-4 duration-300 fade-in">
						<SectionLayout
							title="Konto użytkownika"
							titleIcon={User}
							subtitle="Zarządzanie profilem"
							description="Edytuj dane logowania, pobierz kompletną historię inwestycji w otwartym formacie lub bezpowrotnie usuń konto."
						>
							<div className="space-y-8">
								<SettingsSubSection
									title="Dane autoryzacyjne"
									desc="Zarządzaj sposobem logowania do aplikacji."
								>
									<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-t-bg-panel border border-t-border-subtle">
										<div className="flex items-center gap-3.5 min-w-0">
											<div className="w-10 h-10 rounded-xl bg-theme-primary/10 border border-theme-border text-theme-primary flex items-center justify-center shrink-0">
												<KeyRound className="w-5 h-5" />
											</div>
											<div className="min-w-0">
												<p className="text-sm font-bold text-t-text-primary">
													Autoryzacja
												</p>
												<p className="text-xs text-t-text-tertiary mt-0.5">
													Zalogowano bezpiecznym kanałem
												</p>
											</div>
										</div>
										<ChangePasswordModal hasPassword={hasPassword} />
									</div>
								</SettingsSubSection>

								<SettingsSubSection
									title="Kopia zapasowa"
									desc="Pobierz swoje dane zgodnie z dyrektywą RODO."
								>
									<div className="p-4 rounded-2xl bg-t-bg-panel border border-t-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-4">
										<div className="min-w-0">
											<p className="text-sm font-bold text-t-text-primary">
												Eksportuj portfele
											</p>
											<p className="text-xs text-t-text-tertiary mt-0.5">
												Pobierz pełną kopię swoich danych w formacie JSON.
											</p>
										</div>
										<ExportDataButton />
									</div>
								</SettingsSubSection>

								<SettingsSubSection
									title={
										<span className="flex items-center gap-2 text-rose-500">
											<AlertTriangle className="w-4 h-4 shrink-0" />
											Strefa niebezpieczna
										</span>
									}
									desc="Działania wykonane w tej sekcji są natychmiastowe i nieodwracalne."
								>
									<div className="p-4 sm:p-5 border border-rose-500/30 bg-rose-500/5 rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
										<div className="space-y-1 min-w-0">
											<p className="text-sm font-bold text-rose-600 dark:text-rose-400">
												Trwałe usunięcie konta
											</p>
											<p className="text-xs font-medium text-t-text-tertiary leading-relaxed">
												Skasuje Twoje konto, portfele, historię transakcji oraz
												wszystkie powiązane aktywa.
											</p>
										</div>
										<DeleteAccountTool
											hasPassword={hasPassword}
											isTwoFactorEnabled={isTwoFactorEnabled}
										/>
									</div>
								</SettingsSubSection>
							</div>
						</SectionLayout>
					</div>
				)}

				{activeTab === "security" && (
					<div className="animate-in slide-in-from-right-4 duration-300 fade-in">
						<SectionLayout
							title="Bezpieczeństwo"
							titleIcon={Lock}
							subtitle="Ochrona dostępu"
							description="Zarządzaj uwierzytelnianiem dwuetapowym (2FA) oraz monitoruj aktywne sesje logowania."
						>
							<div className="space-y-6">
								<TwoFactorManager initialEnabled={isTwoFactorEnabled} />
								<ActiveSessions />
							</div>
						</SectionLayout>
					</div>
				)}

				{activeTab === "bonds-admin" && isAdmin && (
					<div className="animate-in slide-in-from-right-4 duration-300 fade-in">
						<SectionLayout
							title="Parametry obligacji"
							titleIcon={Landmark}
							subtitle="Baza MF i GUS"
							description="Panel administracyjny do zarządzania globalnymi parametrami silnika obligacji skarbowych (odczyty inflacji oraz konfiguracje serii)."
						>
							<BondsAdminPanel />
						</SectionLayout>
					</div>
				)}
			</div>
		</div>
	);
}

interface SettingsSubSectionProps {
	title: ReactNode;
	desc?: string;
	children: ReactNode;
}

function SettingsSubSection({
	title,
	desc,
	children,
}: SettingsSubSectionProps) {
	return (
		<section className="space-y-3">
			<div className="border-b border-t-border-subtle pb-2">
				<h3 className="text-sm font-black tracking-tight text-t-text-primary">
					{title}
				</h3>
				{desc && (
					<p className="text-xs font-medium text-t-text-tertiary mt-1">
						{desc}
					</p>
				)}
			</div>
			<div className="space-y-3">{children}</div>
		</section>
	);
}

interface ToggleRowProps {
	title: string;
	desc: string;
	isActive: boolean;
	onClick: () => void;
}

function ToggleRow({ title, desc, isActive, onClick }: ToggleRowProps) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={isActive}
			onClick={onClick}
			className="w-full text-left flex items-center justify-between gap-4 p-4 rounded-2xl bg-t-bg-panel border border-t-border-subtle cursor-pointer hover:border-theme-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-primary/50 transition-colors group"
		>
			<span className="block space-y-1 min-w-0">
				<span className="block text-sm font-bold text-t-text-primary group-hover:text-theme-primary transition-colors">
					{title}
				</span>
				<span className="block text-xs font-medium text-t-text-tertiary leading-relaxed">
					{desc}
				</span>
			</span>

			<span className="flex items-center gap-3 shrink-0">
				<span
					className={cn(
						"hidden sm:inline-block text-[10px] font-bold uppercase tracking-widest",
						isActive ? "text-theme-primary" : "text-t-text-tertiary",
					)}
				>
					{isActive ? "Włączony" : "Wyłączony"}
				</span>
				<span
					className={cn(
						"relative block w-11 h-6 rounded-full p-0.5 transition-colors duration-200 shrink-0",
						isActive ? "bg-theme-primary" : "bg-black/15 dark:bg-white/15",
					)}
				>
					<span
						className={cn(
							"block w-5 h-5 rounded-full bg-white shadow-sm transition-transform duration-200",
							isActive ? "translate-x-5" : "translate-x-0",
						)}
					/>
				</span>
			</span>
		</button>
	);
}
