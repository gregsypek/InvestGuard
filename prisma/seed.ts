// prisma/seed.ts
import "dotenv/config";

import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";
import { rebuildPortfolioHistory } from "@/lib/portfolio-replay";
import { resolveYahooSymbol } from "@/app/lib/historical-prices";

const prisma = new PrismaClient({
	adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const getUtcDate = (daysAgo: number): Date => {
	const d = new Date();
	d.setUTCDate(d.getUTCDate() - daysAgo);
	d.setUTCHours(0, 0, 0, 0);
	return d;
};

async function main() {
	if (
		process.env.NODE_ENV === "production" ||
		process.env.ALLOW_DESTRUCTIVE_SEED !== "true"
	) {
		throw new Error(
			"Refusing to run destructive seed (deletes MarketIndex and IndexHistory). Set ALLOW_DESTRUCTIVE_SEED=true on a local test database to proceed.",
		);
	}

	console.log("🧹 Czyszczenie środowiska testowego (demo@example.com)...");
	await prisma.user.deleteMany({ where: { email: "demo@example.com" } });
	await prisma.marketIndex.deleteMany();
	await prisma.indexHistory.deleteMany();

	const hashedPassword = await bcrypt.hash("demoInvestGuard123!", 10);
	const user = await prisma.user.create({
		data: {
			email: "demo@example.com",
			name: "Tester Wykresów",
			password: hashedPassword,
			role: "ADMIN",
			observedIndices: ["SP500"],
		},
	});

	// 1. Seed deterministic AssetPriceHistory for TEST_ETF and FX pairs (prevents external Yahoo calls)
	const testEtfSymbol = resolveYahooSymbol("TEST_ETF");
	const priceRows: Array<{
		symbol: string;
		date: Date;
		closePrice: number;
		currency: string;
	}> = [];

	for (let daysAgo = 70; daysAgo >= 0; daysAgo--) {
		const date = getUtcDate(daysAgo);

		// Deterministic step-by-step price curve for TEST_ETF:
		// days 70..16: 1000 PLN
		// days 15..6:  1100 PLN (+10.00%)
		// days 5..1:   1210 PLN (+21.00% cumulative TWR)
		// day 0:       1220 PLN (+22.00% cumulative TWR, +200 PLN today on 20 units)
		let etfPrice = 1000;
		if (daysAgo <= 15 && daysAgo >= 6) etfPrice = 1100;
		else if (daysAgo <= 5 && daysAgo >= 1) etfPrice = 1210;
		else if (daysAgo === 0) etfPrice = 1220;

		priceRows.push({
			symbol: testEtfSymbol,
			date,
			closePrice: etfPrice,
			currency: "PLN",
		});

		// Flat FX rates so historical price lookup finds complete DB coverage
		for (const fx of ["USDPLN=X", "EURPLN=X", "GBPPLN=X"]) {
			priceRows.push({
				symbol: fx,
				date,
				closePrice: 4.0,
				currency: "PLN",
			});
		}
	}

	await prisma.assetPriceHistory.createMany({
		data: priceRows,
		skipDuplicates: true,
	});

	// 2. Seed deterministic SP500 IndexHistory (+10% over last 30 days)
	await prisma.marketIndex.create({
		data: {
			symbol: "SP500",
			name: "S&P 500",
			price: 5500,
			dailyChange: 0.5,
			updatedAt: new Date(),
		},
	});

	const sp500Rows = [];
	for (let daysAgo = 70; daysAgo >= 0; daysAgo--) {
		const progress = Math.max(0, Math.min(1, (30 - daysAgo) / 30));
		sp500Rows.push({
			symbol: "SP500",
			date: getUtcDate(daysAgo),
			closePrice: Number((5000 + 500 * progress).toFixed(2)),
		});
	}
	await prisma.indexHistory.createMany({
		data: sp500Rows,
		skipDuplicates: true,
	});

	// 3. Portfolio 1: Deterministic TWR & Cash Flow verification portfolio
	const portfolioEtf = await prisma.portfolio.create({
		data: {
			userId: user.id,
			name: "Test TWR & Cash Flow",
			colorTheme: "blue",
		},
	});

	await prisma.asset.create({
		data: {
			portfolioId: portfolioEtf.id,
			name: "Test Global ETF",
			ticker: "TEST_ETF",
			category: "DEVELOPED",
			quantity: 20,
			investedCapital: 21000,
			currentValue: 24400, // 20 units * 1220 PLN
			dailyChange: 0.83, // (1220 - 1210) / 1210
			purchaseDate: getUtcDate(30),
			isObserved: true,
		},
	});

	await prisma.transactionHistory.createMany({
		data: [
			{
				portfolioId: portfolioEtf.id,
				type: "DEPOSIT",
				assetName: "Gotówka",
				ticker: "CASH",
				category: "CASH",
				quantity: 1,
				executedValue: 10000,
				executedAt: getUtcDate(30),
			},
			{
				portfolioId: portfolioEtf.id,
				type: "BUY",
				assetName: "Test Global ETF",
				ticker: "TEST_ETF",
				category: "DEVELOPED",
				quantity: 10,
				executedValue: 10000,
				executedAt: getUtcDate(30),
			},
			{
				portfolioId: portfolioEtf.id,
				type: "DEPOSIT",
				assetName: "Gotówka",
				ticker: "CASH",
				category: "CASH",
				quantity: 1,
				executedValue: 11000,
				executedAt: getUtcDate(15),
			},
			{
				portfolioId: portfolioEtf.id,
				type: "BUY",
				assetName: "Test Global ETF",
				ticker: "TEST_ETF",
				category: "DEVELOPED",
				quantity: 10,
				executedValue: 11000,
				executedAt: getUtcDate(15),
			},
		],
	});

	// 4. Portfolio 2: Bonds verification portfolio
	const portfolioBonds = await prisma.portfolio.create({
		data: {
			userId: user.id,
			name: "Test Obligacje (EDO)",
			colorTheme: "emerald",
		},
	});

	await prisma.asset.create({
		data: {
			portfolioId: portfolioBonds.id,
			name: "Obligacje EDO",
			ticker: "EDO",
			category: "BONDS",
			quantity: 100,
			nominalValue: 100,
			investedCapital: 10000,
			currentValue: 10105,
			interestRate: 6.5,
			purchaseDate: getUtcDate(60),
			isObserved: false,
		},
	});

	await prisma.transactionHistory.createMany({
		data: [
			{
				portfolioId: portfolioBonds.id,
				type: "DEPOSIT",
				assetName: "Gotówka",
				ticker: "CASH",
				category: "CASH",
				quantity: 1,
				executedValue: 10000,
				executedAt: getUtcDate(60),
			},
			{
				portfolioId: portfolioBonds.id,
				type: "BUY",
				assetName: "Obligacje EDO",
				ticker: "EDO",
				category: "BONDS",
				quantity: 100,
				executedValue: 10000,
				executedAt: getUtcDate(60),
			},
		],
	});

	// 5. Rebuild exact snapshots using the production replay engine
	const [res1, res2] = await Promise.all([
		rebuildPortfolioHistory(portfolioEtf.id),
		rebuildPortfolioHistory(portfolioBonds.id),
	]);

	console.log(
		`✅ Wygenerowano snapshoty: ETF=${res1.count} dni, EDO=${res2.count} dni`,
	);
	console.log(
		"🔑 Login testowy: demo@example.com | Hasło: demoInvestGuard123!",
	);
}

main()
	.catch((e) => {
		console.error("❌ Błąd seedowania:", e);
		process.exit(1);
	})
	.finally(async () => {
		await prisma.$disconnect();
	});
