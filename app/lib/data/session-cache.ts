import { auth } from "@/auth";
import { cache } from "react";
import { db } from "@/lib/db";

// Deduplicate auth session lookup across layout and page components per request
export const getCachedSession = cache(async () => {
	return auth();
});

// Deduplicate user profile query across layout and page components per request
export const getCachedUser = cache(async (userId: string) => {
	return db.user.findUnique({
		where: { id: userId },
		select: {
			id: true,
			mainCurrency: true,
			appLanguage: true,
			observedIndices: true,
			defaultPortfolioId: true,
		},
	});
});

export const getCachedUserPortfolios = cache(async (userId: string) => {
	return db.portfolio.findMany({
		where: { userId },
		select: {
			id: true,
			name: true,
			colorTheme: true,
			lastRefreshedAt: true,
		},
	});
});
