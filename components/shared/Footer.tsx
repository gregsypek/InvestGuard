import { APP_NAME } from "@/lib/constants";
import { Globe } from "lucide-react";
import Link from "next/link";
import ModeToggle from "./header/ModeToggle";
import { NewsletterForm } from "./NewsletterForm";

interface FooterLinkItem {
	label: string;
	href?: string;
	comingSoon?: boolean;
}

const PLATFORM_LINKS: FooterLinkItem[] = [
	{ label: "Przegląd inwestycji", href: "/" },
	{ label: "Twoje portfele", href: "/portfolios" },
	{ label: "Planowanie", href: "/planner" },
	{ label: "Wersja demo", href: "/demo" },
];

const RESOURCE_LINKS: FooterLinkItem[] = [
	{ label: "Ustawienia systemu", href: "/settings" },
	// Replace `comingSoon: true` with `href` once dedicated pages are ready
	{ label: "Polityka prywatności", comingSoon: true },
	{ label: "Regulamin", comingSoon: true },
	{ label: "Kontakt i wsparcie", comingSoon: true },
];

// Wspólna geometria sygnetu G w tle (grubość 5.4, przerwa 4.6)
const LOGO_PATHS = {
	left: "M 4.95 39.25 A 28.00 28.00 0 0 1 28.59 4.21 L 29.25 9.57 A 22.60 22.60 0 0 0 10.17 37.85 Z",
	bottom:
		"M 43.83 57.38 A 28.00 28.00 0 0 1 18.85 56.72 L 21.39 51.95 A 22.60 22.60 0 0 0 41.55 52.48 Z",
	muted:
		"M 13.63 53.13 A 28.00 28.00 0 0 1 7.28 45.15 L 12.05 42.61 A 22.60 22.60 0 0 0 17.17 49.06 Z",
	inner:
		"M 49.17 37.40 A 18.00 18.00 0 1 1 44.73 19.27 L 40.91 23.09 A 12.60 12.60 0 1 0 43.38 37.40 Z",
	topAccent:
		"M 34.93 4.15 A 28.00 28.00 0 0 1 48.85 9.64 L 45.60 13.95 A 22.60 22.60 0 0 0 34.36 9.52 Z",
	crossbar:
		"M 31.00 32.00 L 60.00 32.00 A 28.00 28.00 0 0 1 49.24 54.06 L 45.91 49.81 A 22.60 22.60 0 0 0 53.95 37.40 L 31.00 37.40 Z",
} as const;

const LOGO_DOT = { cx: 54.37, cy: 20.85, r: 4.6 } as const;

const footerLinkClasses =
	"w-fit py-0.5 text-xs text-slate-300/85 hover:text-white rounded-sm transition-colors outline-none focus-visible:ring-1 focus-visible:ring-theme-primary focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950";

function FooterNavColumn({
	id,
	title,
	links,
}: {
	id: string;
	title: string;
	links: FooterLinkItem[];
}) {
	return (
		<nav
			aria-labelledby={id}
			className="flex flex-col space-y-1.5 sm:space-y-2"
		>
			<h2
				id={id}
				className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1"
			>
				{title}
			</h2>
			{links.map((item) =>
				item.href && !item.comingSoon ? (
					<Link key={item.label} href={item.href} className={footerLinkClasses}>
						{item.label}
					</Link>
				) : (
					<span
						key={item.label}
						className="inline-flex items-center gap-2 w-fit py-0.5 text-xs text-slate-400/80 cursor-default select-none"
					>
						<span>{item.label}</span>
						<span className="text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-white/5 border border-white/10 text-slate-400">
							Wkrótce
						</span>
					</span>
				),
			)}
		</nav>
	);
}

