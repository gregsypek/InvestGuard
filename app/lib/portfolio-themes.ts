// Single source of truth for portfolio color themes
export const THEME_OPTIONS_MAP = {
	blue: "#3b82f6",
	indigo: "#6366f1",
	violet: "#8b5cf6",
	purple: "#a855f7",
	fuchsia: "#d946ef",
	pink: "#ec4899",
	emerald: "#10b981",
	teal: "#14b8a6",
	cyan: "#06b6d4",
	sky: "#0ea5e9",
	amber: "#f59e0b",
	orange: "#f97316",
	lime: "#84cc16",
	slate: "#64748b",
	green: "#22c55e",
	yellow: "#eab308",
	zinc: "#71717a",
	stone: "#78716c",
} as const;

export type PortfolioThemeKey = keyof typeof THEME_OPTIONS_MAP;

// Fixed brand color reserved exclusively for the consolidated view
export const RESERVED_CONSOLIDATED_THEME: PortfolioThemeKey = "indigo";

// All themes available for individual portfolios (excludes the reserved consolidated color)
export const SELECTABLE_PORTFOLIO_THEMES = Object.fromEntries(
	Object.entries(THEME_OPTIONS_MAP).filter(
		([key]) => key !== RESERVED_CONSOLIDATED_THEME,
	),
) as Record<
	Exclude<PortfolioThemeKey, typeof RESERVED_CONSOLIDATED_THEME>,
	string
>;

export const ALLOWED_PORTFOLIO_THEME_SET = new Set<string>(
	Object.keys(SELECTABLE_PORTFOLIO_THEMES),
);

export function getPortfolioThemeHex(theme?: string | null): string {
	if (theme && theme in THEME_OPTIONS_MAP) {
		return THEME_OPTIONS_MAP[theme as PortfolioThemeKey];
	}
	return THEME_OPTIONS_MAP.blue;
}
