import { APP_NAME } from "@/lib/constants";
import { Button } from "../ui/button";
import { Globe } from "lucide-react";
import { Input } from "../ui/input";
import Link from "next/link";
import ModeToggle from "./header/ModeToggle";

function Footer() {
	return (
		<footer className="relative overflow-hidden w-full border-t border-t-border bg-footer-gradient pt-10 pb-6">
			{/* Oversized inline SVG allocation ring cropped on the right edge */}
			<div
				aria-hidden="true"
				className="pointer-events-none select-none absolute -right-44 sm:-right-48 top-1/2 -translate-y-1/2 w-[380px] h-[380px] sm:w-[460px] sm:h-[460px] text-t-text-tertiary opacity-[0.08] dark:opacity-[0.1]"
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
			<div className="relative z-10 page-container">
				<div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-8">
					{/* Column 1: Brand Wordmark & Compact Newsletter */}
					<div className="md:col-span-2 space-y-3">
						<Link href="/" className="inline-block">
							<span className="text-xl font-black tracking-tighter text-t-text-primary">
								{APP_NAME}
								<span className="text-t-text-tertiary">.</span>
							</span>
						</Link>

						<p className="text-t-text-secondary text-xs max-w-sm leading-relaxed">
							Dołącz do inwestorów, którzy optymalizują swoje portfele na
							wyższym poziomie. Otrzymuj informacje o nowych funkcjach i
							integracjach.
						</p>

						<div className="flex gap-2 max-w-sm pt-1">
							<Input
								type="email"
								placeholder="Twój adres email"
								className="h-9 rounded-xl bg-t-bg-base border-t-border focus-visible:ring-1 focus-visible:ring-t-text-tertiary text-xs text-t-text-primary"
							/>
							<Button
								type="button"
								variant="outline"
								className="h-9 px-4 rounded-xl border-t-border bg-t-bg-base hover:bg-t-hover text-t-text-secondary hover:text-t-text-primary font-bold uppercase tracking-widest text-[10px] transition-colors shrink-0 cursor-pointer"
							>
								Zapisz
							</Button>
						</div>
					</div>

					{/* Column 2: Platform Navigation */}
					<div className="flex flex-col space-y-2">
						<h4 className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary mb-1">
							Platforma
						</h4>
						<Link
							href="/"
							className="text-xs text-t-text-secondary hover:text-t-text-primary transition-colors"
						>
							Przegląd Inwestycji
						</Link>
						<Link
							href="/portfolios"
							className="text-xs text-t-text-secondary hover:text-t-text-primary transition-colors"
						>
							Twoje Portfele
						</Link>
						<Link
							href="/planner"
							className="text-xs text-t-text-secondary hover:text-t-text-primary transition-colors"
						>
							Planowanie
						</Link>
						<Link
							href="/demo"
							className="text-xs text-t-text-secondary hover:text-t-text-primary transition-colors"
						>
							Wersja Demo
						</Link>
					</div>

					{/* Column 3: Legal & Support */}
					<div className="flex flex-col space-y-2">
						<h4 className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary mb-1">
							Zasoby
						</h4>
						<Link
							href="/settings"
							className="text-xs text-t-text-secondary hover:text-t-text-primary transition-colors"
						>
							Ustawienia Systemu
						</Link>
						<Link
							href="#"
							className="text-xs text-t-text-secondary hover:text-t-text-primary transition-colors"
						>
							Polityka Prywatności
						</Link>
						<Link
							href="#"
							className="text-xs text-t-text-secondary hover:text-t-text-primary transition-colors"
						>
							Regulamin
						</Link>
						<Link
							href="#"
							className="text-xs text-t-text-secondary hover:text-t-text-primary transition-colors"
						>
							Kontakt & Wsparcie
						</Link>
					</div>
				</div>

				{/* Bottom Copyright, Locale & Theme Bar */}
				<div className="pt-5 border-t border-t-border-subtle flex flex-col sm:flex-row justify-between items-center gap-4">
					<p className="text-[10px] font-bold uppercase tracking-widest text-t-text-tertiary text-center sm:text-left">
						&copy; 2026 {APP_NAME}. Wszelkie prawa zastrzeżone.
					</p>

					<div className="flex items-center gap-3">
						<span className="flex items-center gap-1.5 text-t-text-tertiary text-[10px] font-bold uppercase tracking-widest">
							<Globe className="w-3.5 h-3.5" />
							<span>PL</span>
						</span>
						<div className="w-px h-4 bg-t-border" />
						<ModeToggle />
					</div>
				</div>
			</div>
		</footer>
	);
}

export default Footer;
