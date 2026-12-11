import {
	calculateLiveBondValue,
	getBondDictionaries,
} from "@/lib/bond-calculations";

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { rebuildAllPortfoliosHistory } from "@/lib/portfolio-replay";
import { revalidateTag } from "next/cache";
import { runSmartAlerts } from "@/lib/actions/alerts.actions";
import { syncInflationIfNeeded } from "@/lib/actions/sync-gus-inflation";

export async function GET(req: Request) {
	try {
		if (
			req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`
		) {
			return new Response("Unauthorized", { status: 401 });
		}

		// EN: 1. Check and sync latest GUS inflation reading if previous month is missing
		await syncInflationIfNeeded();

		// EN: 2. Sync accrued compound interest on bond assets in Asset table
		const [{ inflationMap, configMap }, bondAssets] = await Promise.all([
			getBondDictionaries(),
			db.asset.findMany({
				where: { category: "BONDS" },
				select: {
					id: true,
					ticker: true,
					investedCapital: true,
					currentValue: true,
					interestRate: true,
					purchaseDate: true,
				},
			}),
		]);

		const bondUpdates: Promise<unknown>[] = [];
		for (const asset of bondAssets) {
			const cleanTicker = asset.ticker ? asset.ticker.split("_")[0] : "UNKNOWN";
			const liveBond = calculateLiveBondValue(
				Number(asset.investedCapital),
				asset.interestRate ?? 0,
				asset.purchaseDate,
				cleanTicker,
				inflationMap,
				configMap,
			);

			if (Math.abs(liveBond.value - Number(asset.currentValue)) > 0.01) {
				bondUpdates.push(
					db.asset.update({
						where: { id: asset.id },
						data: { currentValue: liveBond.value },
					}),
				);
			}
		}

		if (bondUpdates.length > 0) {
			await Promise.all(bondUpdates);
		}

		// EN: 3. Rebuild daily TWR snapshots (with twrIndex & externalCashFlow) for all portfolios
		const rebuiltCount = await rebuildAllPortfoliosHistory();
		revalidateTag("snapshots", "max");
		revalidateTag("market-history", "max");

		// EN: 4. Run automated smart alerts
		const alertsResult = await runSmartAlerts(false);

		return NextResponse.json({
			success: true,
			message: `Zaktualizowano snapshoty TWR dla ${rebuiltCount} portfeli. Alerty: ${alertsResult.success ? "OK" : "Błąd"}`,
		});
	} catch (error) {
		console.error("[CRON DAILY] Błąd:", error);
		return NextResponse.json(
			{ success: false, error: "Błąd serwera" },
			{ status: 500 },
		);
	}
}