function Footer() {
	const currentYear = new Date().getFullYear();
	const accentFill = { fill: "var(--theme-primary, #6366F1)" };

	return (
		<footer className="page-container relative overflow-hidden w-full rounded-t-2xl shadow-lg border-t border-theme-primary/25 dark:border-t-border-subtle dark:bg-footer-gradient bg-linear-to-r from-theme-primary-dark via-slate-900 to-slate-950 text-slate-200 pt-8 pb-6 sm:pt-10 sm:pb-6">
			{/* Dekoracyjny znak wodny — przycięty fragment podwójnego pierścienia z miękkim fade */}
			<div
				aria-hidden="true"
				className="pointer-events-none select-none absolute inset-y-0 right-0 w-32 sm:w-40 overflow-hidden"
				style={{
					maskImage: "linear-gradient(to left, black 12%, transparent 100%)",
					WebkitMaskImage:
						"linear-gradient(to left, black 12%, transparent 100%)",
				}}
			>
				<div className="absolute -right-36 sm:-right-44 lg:-right-56 top-1/2 -translate-y-1/2 w-[260px] h-[260px] sm:w-[320px] sm:h-[320px] lg:w-[380px] lg:h-[380px]">
					<svg
						viewBox="0 0 64 64"
						fill="none"
						xmlns="http://www.w3.org/2000/svg"
						className="w-full h-full"
					>
						<path d={LOGO_PATHS.left} fill="#e2e8f0" fillOpacity="0.065" />
						<path d={LOGO_PATHS.bottom} fill="#e2e8f0" fillOpacity="0.055" />
						<path d={LOGO_PATHS.muted} fill="#94a3b8" fillOpacity="0.1" />
						<path d={LOGO_PATHS.inner} fill="#e2e8f0" fillOpacity="0.075" />
						<path
							d={LOGO_PATHS.topAccent}
							style={accentFill}
							fillOpacity="0.16"
						/>
						<path
							d={LOGO_PATHS.crossbar}
							style={accentFill}
							fillOpacity="0.16"
						/>
						<circle
							cx={LOGO_DOT.cx}
							cy={LOGO_DOT.cy}
							r={LOGO_DOT.r}
							style={accentFill}
							fillOpacity="0.22"
						/>
					</svg>
				</div>
			</div>

			<div className="relative z-10">
				<div className="grid grid-cols-1 md:grid-cols-12 gap-8 mb-7 sm:mb-8">
					{/* Brand block & newsletter subscription */}
					<div className="md:col-span-6 lg:col-span-7 space-y-3">
						<Link
							href="/"
							className="inline-block w-fit rounded-sm text-xl font-semibold tracking-[-0.025em] leading-none text-white select-none outline-none focus-visible:ring-1 focus-visible:ring-theme-primary focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
						>
							{APP_NAME}
							<span style={{ color: "var(--theme-primary, #6366F1)" }}>.</span>
						</Link>

						<p className="text-slate-300/80 text-xs max-w-sm leading-relaxed">
							Otrzymuj powiadomienia o nowych funkcjach, zmianach w analizie
							portfela i kolejnych integracjach.
						</p>

						<NewsletterForm />
					</div>

					{/* Side-by-side navigation columns */}
					<div className="md:col-span-6 lg:col-span-5 grid grid-cols-2 gap-6 sm:gap-8">
						<FooterNavColumn
							id="footer-platform"
							title="Platforma"
							links={PLATFORM_LINKS}
						/>
						<FooterNavColumn
							id="footer-resources"
							title="Zasoby"
							links={RESOURCE_LINKS}
						/>
					</div>
				</div>

				{/* Bottom copyright, locale indicator & theme toggle */}
				<div className="pt-4 sm:pt-5 border-t border-white/10 flex flex-col sm:flex-row justify-between items-center gap-3 sm:gap-4">
					<p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 text-center sm:text-left">
						&copy; {currentYear} {APP_NAME}. Wszelkie prawa zastrzeżone.
					</p>

					<div className="flex items-center gap-3 [&_button]:text-slate-300 [&_button]:hover:text-white [&_button]:hover:bg-white/10">
						<span
							aria-label="Język: polski"
							className="flex items-center gap-1.5 text-slate-400 text-[10px] font-bold uppercase tracking-widest select-none"
						>
							<Globe className="w-3.5 h-3.5" aria-hidden="true" />
							<span>PL</span>
						</span>
						<div className="w-px h-4 bg-white/10" aria-hidden="true" />
						<ModeToggle />
					</div>
				</div>
			</div>
		</footer>
	);
}

export default Footer;
