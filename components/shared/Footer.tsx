import { APP_NAME } from "@/lib/constants";
import { Button } from "../ui/button";
import { Globe } from "lucide-react";
import { Input } from "../ui/input";
import Link from "next/link";
import ModeToggle from "./header/ModeToggle";
import { NewsletterForm } from "./NewsletterForm";

function Footer() {
	return (
		<footer className="page-container relative overflow-hidden w-full rounded-t-2xl shadow-lg border-t border-theme-primary/20 dark:border-t-border-subtle dark:bg-footer-gradient bg-linear-to-r from-theme-primary-dark via-slate-900 to-slate-950 text-slate-200 pt-7 pb-5 sm:pt-10 sm:pb-6">
			{/* Oversized inline SVG allocation ring balancing the right dark edge */}
			<div
				aria-hidden="true"
				className="pointer-events-none select-none absolute -right-44 sm:-right-48 top-1/2 -translate-y-1/2 w-[380px] h-[380px] sm:w-[460px] sm:h-[460px] text-t-text-tertiary opacity-[0.14]"
			>
				<svg
					viewBox="0 0 64 64"
					fill="none"
					xmlns="http://www.w3.org/2000/svg"
					className="w-full h-full"
				>
					<g transform="rotate(90 32 32)">
						<circle
							cx="32"
							cy="32"
							r="24"
							pathLength="100"
							stroke="currentColor"
							strokeWidth="4"
							strokeOpacity="1"
							strokeDasharray="46 54"
							strokeDashoffset="0"
						/>
						<circle
							cx="32"
							cy="32"
							r="24"
							pathLength="100"
							stroke="currentColor"
							strokeWidth="4"
							strokeOpacity="0.55"
							strokeDasharray="28 72"
							strokeDashoffset="-49"
						/>
						<circle
							cx="32"
							cy="32"
							r="24"
							pathLength="100"
							stroke="currentColor"
							strokeWidth="4"
							strokeOpacity="0.25"
							strokeDasharray="17 83"
							strokeDashoffset="-80"
						/>
					</g>
				</svg>
			</div>

			<div className="relative z-10">
				<div className="grid grid-cols-1 md:grid-cols-4 gap-6 md:gap-8 mb-6 md:mb-8">
					{/* Column 1-2: Brand Wordmark & Frosted Glass Newsletter */}
					<div className="md:col-span-2 space-y-2.5 sm:space-y-3">
						<Link href="/" className="inline-block">
							<span className="text-xl font-black tracking-tighter text-white drop-shadow-sm">
								{APP_NAME}
								<span className="text-theme-primary">.</span>
							</span>
						</Link>

						<p className="text-slate-300/80 text-xs max-w-sm leading-relaxed">
							Dołącz do inwestorów, którzy optymalizują swoje portfele na
							wyższym poziomie. Otrzymuj informacje o nowych funkcjach i
							integracjach.
						</p>

						{/* <div className="flex gap-2 max-w-sm pt-1">
							<Input
								type="email"
								placeholder="Twój adres email"
								className="h-9 rounded-xl bg-white/5 border-white/10 backdrop-blur-md focus-visible:ring-1 focus-visible:ring-theme-primary/50 text-xs text-slate-200 placeholder:text-slate-400"
							/>
							<Button
								type="button"
								variant="outline"
								className="h-9 px-4 rounded-xl border-white/15 bg-white/10 hover:bg-white/15 text-slate-200 hover:text-white font-bold uppercase tracking-widest text-[10px] transition-colors shrink-0 cursor-pointer"
							>
								Zapisz
							</Button>
						</div> */}
						<NewsletterForm />
					</div>

					{/* Columns 3-4: Side-by-side navigation on both mobile and desktop */}
					<div className="md:col-span-2 grid grid-cols-2 gap-6 sm:gap-8">
						{/* Platform Navigation */}
						<div className="flex flex-col space-y-1.5 sm:space-y-2">
							<h4 className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-0.5 sm:mb-1">
								Platforma
							</h4>
							<Link
								href="/"
								className="text-xs text-slate-300/80 hover:text-white transition-colors"
							>
								Przegląd Inwestycji
							</Link>
							<Link
								href="/portfolios"
								className="text-xs text-slate-300/80 hover:text-white transition-colors"
							>
								Twoje Portfele
							</Link>
							<Link
								href="/planner"
								className="text-xs text-slate-300/80 hover:text-white transition-colors"
							>
								Planowanie
							</Link>
							<Link
								href="/demo"
								className="text-xs text-slate-300/80 hover:text-white transition-colors"
							>
								Wersja Demo
							</Link>
						</div>

						{/* Legal & Support */}
						<div className="flex flex-col space-y-1.5 sm:space-y-2">
							<h4 className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-0.5 sm:mb-1">
								Zasoby
							</h4>
							<Link
								href="/settings"
								className="text-xs text-slate-300/80 hover:text-white transition-colors"
							>
								Ustawienia Systemu
							</Link>
							<Link
								href="#"
								className="text-xs text-slate-300/80 hover:text-white transition-colors"
							>
								Polityka Prywatności
							</Link>
							<Link
								href="#"
								className="text-xs text-slate-300/80 hover:text-white transition-colors"
							>
								Regulamin
							</Link>
							<Link
								href="#"
								className="text-xs text-slate-300/80 hover:text-white transition-colors"
							>
								Kontakt & Wsparcie
							</Link>
						</div>
					</div>
				</div>

				{/* Bottom Copyright, Locale & Theme Bar */}
				<div className="pt-4 sm:pt-5 border-t border-white/10 flex flex-col sm:flex-row justify-between items-center gap-3 sm:gap-4">
					<p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 text-center sm:text-left">
						&copy; 2026 {APP_NAME}. Wszelkie prawa zastrzeżone.
					</p>

					<div className="flex items-center gap-3 [&_button]:text-slate-300 [&_button]:hover:text-white [&_button]:hover:bg-white/10">
						<span className="flex items-center gap-1.5 text-slate-400 text-[10px] font-bold uppercase tracking-widest">
							<Globe className="w-3.5 h-3.5" />
							<span>PL</span>
						</span>
						<div className="w-px h-4 bg-white/10" />
						<ModeToggle />
					</div>
				</div>
			</div>
		</footer>
	);
}

export default Footer;
