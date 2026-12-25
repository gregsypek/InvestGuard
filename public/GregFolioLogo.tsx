interface GregFolioLogoProps {
	/** Ukrywa napis np. w zwiniętym aside */
	showWordmark?: boolean;
	/** "integrated" = [G] regFolio. (gap 7 px) | "full" = [G]  GregFolio. (gap 11 px) */
	variant?: "integrated" | "full";
	/** Rozmiar bazowy tekstu steruje proporcjami całości */
	className?: string;
}

export function GregFolioLogo({
	showWordmark = true,
	variant = "integrated",
	className = "text-[22px]",
}: GregFolioLogoProps) {
	const accentStyle = { fill: "var(--theme-primary, #6366F1)" };
	const isFull = variant === "full";

	return (
		<span
			className={`inline-flex items-center leading-none select-none font-semibold tracking-[-0.025em] text-[#0F172A] dark:text-slate-100 ${className}`}
			style={showWordmark ? { gap: isFull ? "0.5em" : "0.32em" } : undefined}
		>
			<svg
				viewBox="3.5 3.5 57 57"
				fill="none"
				xmlns="http://www.w3.org/2000/svg"
				aria-hidden={showWordmark && !isFull ? true : undefined}
				role={showWordmark ? undefined : "img"}
				aria-label={showWordmark ? undefined : "GregFolio"}
				className="shrink-0 block"
				style={{
					width: showWordmark ? "1.7em" : "1.55em",
					height: showWordmark ? "1.7em" : "1.55em",
				}}
			>
				{/* Główne segmenty G (grubsza kreska 5.4 dla czytelności w aside) */}
				<path
					d="M 4.95 39.25 A 28.00 28.00 0 0 1 28.59 4.21 L 29.25 9.57 A 22.60 22.60 0 0 0 10.17 37.85 Z"
					className="fill-[#0F172A] dark:fill-slate-100"
				/>
				<path
					d="M 43.83 57.38 A 28.00 28.00 0 0 1 18.85 56.72 L 21.39 51.95 A 22.60 22.60 0 0 0 41.55 52.48 Z"
					className="fill-[#0F172A] dark:fill-slate-100"
				/>
				<path
					d="M 49.17 37.40 A 18.00 18.00 0 1 1 44.73 19.27 L 40.91 23.09 A 12.60 12.60 0 1 0 43.38 37.40 Z"
					className="fill-[#0F172A] dark:fill-slate-100"
				/>

				{/* Neutralny łuk w lewym dolnym rogu */}
				<path
					d="M 13.63 53.13 A 28.00 28.00 0 0 1 7.28 45.15 L 12.05 42.61 A 22.60 22.60 0 0 0 17.17 49.06 Z"
					className="fill-[#94A3B8] dark:fill-slate-400"
				/>

				{/* Akcenty podpięte pod motyw aplikacji (np. Twój różowy) */}
				<path
					d="M 34.93 4.15 A 28.00 28.00 0 0 1 48.85 9.64 L 45.60 13.95 A 22.60 22.60 0 0 0 34.36 9.52 Z"
					style={accentStyle}
				/>
				<path
					d="M 31.00 32.00 L 60.00 32.00 A 28.00 28.00 0 0 1 49.24 54.06 L 45.91 49.81 A 22.60 22.60 0 0 0 53.95 37.40 L 31.00 37.40 Z"
					style={accentStyle}
				/>
				<circle cx="54.37" cy="20.85" r="4.60" style={accentStyle} />
			</svg>

			{showWordmark && (
				<span className="-translate-y-[0.03em]">
					{isFull ? (
						"GregFolio"
					) : (
						<>
							<span className="sr-only">G</span>
							regFolio
						</>
					)}
					<span style={{ color: "var(--theme-primary, #6366F1)" }}>.</span>
				</span>
			)}
		</span>
	);
}
