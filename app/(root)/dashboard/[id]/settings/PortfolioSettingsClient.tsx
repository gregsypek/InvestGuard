"use client";

import {
	AlertTriangle,
	ArrowUpRight,
	ChevronLeft,
	Coins,
	FileText,
	Layers,
	LayoutGrid,
	LibrarySquareIcon,
	Mail,
	ShieldCheck,
	UploadCloud,
	Wrench,
} from "lucide-react";
import {
	UtilityHeaderLayout,
	UtilityHeaderTile,
} from "@/components/shared/UtilityHeaderLayout";
import { type ComponentProps, useState } from "react";

import AddAssetForm from "@/components/ui/assets/AddAssetForm";
import { BondImporter } from "@/components/ui/BondImporter";
import { BulkMigrationTool } from "@/components/alpha/MigrationTool";
import { HardEraseTool } from "@/components/shared/HardEraseTool";
import Link from "next/link";
import { QuickDepositForm } from "@/components/ui/QuickDepositForm";
import { RevertLastTrancheTool } from "@/components/shared/RevertLastTrancheTool";
import { SectionLayout } from "@/components/shared/SectionLayout";
import { XtbImporter } from "@/components/ui/XtbImporter";
import { cn } from "@/lib/utils";

export type PortfolioSettingsTab = "add" | "import" | "admin" | "danger";

// Intersect asset shapes across child tools so one strict prop satisfies all three without `any`
type PortfolioSettingsAsset = ComponentProps<
	typeof HardEraseTool
>["assets"][number] &
	ComponentProps<typeof RevertLastTrancheTool>["assets"][number] &
	NonNullable<ComponentProps<typeof AddAssetForm>["existingAssets"]>[number];

interface PortfolioSettingsClientProps {
	portfolioId: string;
	portfolioName: string;
	allCategories: ComponentProps<typeof BulkMigrationTool>["categories"];
	portfolioAssets: PortfolioSettingsAsset[];
	assetsForMigration: ComponentProps<typeof BulkMigrationTool>["assets"];
	userRole?: ComponentProps<typeof AddAssetForm>["userRole"];
	email?: string | null;
	fromDashboard?: boolean;
	initialTab?: PortfolioSettingsTab;
}

const TABS: Array<{
	id: PortfolioSettingsTab;
	label: string;
	hint: string;
	icon: typeof Wrench;
	isDanger?: boolean;
}> = [
	{
		id: "add",
		label: "Dodawanie aktywów",
		hint: "Formularz ręczny i szybka wpłata gotówki",
		icon: LibrarySquareIcon,
	},
	{
		id: "import",
		label: "Import danych",
		hint: "Plik CSV z XTB oraz zestawienie obligacji PKO BP",
		icon: UploadCloud,
	},
	{
		id: "admin",
		label: "Administracja",
		hint: "Masowa zmiana kategorii i aktualizacja historii",
		icon: Wrench,
	},
	{
		id: "danger",
		label: "Strefa zagrożenia",
		hint: "Operacje nieodwracalne — przeliczają historię portfela",
		icon: AlertTriangle,
		isDanger: true,
	},
];

