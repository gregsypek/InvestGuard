import { GLOBAL_INDICES, inferCurrencyFromTicker } from "@/lib/market-symbols";
import {
	getCachedSession,
	getCachedUser,
	getCachedUserPortfolios,
} from "../lib/data/session-cache";

import Aside from "@/components/Aside";
import { ChartProvider } from "@/components/providers/ChartProvider";
import Footer from "@/components/shared/Footer";
import Header from "@/components/Header";
import { MarketTicker } from "@/components/MarketTicker";
import { NotificationProvider } from "@/components/shared/header/NotificationBell";
import UserButton from "@/components/shared/header/UserButton";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { formatCurrency } from "@/lib/utils/format-currency";
// import { getCachedSession, getCachedUser } from "@/lib/data/session-cache";
import { getStockLogo } from "@/lib/utils";

export default async function RootLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	const session = await getCachedSession();

	// Early return for unauthenticated visitors to avoid unnecessary DB queries
	if (!session?.user?.id) {
		return (
			<div
				id="app-wrapper"
				className="flex h-dvh overflow-hidden bg-background"
			>
				<main className="flex-1 overflow-y-auto overflow-x-hidden page-container section-gap pb-10">
					{children}
				</main>
			</div>
		);
	}

	const cookieStore = await cookies();
	const hideMarketTicker =
		cookieStore.get("hide_market_ticker")?.value === "true";
	const selectedPortfolioId =
		cookieStore.get("selectedPortfolioId")?.value || "";

	const userId = session.user.id;
	const userRole = session.user.role || "REGULAR";

	const shouldFetchTickerAssets =
		!hideMarketTicker &&
		Boolean(selectedPortfolioId) &&
		selectedPortfolioId !== "ALL" &&
		!selectedPortfolioId.startsWith("demo-");

	// Fetch user settings, portfolios, FX rates, conditional ticker data, and unread in-app notifications
	const [
		dbUser,
		portfolios,
		fxRates,
		tickerIndices,
		marketAssets,
		unreadNotifications,
	] = await Promise.all([
		getCachedUser(userId),
		getCachedUserPortfolios(userId),
		db.exchangeRate.findMany(),
		hideMarketTicker
			? Promise.resolve([])
			: db.marketIndex.findMany({
					select: { symbol: true, price: true, dailyChange: true },
				}),
		shouldFetchTickerAssets
			? db.asset.findMany({
					where: {
						portfolioId: selectedPortfolioId,
						category: { notIn: ["BONDS", "CASH"] },
					},
					select: {
						name: true,
						ticker: true,
						quantity: true,
						currentValue: true,
						dailyChange: true,
					},
				})
			: Promise.resolve([]),
		db.notification.findMany({
			where: { userId },
			orderBy: { createdAt: "desc" },
			take: 15,
			select: {
				id: true,
				severity: true,
				category: true,
				title: true,
				message: true,
				actionUrl: true,
				isRead: true,
				createdAt: true,
			},
		}),
	]);
	// Global currency and FX map for ChartProvider
	const initialCurrency = dbUser?.mainCurrency || "PLN";
	const ratesMap: Record<string, number> = { PLN: 1.0 };

	fxRates.forEach((rate) => {
		const currencyCode = rate.code.replace("PLN", "");
		ratesMap[currencyCode] = rate.value;
	});

	// Active portfolio metadata and theme resolution
	const activePortfolio = portfolios.find((p) => p.id === selectedPortfolioId);
	const lastUpdated = activePortfolio?.lastRefreshedAt
		? activePortfolio.lastRefreshedAt.toISOString()
		: null;

	let effectiveTheme = activePortfolio?.colorTheme || "blue";
	if (selectedPortfolioId.startsWith("demo-")) {
		effectiveTheme = "emerald";
	} else if (selectedPortfolioId === "ALL") {
		effectiveTheme = "indigo";
	}

	const userControl = <UserButton />;

	// Build ticker items only when ticker is visible
	const tickerData = hideMarketTicker
		? []
		: [
				...fxRates.map((fx) => ({
					label: fx.code.replace("PLN", "/PLN"),
					value: fx.value.toFixed(4) + " PLN",
					change: (fx.change >= 0 ? "+" : "") + fx.change.toFixed(2) + "%",
					logo: `https://www.google.com/s2/favicons?domain=${fx.code.substring(0, 3).toLowerCase()}.com&sz=128`,
				})),
				...marketAssets.map((asset) => {
					const currentPrice =
						asset.quantity > 0 ? asset.currentValue / asset.quantity : 0;
					const displayChange = asset.dailyChange || 0;
					return {
						label: (asset.name || asset.ticker || "").slice(0, 25),
						value: formatCurrency(currentPrice) + " PLN",
						change:
							(displayChange >= 0 ? "+" : "") + displayChange.toFixed(2) + "%",
						logo: getStockLogo(asset.ticker),
					};
				}),
				...tickerIndices.map((idx) => {
					const isPositive = idx.dailyChange >= 0;
					// Resolve native currency for both global indices and observed assets stored in MarketIndex
					const tickerCurrency =
						GLOBAL_INDICES[idx.symbol]?.currency ||
						inferCurrencyFromTicker(idx.symbol);

					return {
						label: idx.symbol === "GOLD" ? "ZŁOTO" : idx.symbol,
						value: `${formatCurrency(idx.price)} ${tickerCurrency}`,
						change: (isPositive ? "+" : "") + idx.dailyChange.toFixed(2) + "%",
						logo: `https://www.google.com/s2/favicons?domain=${
							idx.symbol === "SP500"
								? "spglobal.com"
								: idx.symbol === "NASDAQ"
									? "nasdaq.com"
									: idx.symbol === "BTC"
										? "bitcoin.org"
										: "finance.yahoo.com"
						}&sz=128`,
					};
				}),
			];

	return (
		<div
			id="app-wrapper"
			className="flex h-dvh overflow-hidden bg-background"
			data-theme={effectiveTheme}
		>
			<ChartProvider initialCurrency={initialCurrency} exchangeRates={ratesMap}>
				<NotificationProvider initialNotifications={unreadNotifications}>
					<Aside />
					<div className="flex flex-col flex-1 min-w-0">
						<Header
							selectedPortfolioId={selectedPortfolioId}
							portfolios={portfolios}
							userButton={userControl}
							userRole={userRole}
							lastUpdated={lastUpdated}
							notifications={unreadNotifications}
						/>
						<main className="flex-1 overflow-y-auto overflow-x-hidden flex flex-col">
							{!hideMarketTicker && tickerData.length > 0 && (
								<MarketTicker data={tickerData} />
							)}
							<div className="w-full flex-1 flex flex-col justify-between bg-t-bg-base transition-colors duration-300">
								<div className="page-container section-gap pb-12">
									{children}
								</div>
								<Footer />
							</div>
						</main>
					</div>
				</NotificationProvider>
			</ChartProvider>
		</div>
	);
}
