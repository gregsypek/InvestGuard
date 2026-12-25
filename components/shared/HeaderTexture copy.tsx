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

			{/* Anchor center for concentric rings & slow sweep */}
			<div className="absolute right-[-12%] sm:right-[6%] lg:right-[12%] top-1/2 h-0 w-0">
				{/* Center crosshair dot */}
				<div
					className="absolute left-0 top-0 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
					style={{
						backgroundColor:
							"color-mix(in oklab, var(--theme-primary) 55%, white)",
						opacity: 0.45,
					}}
				/>

				{/* Structural axis hairlines */}
				<div
					className="absolute left-0 top-0 h-px w-[460px] -translate-x-1/2 -translate-y-1/2"
					style={{
						background:
							"linear-gradient(to right, transparent, color-mix(in oklab, var(--theme-primary) 16%, transparent), transparent)",
					}}
				/>
				<div
					className="absolute left-0 top-0 h-[460px] w-px -translate-x-1/2 -translate-y-1/2"
					style={{
						background:
							"linear-gradient(to bottom, transparent, color-mix(in oklab, var(--theme-primary) 16%, transparent), transparent)",
					}}
				/>

				{/* Static concentric radar rings */}
				<div
					className="absolute left-0 top-0 h-[150px] w-[150px] -translate-x-1/2 -translate-y-1/2 rounded-full border"
					style={{
						borderColor:
							"color-mix(in oklab, var(--theme-primary) 18%, transparent)",
					}}
				/>
				<div
					className="absolute left-0 top-0 h-[270px] w-[270px] -translate-x-1/2 -translate-y-1/2 rounded-full border"
					style={{
						borderColor:
							"color-mix(in oklab, var(--theme-primary) 12%, transparent)",
					}}
				/>
				<div
					className="absolute left-0 top-0 h-[390px] w-[390px] -translate-x-1/2 -translate-y-1/2 rounded-full border"
					style={{
						borderColor:
							"color-mix(in oklab, var(--theme-primary) 8%, transparent)",
					}}
				/>
				<div
					className="absolute left-0 top-0 h-[510px] w-[510px] -translate-x-1/2 -translate-y-1/2 rounded-full border"
					style={{
						borderColor:
							"color-mix(in oklab, var(--theme-primary) 5%, transparent)",
					}}
				/>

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
