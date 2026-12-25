export function HeaderTexture() {
	return (
		<div
			aria-hidden="true"
			className="pointer-events-none absolute inset-0 overflow-hidden select-none"
		>
			{/* Ambient theme-tinted glow anchoring the right side */}
			<div
				className="absolute -right-24 top-1/2 h-[560px] w-[560px] -translate-y-1/2 rounded-full"
				style={{
					background:
						"radial-gradient(circle, color-mix(in oklab, var(--theme-primary) 22%, transparent) 0%, color-mix(in oklab, var(--theme-primary) 7%, transparent) 38%, transparent 70%)",
				}}
			/>

			{/* Anchor center for segmented rings & slow sweep */}
			<div className="absolute right-[-12%] sm:right-[8%] lg:right-[14%] top-1/2 h-0 w-0">
				{/* Structural axis hairlines (slightly softer under segmented arcs) */}
				<div
					className="absolute left-0 top-0 h-px w-[440px] -translate-x-1/2 -translate-y-1/2"
					style={{
						background:
							"linear-gradient(to right, transparent, color-mix(in oklab, var(--theme-primary) 14%, transparent), transparent)",
					}}
				/>
				<div
					className="absolute left-0 top-0 h-[440px] w-px -translate-x-1/2 -translate-y-1/2"
					style={{
						background:
							"linear-gradient(to bottom, transparent, color-mix(in oklab, var(--theme-primary) 10%, transparent), transparent)",
					}}
				/>

				{/* Dual-ring segmented radar echoing GregFolioLogo (13° gaps + muted SW arc + dot node) */}
				<svg
					viewBox="0 0 400 400"
					fill="none"
					xmlns="http://www.w3.org/2000/svg"
					className="absolute left-0 top-0 h-[360px] w-[360px] -translate-x-1/2 -translate-y-1/2"
				>
					{/* Outer hairline guide ring */}
					<circle
						cx="200"
						cy="200"
						r="190"
						stroke="var(--theme-primary)"
						strokeOpacity="0.08"
						strokeWidth="1"
					/>

					{/* Outer segmented ring (r = 152, 13° gaps) */}
					<path
						d="M 53.18 239.34 A 152.00 152.00 0 0 1 160.66 53.18"
						stroke="#e2e8f0"
						strokeOpacity="0.08"
						strokeWidth="11"
					/>
					<path
						d="M 282.79 327.48 A 152.00 152.00 0 0 1 128.64 334.21"
						stroke="#e2e8f0"
						strokeOpacity="0.065"
						strokeWidth="11"
					/>
					{/* Muted lower-left arc matching logo angle (131°–152°) */}
					<path
						d="M 100.28 314.72 A 152.00 152.00 0 0 1 65.79 271.36"
						stroke="#94a3b8"
						strokeOpacity="0.13"
						strokeWidth="11"
					/>
					{/* Theme-accent outer segments */}
					<path
						d="M 194.70 48.09 A 152.00 152.00 0 0 1 285.00 73.99"
						stroke="var(--theme-primary)"
						strokeOpacity="0.28"
						strokeWidth="11"
					/>
					<path
						d="M 352.00 200.00 A 152.00 152.00 0 0 1 309.34 305.59"
						stroke="var(--theme-primary)"
						strokeOpacity="0.22"
						strokeWidth="11"
					/>

					{/* Inner segmented ring (r = 100, 13° gaps) */}
					<path
						d="M 296.59 225.88 A 100.00 100.00 0 1 1 129.29 129.29"
						stroke="#e2e8f0"
						strokeOpacity="0.085"
						strokeWidth="10"
					/>
					<path
						d="M 251.50 114.28 A 100.00 100.00 0 0 1 299.94 203.49"
						stroke="#e2e8f0"
						strokeOpacity="0.07"
						strokeWidth="10"
					/>
					<path
						d="M 147.01 115.20 A 100.00 100.00 0 0 1 230.90 104.89"
						stroke="var(--theme-primary)"
						strokeOpacity="0.22"
						strokeWidth="10"
					/>

					{/* Core radar ring & center dot */}
					<circle
						cx="200"
						cy="200"
						r="56"
						stroke="var(--theme-primary)"
						strokeOpacity="0.20"
						strokeWidth="1.2"
					/>
					<circle cx="200" cy="200" r="3.5" fill="#f8fafc" fillOpacity="0.45" />

					{/* Signature dot node (332°, centered in upper-right gap) */}
					<circle
						cx="334.21"
						cy="128.64"
						r="10.5"
						fill="var(--theme-primary)"
						fillOpacity="0.34"
					/>
				</svg>

				{/* Slow expanding waves (22s cycle, staggered by 11s) */}
				<div
					className="ig-radar-pulse absolute left-0 top-0 h-[340px] w-[340px] rounded-full border"
					style={{
						borderColor:
							"color-mix(in oklab, var(--theme-primary) 42%, white 18%)",
					}}
				/>
				<div
					className="ig-radar-pulse-delayed absolute left-0 top-0 h-[340px] w-[340px] rounded-full border"
					style={{
						borderColor:
							"color-mix(in oklab, var(--theme-primary) 34%, white 12%)",
					}}
				/>

				{/* Ultra-slow rotating radar sector (48s cycle) */}
				<div
					className="ig-radar-sweep absolute left-0 top-0 h-[480px] w-[480px] rounded-full"
					style={{
						background:
							"conic-gradient(from 0deg, transparent 0deg, transparent 305deg, color-mix(in oklab, var(--theme-primary) 5%, transparent) 340deg, color-mix(in oklab, var(--theme-primary) 18%, transparent) 359deg, transparent 360deg)",
					}}
				/>
			</div>

			{/* Left fade keeps typography & KPI figures razor sharp */}
			<div className="absolute inset-0 bg-linear-to-r from-[#020617]/75 via-[#020617]/30 to-transparent" />
		</div>
	);
}