export default function PortfolioSettingsClient({
	portfolioId,
	portfolioName,
	allCategories,
	portfolioAssets,
	assetsForMigration,
	userRole = "REGULAR",
	email,
	fromDashboard,
	initialTab = "add",
}: PortfolioSettingsClientProps) {
	const [activeTab, setActiveTab] = useState<PortfolioSettingsTab>(initialTab);
	const activeTabMeta = TABS.find((t) => t.id === activeTab) ?? TABS[0];
	// Count tools available for this portfolio (adjust conditions to match PortfolioSettingsClient)
	const availableToolsCount = [
		true, // XTB importer
		allCategories.includes("BONDS"), // Bond importer
		allCategories.length > 0, // Manual add asset / bond form
		portfolioAssets.length > 0, // Category migration
		portfolioAssets.length > 0, // Cleanup / revert tools
	].filter(Boolean).length;

	const toolsLabel =
		availableToolsCount === 1
			? "narzędzie"
			: availableToolsCount >= 2 && availableToolsCount <= 4
				? "narzędzia"
				: "narzędzi";
	return (
		<div className="max-w-7xl mx-auto w-full space-y-6 animate-in fade-in duration-500 pb-24">
			<UtilityHeaderLayout
				breadcrumbs={
					<nav
						aria-label="Ścieżka nawigacji"
						className="flex flex-wrap items-center gap-1.5 text-[10px] sm:text-xs md:text-sm text-slate-400 italic"
					>
						{fromDashboard ? (
							<Link
								href={`/dashboard/${portfolioId}`}
								className="inline-flex items-center transition-opacity text-theme-primary hover:opacity-80 cursor-pointer font-medium mr-0.5"
							>
								<ChevronLeft className="h-4 w-4" />
								<span>Aktywny Portfel</span>
							</Link>
						) : (
							<span>Narzędzia</span>
						)}
						<span className="text-slate-500">/</span>
						<Link
							href={`/dashboard/${portfolioId}`}
							className="text-theme-primary hover:opacity-80 font-medium transition-opacity truncate max-w-[220px] sm:max-w-sm"
						>
							{portfolioName}
						</Link>
						{fromDashboard && (
							<>
								<span className="text-slate-500">/</span>
								<span className="text-slate-200 font-medium">Narzędzia</span>
							</>
						)}
					</nav>
				}
				title="Narzędzia Portfela"
				description="Dodawaj aktywa, importuj raporty z brokerów i wykonuj bezpieczne korekty historii."
				actions={
					!fromDashboard && (
						<Link
							href={`/dashboard/${portfolioId}`}
							className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] hover:border-theme-border text-[10px] font-bold uppercase tracking-widest text-slate-200 transition-colors"
						>
							<span>Otwórz portfel</span>
							<ArrowUpRight className="w-3.5 h-3.5 text-theme-primary" />
						</Link>
					)
				}
				summaryTiles={
					<>
						<UtilityHeaderTile
							label="Pozycje"
							icon={<Layers className="w-3 h-3 text-theme-primary shrink-0" />}
							value={
								<span className="text-lg sm:text-xl font-black tracking-tight tabular-nums leading-none">
									{portfolioAssets.length}
								</span>
							}
						/>
						<UtilityHeaderTile
							label="Kategorie"
							icon={
								<LayoutGrid className="w-3 h-3 text-theme-primary shrink-0" />
							}
							value={
								<span className="text-lg sm:text-xl font-black tracking-tight tabular-nums leading-none">
									{allCategories.length}
								</span>
							}
						/>
						<UtilityHeaderTile
							label="Dostęp"
							icon={
								<ShieldCheck className="w-3 h-3 text-theme-primary shrink-0" />
							}
							className="col-span-2 sm:col-span-1"
							value={
								<>
									<span className="text-sm sm:text-base font-black tracking-tight uppercase leading-none">
										{userRole}
									</span>
									{userRole === "ADMIN" && (
										<span
											className="flex h-2 w-2 rounded-full bg-rose-500 shadow-[0_0_8px_rgba(243,24,96,0.8)] shrink-0"
											title="Pełen dostęp"
										/>
									)}
								</>
							}
						/>
					</>
				}
				submeta={
					email && (
						<span className="inline-flex items-center gap-1.5">
							<Mail className="w-3 h-3 text-slate-500 shrink-0" />
							<span className="truncate">{email}</span>
						</span>
					)
				}
				tabs={
					<div
						role="tablist"
						aria-label="Moduły narzędzi portfela"
						className="flex items-center gap-1.5 sm:gap-2 w-max sm:w-auto sm:flex-wrap"
					>
						{TABS.map((tab) => {
							const Icon = tab.icon;
							const isActive = activeTab === tab.id;
							return (
								<button
									key={tab.id}
									id={`settings-tab-${tab.id}`}
									type="button"
									role="tab"
									aria-selected={isActive}
									aria-controls={`settings-panel-${tab.id}`}
									onClick={() => setActiveTab(tab.id)}
									className={cn(
										"inline-flex items-center gap-1.5 py-1.5 px-3 text-[10px] sm:text-[11px] font-bold tracking-wide rounded-lg transition-all shrink-0 border cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-primary/60",
										isActive
											? tab.isDanger
												? "bg-rose-500 text-white border-transparent shadow-sm"
												: "bg-theme-primary text-white border-transparent shadow-sm"
											: tab.isDanger
												? "bg-rose-500/10 text-rose-300 border-rose-500/25 hover:bg-rose-500/20 hover:text-rose-200"
												: "bg-white/[0.03] text-slate-300 border-white/10 hover:bg-white/10 hover:text-white",
									)}
								>
									<Icon className="w-3.5 h-3.5 shrink-0" />
									<span>{tab.label}</span>
								</button>
							);
						})}
					</div>
				}
				tabHint={
					<span
						className={
							activeTabMeta.isDanger ? "text-rose-300/90" : "text-slate-400"
						}
					>
						{activeTabMeta.hint}
					</span>
				}
				// footerLead={
				// 	<div className="space-y-1">
				// 		<span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-slate-400">
				// 			Aktywny portfel
				// 		</span>
				// 		<div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
				// 			<span className="text-2xl sm:text-3xl font-black tracking-tight text-white">
				// 				{portfolioName}
				// 			</span>
				// 			<span className="text-xs sm:text-sm font-bold text-slate-400 tabular-nums">
				// 				{portfolioAssets.length} pozycji
				// 			</span>
				// 		</div>
				// 	</div>
				// }
				footerLead={
					<div className="space-y-1.5">
						<span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-slate-400">
							Centrum operacji · {portfolioName}
						</span>
						<div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
							<span className="text-2xl sm:text-3xl font-black tracking-tight text-white tabular-nums">
								{availableToolsCount}
							</span>
							<span className="text-xs sm:text-sm font-bold text-slate-300">
								dostępnych {toolsLabel}
							</span>
						</div>
						<p className="text-[10px] sm:text-[11px] font-medium text-slate-400 tabular-nums">
							{portfolioAssets.length} pozycji · {allCategories.length}{" "}
							kategorii w portfelu
						</p>
					</div>
				}
			/>

			{/* Tab panels */}
			<div className="w-full pt-1">
				{/* 1. Manual asset addition (needs outer panel) and quick cash deposit (already renders its own panel) */}
				{activeTab === "add" && (
					<div
						id="settings-panel-add"
						role="tabpanel"
						aria-labelledby="settings-tab-add"
						className="grid grid-cols-1 gap-8 items-start animate-in slide-in-from-right-4 duration-300 fade-in"
					>
						<SectionLayout
							title="Ręczne dodawanie aktywów"
							titleIcon={LibrarySquareIcon}
							subtitle="Wybierz odpowiednią zakładkę"
							description="Dodaj środki krok po kroku, wybierając formularz dla akcji, krypto, gotówki lub obligacji."
						>
							<div className="w-full bg-t-bg-panel border border-t-border rounded-2xl p-4 sm:p-6 shadow-sm">
								<AddAssetForm
									portfolioId={portfolioId}
									allowedCategories={allCategories}
									existingAssets={portfolioAssets}
									userRole={userRole}
								/>
							</div>
						</SectionLayout>

						<SectionLayout
							title="Szybkie Zasilenie Gotówki"
							titleIcon={Coins}
							subtitle="Zastrzyk kapitału"
							description="Najszybszy sposób na aktualizację stanu konta i uwzględnienie nowego kapitału w analizach."
						>
							<QuickDepositForm portfolioId={portfolioId} />
						</SectionLayout>
					</div>
				)}

				{/* 2. Data import */}
				{activeTab === "import" && (
					<div
						id="settings-panel-import"
						role="tabpanel"
						aria-labelledby="settings-tab-import"
						className="grid grid-cols-1 gap-8 items-start animate-in slide-in-from-right-4 duration-300 fade-in"
					>
						<SectionLayout
							title="Import raportu (XTB)"
							titleIcon={UploadCloud}
							subtitle="Automatyczne księgowanie transakcji"
							description="Wygeneruj raport CSV z XTB i zaimportuj go tutaj. System automatycznie rozpozna aktywa i dywidendy."
						>
							<div className="w-full bg-t-bg-panel border border-t-border rounded-2xl p-4 sm:p-6 shadow-sm">
								<XtbImporter portfolioId={portfolioId} />
							</div>
						</SectionLayout>

						<SectionLayout
							title="Import obligacji (PKO BP)"
							titleIcon={FileText}
							subtitle="Automatyczne dodawanie bezpiecznych aktywów"
							description="Pobierz zestawienie swoich obligacji z konta PKO BP i wgraj plik do automatycznej rejestracji serii."
						>
							<div className="w-full bg-t-bg-panel border border-t-border rounded-2xl p-4 sm:p-6 shadow-sm">
								<BondImporter portfolioId={portfolioId} />
							</div>
						</SectionLayout>
					</div>
				)}

				{/* 3. Administration */}
				{activeTab === "admin" && (
					<div
						id="settings-panel-admin"
						role="tabpanel"
						aria-labelledby="settings-tab-admin"
						className="animate-in slide-in-from-right-4 duration-300 fade-in"
					>
						<SectionLayout
							title="Narzędzia Administracyjne"
							titleIcon={Wrench}
							subtitle="Konwersja danych"
							description="Narzędzie pozwala na masową korektę błędnie przypisanych kategorii, aktualizując całą historię transakcji."
						>
							<div className="w-full bg-t-bg-panel border border-t-border rounded-2xl p-4 sm:p-6 shadow-sm">
								<BulkMigrationTool
									assets={assetsForMigration}
									categories={allCategories}
									portfolioId={portfolioId}
								/>
							</div>
						</SectionLayout>
					</div>
				)}

				{/* 4. Danger zone */}
				{activeTab === "danger" && (
					<div
						id="settings-panel-danger"
						role="tabpanel"
						aria-labelledby="settings-tab-danger"
						className="grid grid-cols-1 gap-8 items-start animate-in slide-in-from-right-4 duration-300 fade-in"
					>
						<div className="flex items-start gap-3 rounded-xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-xs sm:text-sm text-rose-700 dark:text-rose-200">
							<AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
							<p className="leading-relaxed">
								Narzędzia poniżej trwale usuwają dane z bazy i wymuszają ponowne
								przeliczenie historycznych snapshotów portfela. Do rejestrowania
								zwykłej sprzedaży użyj przycisku sprzedaży na karcie aktywa.
							</p>
						</div>

						<SectionLayout
							title="Wymazanie aktywa"
							titleIcon={AlertTriangle}
							subtitle="Całkowite usunięcie z bazy"
							description="Bezpowrotnie usunie aktywo wraz z całą jego historią. Wykresy zostaną przeliczone na nowo."
						>
							<div className="w-full bg-red-500/5 border border-red-500/20 rounded-2xl p-4 sm:p-6 shadow-sm space-y-6">
								<HardEraseTool assets={portfolioAssets} />
							</div>
						</SectionLayout>

						<SectionLayout
							title="Cofnięcie transzy"
							titleIcon={AlertTriangle}
							subtitle="Usunięcie pojedynczej operacji"
							description="Bezpowrotnie usunie wybraną transzę z historii aktywa. Operacja nie wpływa na inne transakcje."
						>
							<div className="w-full bg-red-500/5 border border-red-500/20 rounded-2xl p-4 sm:p-6 shadow-sm space-y-6">
								<RevertLastTrancheTool assets={portfolioAssets} />
							</div>
						</SectionLayout>
					</div>
				)}
			</div>
		</div>
	);
}
