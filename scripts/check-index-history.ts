// scripts/check-index-history.ts
import { db } from "@/lib/db";

async function main() {
	// Fetch row counts and date ranges per symbol stored in IndexHistory
	const stats = await db.indexHistory.groupBy({
		by: ["symbol"],
		_count: { _all: true },
		_min: { date: true },
		_max: { date: true },
	});

	console.table(
		stats.map((row) => ({
			symbol: row.symbol,
			count: row._count._all,
			minDate: row._min.date?.toISOString().slice(0, 10) ?? "-",
			maxDate: row._max.date?.toISOString().slice(0, 10) ?? "-",
		})),
	);
}

main()
	.catch((err) => {
		console.error("IndexHistory check failed:", err);
		process.exitCode = 1;
	})
	.finally(async () => {
		await db.$disconnect();
	});
