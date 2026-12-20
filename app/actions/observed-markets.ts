"use server";

import { revalidatePath, revalidateTag } from "next/cache";

import { auth } from "@/auth";
import { backfillObservedAssetHistory } from "@/lib/actions/backfill-asset-history";
import { db } from "@/lib/db";

const ROLE_LIMITS: Record<string, number> = {
	REGULAR: 3,
	SUBSCRIBER: 10,
	ADMIN: 99,
};

const BACKFILL_CHUNK_SIZE = 5;

export async function saveObservedMarkets(
	selectedAssetNames: string[],
	selectedIndices: string[],
) {
	const session = await auth();
	if (!session?.user?.id) {
		return { success: false, error: "Unauthorized" };
	}

	const userRole = session.user.role || "REGULAR";
	const maxLimit = ROLE_LIMITS[userRole] ?? ROLE_LIMITS.REGULAR;

	// Deduplicate while keeping exact asset names for DB matching
	const uniqueAssetNames = Array.from(
		new Set(selectedAssetNames.filter((name) => name.trim().length > 0)),
	);
	const uniqueIndices = Array.from(
		new Set(selectedIndices.map((idx) => idx.trim()).filter(Boolean)),
	);

	if (uniqueAssetNames.length > maxLimit) {
		return {
			success: false,
			error: `Twój plan pozwala na obserwowanie maksymalnie ${maxLimit} rynków z Twojego portfela.`,
		};
	}

	try {
		// 1. Atomically update observed portfolio assets and global indices
		await db.$transaction([
			db.asset.updateMany({
				where: { portfolio: { userId: session.user.id } },
				data: { isObserved: false },
			}),
			...(uniqueAssetNames.length > 0
				? [
						db.asset.updateMany({
							where: {
								portfolio: { userId: session.user.id },
								name: { in: uniqueAssetNames },
							},
							data: { isObserved: true },
						}),
					]
				: []),
			db.user.update({
				where: { id: session.user.id },
				data: { observedIndices: uniqueIndices },
			}),
		]);

		// 2. Backfill 5-year history in IndexHistory for paid tiers (SUBSCRIBER / ADMIN)
		if (
			uniqueAssetNames.length > 0 &&
			(userRole === "ADMIN" || userRole === "SUBSCRIBER")
		) {
			const observedAssets = await db.asset.findMany({
				where: {
					portfolio: { userId: session.user.id },
					name: { in: uniqueAssetNames },
					ticker: { not: null },
					category: { notIn: ["BONDS", "CASH"] },
				},
				select: { ticker: true, name: true },
			});

			// Deduplicate tickers (e.g. same ETF held across multiple portfolios)
			const uniqueByTicker = new Map<string, string>();
			for (const asset of observedAssets) {
				const key = asset.ticker?.trim().toUpperCase();
				if (key && !uniqueByTicker.has(key)) {
					uniqueByTicker.set(key, asset.name);
				}
			}

			const entries = Array.from(uniqueByTicker.entries());
			for (let i = 0; i < entries.length; i += BACKFILL_CHUNK_SIZE) {
				const chunk = entries.slice(i, i + BACKFILL_CHUNK_SIZE);
				const settled = await Promise.allSettled(
					chunk.map(([ticker, name]) =>
						backfillObservedAssetHistory(ticker, name),
					),
				);
				for (const item of settled) {
					if (item.status === "rejected") {
						console.error("Observed asset backfill failed:", item.reason);
					}
				}
			}
		}

		revalidateTag("indices", { expire: 0 });
		revalidatePath("/dashboard");
		revalidatePath("/");
		revalidatePath("/settings");

		return { success: true };
	} catch (error) {
		console.error("Error saving observed markets:", error);
		return { success: false, error: "Wystąpił błąd podczas zapisu." };
	}
}
