"use server";

import { ActionResponse, Bond } from "../types";
import {
	calculateLiveBondValue,
	getBondDictionaries,
} from "../bond-calculations";
import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";

import { BOND_TEMPLATES } from "../constants";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { formatCurrency } from "@/lib/utils/format-currency";
import { notFound } from "next/navigation";
import { rebuildPortfolioHistory } from "@/lib/portfolio-replay";
import { saveXtbTransaction } from "./transactions";
import { syncPortfolioAssets } from "./asset-actions";
import { syncPortfolioAssetsInternal } from "@/app/lib/portfolio-sync";

function getBaseSeriesPrefix(ticker: string): keyof typeof BOND_TEMPLATES {
	return ticker
		.trim()
		.toUpperCase()
		.split("_")[0]
		.replace(/\d+$/, "") as keyof typeof BOND_TEMPLATES;
}

function getBondDurationMonths(ticker: string): number {
	const basePrefix = getBaseSeriesPrefix(ticker);
	const template = BOND_TEMPLATES[basePrefix];
	return template ? Math.round(template.duration * 12) : 120;
}

export async function getBonds(portfolioId?: string) {
	const session = await auth();
	if (!session?.user?.id) {
		throw new Error("Unauthorized");
	}

	if (!portfolioId) {
		return [];
	}

	const bonds = await db.asset.findMany({
		where: {
			category: "BONDS",
			portfolioId: portfolioId,
			portfolio: {
				userId: session.user.id,
			},
			OR: [
				{ ticker: { contains: "EDO" } },
				{ ticker: { contains: "DOR" } },
				{ ticker: { contains: "COI" } },
				{ ticker: { contains: "ROD" } },
				{ ticker: { contains: "OTS" } },
				{ ticker: { contains: "ROS" } },
				{ ticker: { contains: "ROR" } },
				{ ticker: { contains: "TOS" } },
			],
		},
		orderBy: {
			purchaseDate: "desc",
		},
	});

	return bonds;
}

export async function getBondsData(portfolioId: string) {
	const session = await auth();
	if (!session?.user?.id) return null;

	const [portfolio, rawBonds, rawInflation, rawConfigs] = await Promise.all([
		db.portfolio.findUnique({
			where: { id: portfolioId, userId: session.user.id },
			select: { name: true },
		}),
		getBonds(portfolioId),
		db.inflationRate.findMany(),
		db.bondSeriesConfig.findMany(),
	]);

	if (!portfolio) notFound();

	const inflationMap = rawInflation.reduce(
		(acc, item) => {
			acc[item.yearMonth] = item.value;
			return acc;
		},
		{} as Record<string, number>,
	);

	const configMap = rawConfigs.reduce(
		(acc, item) => {
			const safeCode = item.seriesCode.trim().toUpperCase();
			acc[safeCode] = {
				firstYearRate: item.firstYearRate,
				margin: item.margin,
			};
			return acc;
		},
		{} as Record<string, { firstYearRate: number; margin: number | null }>,
	);

	const hasDictionaries = Object.keys(inflationMap).length > 0;

	const bonds: Bond[] = rawBonds.map((b) => {
		const cleanTicker = b.ticker
			? b.ticker.split("_")[0].trim().toUpperCase()
			: "NIEZNANY";

		let effectiveInterestRate = configMap[cleanTicker]
			? configMap[cleanTicker].firstYearRate
			: (b.interestRate ?? 0);

		if (
			effectiveInterestRate === 0 &&
			Number(b.investedCapital) > 0 &&
			Number(b.currentValue) > Number(b.investedCapital)
		) {
			const now = new Date();
			const pDate = b.purchaseDate ? new Date(b.purchaseDate) : null;
			if (pDate) {
				const diffYears = Math.max(
					0.1,
					(now.getTime() - pDate.getTime()) / (1000 * 60 * 60 * 24 * 365.25),
				);
				effectiveInterestRate = Number(
					(
						((Number(b.currentValue) - Number(b.investedCapital)) /
							Number(b.investedCapital) /
							diffYears) *
						100
					).toFixed(2),
				);
			}
		}

		const calculated = calculateLiveBondValue(
			Number(b.investedCapital),
			effectiveInterestRate,
			b.purchaseDate,
			cleanTicker,
			inflationMap,
			configMap,
		);

		let finalValue = Number(b.currentValue);
		if (hasDictionaries && calculated.value > Number(b.investedCapital)) {
			finalValue = calculated.value;
		}

		return {
			id: b.id,
			ticker: cleanTicker,
			name: b.name,
			purchaseDate:
				b.purchaseDate instanceof Date
					? b.purchaseDate.toISOString()
					: String(b.purchaseDate),
			maturityDate: b.maturityDate
				? b.maturityDate instanceof Date
					? b.maturityDate.toISOString()
					: String(b.maturityDate)
				: null,
			investedCapital: Number(b.investedCapital) ?? 0,
			currentValue: finalValue,
			interestRate: effectiveInterestRate,
			quantity: b.quantity ?? 0,
			currentPeriodRate:
				hasDictionaries && calculated.currentRate
					? calculated.currentRate
					: effectiveInterestRate,
			hasGlobalConfig: !!configMap[cleanTicker],
		} as Bond & { currentPeriodRate?: number; hasGlobalConfig?: boolean };
	});

	const totals = bonds.reduce(
		(acc, bond) => {
			acc.totalInvested += bond.investedCapital;
			acc.currentValue += bond.currentValue;
			acc.weightedSum += (bond.interestRate ?? 0) * bond.investedCapital;
			return acc;
		},
		{ totalInvested: 0, currentValue: 0, weightedSum: 0 },
	);

	return {
		portfolioName: portfolio.name,
		bonds,
		stats: {
			totalInvested: formatCurrency(totals.totalInvested),
			currentValue: formatCurrency(totals.currentValue),
			profit: formatCurrency(totals.currentValue - totals.totalInvested),
			avgYield:
				totals.totalInvested > 0
					? (totals.weightedSum / totals.totalInvested).toFixed(2)
					: "0",
		},
	};
}

export async function deleteBond(id: string) {
	try {
		const bond = await db.asset.findUnique({
			where: { id },
		});

		if (!bond) return { success: false, message: "Nie znaleziono obligacji" };

		await db.$transaction([
			db.transactionHistory.create({
				data: {
					portfolioId: bond.portfolioId,
					assetName: bond.name || (bond.ticker ?? "NIE PODANO"),
					ticker: bond.ticker,
					type: "SELL",
					quantity: Math.abs(bond.quantity),
					executedValue: Math.abs(bond.currentValue),
					executedAt: new Date(),
					category: "BONDS",
					rationale: "[ZAMKNIĘCIE POZYCJI] Usunięcie transzy z portfela",
					comment: "[ZAMKNIĘCIE POZYCJI] Usunięcie transzy z portfela",
				},
			}),
			db.asset.delete({
				where: { id },
			}),
		]);

		await rebuildPortfolioHistory(bond.portfolioId);
		revalidateTag("snapshots", "max");
		revalidatePath("/bond-reports");
		revalidatePath("/dashboard");
		revalidatePath(`/dashboard/${bond.portfolioId}`);

		return {
			success: true,
			message: "Obligacja usunięta i zarchiwizowana w historii",
		};
	} catch (error) {
		console.error("Delete error:", error);
		return { success: false, message: "Nie udało się usunąć obligacji" };
	}
}

export const handleDeleteBond = async (id: string): Promise<ActionResponse> => {
	try {
		await deleteBond(id);
		return {
			success: true,
			id: id,
		};
	} catch (error) {
		console.error("Delete Error:", error);
		return {
			success: false,
			error: "Niestety nie udało się usunąć tej obligacji",
		};
	}
};

function getRateTypeByTicker(ticker: string): "VARIABLE" | "FIXED" {
	const basePrefix = getBaseSeriesPrefix(ticker);
	const type = BOND_TEMPLATES[basePrefix]?.rateType as
		| "FIXED"
		| "VARIABLE"
		| undefined;

	return type || "FIXED";
}

export async function getBondMaturityDate(
	purchaseDate: Date,
	ticker: string,
): Promise<Date> {
	const durationMonths = getBondDurationMonths(ticker);
	const maturity = new Date(purchaseDate);
	maturity.setUTCMonth(maturity.getUTCMonth() + durationMonths);
	return maturity;
}

export async function addBond(formData: FormData, portfolioId: string) {
	try {
		const rawTicker = (formData.get("ticker") as string).trim().toUpperCase();
		const purchaseDate = new Date(formData.get("purchaseDate") as string);
		const quantity = Number(formData.get("quantity")) || 1;
		const investedCapital = Number(formData.get("investedCapital"));
		const interestRate = Number(formData.get("interestRate")) || 0;
		const manualCurrentValueRaw = formData.get("manualCurrentValue");

		const rateType = getRateTypeByTicker(rawTicker);
		const maturityDate = await getBondMaturityDate(purchaseDate, rawTicker);

		const matMonth = String(maturityDate.getUTCMonth() + 1).padStart(2, "0");
		const matYear = String(maturityDate.getUTCFullYear()).slice(-2);
		const basePrefix = getBaseSeriesPrefix(rawTicker);
		const prettyTicker = /\d{4}$/.test(rawTicker)
			? rawTicker
			: `${basePrefix}${matMonth}${matYear}`;

		let name = formData.get("name") as string;
		if (!name || name === rawTicker) {
			name = `Obligacje ${prettyTicker}`;
		}

		const dateStr = purchaseDate.toISOString().split("T")[0];
		const dbTicker = `${prettyTicker}_${dateStr}`;
		const uniqueExternalId = `BOND_${prettyTicker}_${dateStr}`;

		let startingCurrentValue = investedCapital;

		if (manualCurrentValueRaw) {
			startingCurrentValue = Number(manualCurrentValueRaw);
		} else if (interestRate > 0) {
			const now = new Date();
			const diffYears = Math.max(
				0,
				(now.getTime() - purchaseDate.getTime()) /
					(1000 * 60 * 60 * 24 * 365.25),
			);
			const r = interestRate / 100;

			if (
				rateType === "FIXED" ||
				basePrefix === "OTS" ||
				basePrefix === "DOR"
			) {
				startingCurrentValue = investedCapital * (1 + r * diffYears);
			} else {
				startingCurrentValue = investedCapital * Math.pow(1 + r, diffYears);
			}
		}

		startingCurrentValue = Number(startingCurrentValue.toFixed(2));

		await db.$transaction(async (tx) => {
			await tx.asset.upsert({
				where: {
					portfolioId_ticker: { portfolioId, ticker: dbTicker },
				},
				update: {
					quantity: { increment: quantity },
					investedCapital: { increment: investedCapital },
					currentValue: { increment: startingCurrentValue },
				},
				create: {
					name,
					ticker: dbTicker,
					portfolioId,
					category: "BONDS",
					quantity,
					rateType,
					investedCapital,
					currentValue: startingCurrentValue,
					interestRate,
					purchaseDate,
					maturityDate,
				},
			});

			const existingTx = await tx.transactionHistory.findUnique({
				where: {
					portfolioId_externalId: { portfolioId, externalId: uniqueExternalId },
				},
			});

			if (existingTx) {
				await tx.transactionHistory.update({
					where: { id: existingTx.id },
					data: {
						quantity: { increment: quantity },
						executedValue: { increment: investedCapital },
					},
				});
			} else {
				await tx.transactionHistory.create({
					data: {
						portfolioId,
						externalId: uniqueExternalId,
						assetName: name,
						ticker: dbTicker,
						quantity,
						executedValue: investedCapital,
						executedAt: purchaseDate,
						category: "BONDS",
						type: "BUY",
						rationale: "Zakup nowej serii obligacji (ręczny)",
					},
				});
			}
		});

		await rebuildPortfolioHistory(portfolioId);
		revalidateTag("snapshots", "max");
		revalidatePath(`/bond-reports/${portfolioId}`);
		revalidatePath(`/dashboard/${portfolioId}`);
		revalidatePath("/dashboard");
		revalidatePath("/bond-reports");

		return { success: true };
	} catch (error) {
		console.error("Prisma DB Error during addBond:", error);
		return {
			success: false,
			error: "Nie udało się zapisać obligacji w bazie.",
		};
	}
}

export async function updateBondValue(id: string, newValue: number) {
	try {
		const bond = await db.asset.findUnique({ where: { id } });
		if (!bond) throw new Error("Bond not found");

		const valueDelta = newValue - bond.currentValue;

		await db.$transaction([
			db.asset.update({
				where: { id },
				data: { currentValue: newValue },
			}),
			db.transactionHistory.create({
				data: {
					portfolioId: bond.portfolioId,
					type: "UPDATE",
					assetName: bond.name,
					ticker: bond.ticker,
					quantity: 0,
					executedValue: valueDelta,
					category: "BONDS",
					rationale: `Ręczna korekta wyceny: ${newValue} PLN`,
				},
			}),
		]);

		await rebuildPortfolioHistory(bond.portfolioId);
		revalidateTag("snapshots", "max");
		revalidatePath("/bond-reports");
		revalidatePath("/dashboard");
		revalidatePath(`/dashboard/${bond.portfolioId}`);
		return { success: true };
	} catch (error) {
		console.error(error);
		return { success: false, error: "Błąd aktualizacji kwoty PLN" };
	}
}

export async function updateBondInterestRate(id: string, newRate: number) {
	try {
		const bond = await db.asset.findUnique({ where: { id } });
		if (!bond) throw new Error("Bond not found");

		const purchaseDate = new Date(bond.purchaseDate!);
		const now = new Date();

		const diffYears = Math.max(
			0,
			(now.getTime() - purchaseDate.getTime()) / (1000 * 60 * 60 * 24 * 365.25),
		);

		const basePrefix = getBaseSeriesPrefix(bond.ticker || "");
		const capital = bond.investedCapital ?? 0;

		let simulatedValue = capital;
		const r = newRate / 100;

		if (
			bond.rateType === "FIXED" ||
			basePrefix === "OTS" ||
			basePrefix === "DOR"
		) {
			simulatedValue = capital * (1 + r * diffYears);
		} else {
			simulatedValue = capital * Math.pow(1 + r, diffYears);
		}

		const finalValue =
			newRate === 0 ? bond.currentValue : Number(simulatedValue.toFixed(2));

		const valueDelta = finalValue - bond.currentValue;

		await db.$transaction([
			db.asset.update({
				where: { id },
				data: {
					interestRate: newRate,
					currentValue: finalValue,
				},
			}),
			db.transactionHistory.create({
				data: {
					type: "UPDATE",
					assetName: bond.name,
					ticker: bond.ticker,
					executedValue: valueDelta,
					quantity: 0,
					portfolioId: bond.portfolioId,
					category: bond.category,
					rationale: `Korekta: ${newRate}% (Nowa wycena: ${finalValue} PLN)`,
				},
			}),
		]);

		await rebuildPortfolioHistory(bond.portfolioId);
		revalidateTag("snapshots", "max");
		revalidatePath("/bond-reports");
		revalidatePath("/dashboard");
		revalidatePath(`/dashboard/${bond.portfolioId}`);
		return { success: true };
	} catch (error) {
		console.error("🔥 Błąd w updateBondInterestRate:", error);
		return { success: false, error: "Błąd aktualizacji stopy procentowej." };
	}
}

export async function sellBondAction(formData: FormData) {
	const bondId = formData.get("bondId") as string;
	const quantityToSell = Number(formData.get("quantity"));
	const totalSellValue = Number(formData.get("sellPrice"));
	const targetPortfolioId = formData.get("targetPortfolioId") as string;
	const note = (formData.get("note") as string) || "";
	const executedAt =
		new Date(formData.get("executedAt") as string) || new Date();

	try {
		const bond = await db.asset.findUnique({ where: { id: bondId } });
		if (!bond || bond.quantity < quantityToSell) {
			return {
				success: false,
				error: "Niewystarczająca ilość jednostek obligacji.",
			};
		}

		const ratio = quantityToSell / bond.quantity;
		const capitalReduction = bond.investedCapital * ratio;
		const realizedProfit = totalSellValue - capitalReduction;
		const isFullSale = bond.quantity === quantityToSell;

		await db.$transaction(async (tx) => {
			if (isFullSale) {
				await tx.asset.delete({ where: { id: bondId } });
			} else {
				await tx.asset.update({
					where: { id: bondId },
					data: {
						quantity: { decrement: quantityToSell },
						investedCapital: { decrement: capitalReduction },
						currentValue: { decrement: bond.currentValue * ratio },
					},
				});
			}

			await tx.transactionHistory.create({
				data: {
					type: "SELL",
					portfolioId: bond.portfolioId,
					assetName: bond.name,
					ticker: bond.ticker,
					quantity: -quantityToSell,
					executedValue: totalSellValue,
					category: "BONDS",
					executedAt,
					rationale:
						note ||
						`Sprzedaż: ${quantityToSell} szt. Zysk: +${realizedProfit.toFixed(2)} PLN`,
				},
			});

			if (targetPortfolioId && targetPortfolioId !== "none") {
				const existingCash = await tx.asset.findFirst({
					where: { portfolioId: targetPortfolioId, ticker: "CASH" },
				});

				if (existingCash) {
					await tx.asset.update({
						where: { id: existingCash.id },
						data: {
							quantity: { increment: totalSellValue },
							currentValue: { increment: totalSellValue },
							investedCapital: { increment: totalSellValue },
						},
					});
				} else {
					await tx.asset.create({
						data: {
							portfolioId: targetPortfolioId,
							name: "Gotówka",
							ticker: "CASH",
							category: "CASH",
							quantity: totalSellValue,
							currentValue: totalSellValue,
							investedCapital: totalSellValue,
							purchaseDate: executedAt,
						},
					});
				}

				await tx.transactionHistory.create({
					data: {
						type: "BUY",
						portfolioId: targetPortfolioId,
						assetName: "Gotówka",
						ticker: "CASH",
						quantity: totalSellValue,
						executedValue: totalSellValue,
						category: "CASH",
						executedAt,
						rationale: `Wpływ ze sprzedaży obligacji ${bond.name}`,
					},
				});
			}
		});

		const portfoliosToRebuild = new Set<string>([bond.portfolioId]);
		if (targetPortfolioId && targetPortfolioId !== "none") {
			portfoliosToRebuild.add(targetPortfolioId);
		}
		await Promise.all(
			Array.from(portfoliosToRebuild).map((id) => rebuildPortfolioHistory(id)),
		);

		revalidateTag("snapshots", "max");
		revalidatePath("/bond-reports");
		revalidatePath("/dashboard");
		revalidatePath(`/dashboard/${bond.portfolioId}`);
		return { success: true };
	} catch (error) {
		console.error("Błąd sprzedaży obligacji:", error);
		return { success: false, error: "Błąd serwera podczas sprzedaży." };
	}
}

export async function importBondsAction(
	portfolioId: string,
	aggregatedBonds: any[],
) {
	const session = await auth();
	if (!session?.user?.id) {
		return { success: false, error: "Błąd autoryzacji" };
	}

	try {
		const ownedPortfolio = await db.portfolio.findFirst({
			where: { id: portfolioId, userId: session.user.id },
			select: { id: true },
		});
		if (!ownedPortfolio) {
			return { success: false, error: "Brak dostępu do portfela." };
		}

		const entries = Array.isArray(aggregatedBonds)
			? aggregatedBonds
			: Object.values(aggregatedBonds);

		const normalizedEntries: Array<{
			cleanSeries: string;
			expiryDate: Date;
			purchaseDate: Date;
			uniqueTicker: string;
			legacyExpiryTicker: string;
			investedValue: number;
			quantity: number;
			currentValue: number;
			interestRate: number;
			assetName: string;
		}> = [];

		for (const bond of entries) {
			if (!bond?.ticker) continue;
			const cleanSeries = String(bond.ticker).trim().toUpperCase();
			const expiryDate = new Date(bond.expiryDate);
			if (Number.isNaN(expiryDate.getTime())) continue;

			const durationMonths = getBondDurationMonths(cleanSeries);
			const purchaseDate = new Date(expiryDate.getTime());
			const originalDay = purchaseDate.getUTCDate();
			purchaseDate.setUTCDate(1);
			purchaseDate.setUTCMonth(purchaseDate.getUTCMonth() - durationMonths);
			const lastDay = new Date(
				Date.UTC(
					purchaseDate.getUTCFullYear(),
					purchaseDate.getUTCMonth() + 1,
					0,
				),
			).getUTCDate();
			purchaseDate.setUTCDate(Math.min(originalDay, lastDay));
			purchaseDate.setUTCHours(0, 0, 0, 0);

			const purchaseDateStr = purchaseDate.toISOString().split("T")[0];
			const expiryDateStr = expiryDate.toISOString().split("T")[0];

			normalizedEntries.push({
				cleanSeries,
				expiryDate,
				purchaseDate,
				uniqueTicker: `${cleanSeries}_${purchaseDateStr}`,
				legacyExpiryTicker: `${cleanSeries}_${expiryDateStr}`,
				investedValue: Number(bond.investedValue) || 0,
				quantity: Number(bond.quantity) || 0,
				currentValue: Number(bond.currentValue) || 0,
				interestRate: Number(bond.interestRate) || 0,
				assetName: bond.assetName || `Obligacje ${cleanSeries}`,
			});
		}

		for (const bond of normalizedEntries) {
			try {
				await saveXtbTransaction(
					{
						date: bond.purchaseDate,
						ticker: bond.uniqueTicker,
						assetName: bond.assetName,
						amountPLN: bond.investedValue,
						quantity: bond.quantity,
						category: "BONDS",
						// Must be BUY so portfolio-replay builds historical BondLot from purchaseDate
						type: "BUY",
						uniqueKey: `BOND_${bond.uniqueTicker}_${portfolioId}`,
						exchangeRate: 1,
						comment: `Automatyczny import: Nominał ${bond.investedValue}`,
					},
					portfolioId,
				);
			} catch (err) {
				if (
					err instanceof Error &&
					err.message.includes("została już zaimportowana")
				) {
					continue;
				}
				throw err;
			}
		}

		await syncPortfolioAssetsInternal(portfolioId);

		const { inflationMap, configMap } = await getBondDictionaries();

		for (const bond of normalizedEntries) {
			// Match exact tranche ticker (with fallback only for previously imported expiryDate tickers)
			const asset = await db.asset.findFirst({
				where: {
					portfolioId,
					OR: [
						{ ticker: bond.uniqueTicker },
						{ ticker: bond.legacyExpiryTicker },
					],
				},
			});

			if (asset) {
				const baseSeries = bond.cleanSeries.replace(/\d+$/, "");
				const seriesConfig =
					configMap[bond.cleanSeries] ?? configMap[baseSeries];

				let rate = bond.interestRate;
				if (!rate && seriesConfig?.firstYearRate) {
					rate = seriesConfig.firstYearRate;
				}
				if (
					!rate &&
					bond.currentValue > 0 &&
					bond.investedValue > 0 &&
					bond.currentValue > bond.investedValue
				) {
					const now = new Date();
					const pDate = asset.purchaseDate
						? new Date(asset.purchaseDate)
						: new Date();
					const diffYears = Math.max(
						0.1,
						(now.getTime() - pDate.getTime()) / (1000 * 60 * 60 * 24 * 365.25),
					);
					rate = Number(
						(
							((bond.currentValue - bond.investedValue) /
								bond.investedValue /
								diffYears) *
							100
						).toFixed(2),
					);
				}

				await db.asset.update({
					where: { id: asset.id },
					data: {
						currentValue: bond.currentValue || asset.currentValue,
						interestRate: rate > 0 ? rate : asset.interestRate,
						maturityDate: bond.expiryDate,
					},
				});
			}
		}

		// Align Asset.currentValue for all bond series (including fixed-rate TOS/OTS)
		const importedBonds = await db.asset.findMany({
			where: { portfolioId, category: "BONDS" },
		});
		if (importedBonds.length > 0) {
			await Promise.all(
				importedBonds.map((b) => {
					const series = b.ticker
						? b.ticker.split("_")[0].trim().toUpperCase()
						: "UNKNOWN";
					const live = calculateLiveBondValue(
						Number(b.investedCapital),
						b.interestRate ?? 0,
						b.purchaseDate,
						series,
						inflationMap,
						configMap,
					);
					return db.asset.update({
						where: { id: b.id },
						data: {
							currentValue: live.value > 0 ? live.value : b.currentValue,
						},
					});
				}),
			);
		}

		await rebuildPortfolioHistory(portfolioId);

		revalidateTag("snapshots", "max");
		revalidatePath("/bond-reports");
		revalidatePath("/dashboard");
		revalidatePath(`/dashboard/${portfolioId}`);
		revalidatePath("/", "layout");

		return { success: true };
	} catch (error) {
		console.error("Import Error:", error);
		return { success: false, error: "Błąd podczas zapisu w bazie danych" };
	}
}
export async function updateImportedBondSpecs(
	portfolioId: string,
	ticker: string,
	currentValue: number,
	interestRate: number,
) {
	try {
		const cleanTicker = ticker.split("_")[0].trim().toUpperCase();

		const existingAsset = await db.asset.findFirst({
			where: {
				portfolioId,
				OR: [{ ticker: ticker }, { ticker: { startsWith: cleanTicker } }],
			},
		});

		let calculatedRate = interestRate;

		if ((!calculatedRate || calculatedRate === 0) && existingAsset) {
			const capital = Number(existingAsset.investedCapital) || 0;
			const pDate = existingAsset.purchaseDate
				? new Date(existingAsset.purchaseDate)
				: null;
			if (capital > 0 && currentValue > capital && pDate) {
				const now = new Date();
				const diffYears = Math.max(
					0.1,
					(now.getTime() - pDate.getTime()) / (1000 * 60 * 60 * 24 * 365.25),
				);
				const totalGainPct = (currentValue - capital) / capital;
				calculatedRate = Number(((totalGainPct / diffYears) * 100).toFixed(2));
			}
		}

		if (existingAsset) {
			await db.asset.update({
				where: { id: existingAsset.id },
				data: {
					currentValue:
						currentValue > 0 ? currentValue : existingAsset.currentValue,
					interestRate:
						calculatedRate > 0 ? calculatedRate : existingAsset.interestRate,
				},
			});
		} else {
			await db.asset.updateMany({
				where: {
					portfolioId,
					ticker: { contains: cleanTicker },
				},
				data: {
					currentValue,
					interestRate: calculatedRate,
				},
			});
		}

		await rebuildPortfolioHistory(portfolioId);
		revalidateTag("snapshots", "max");
		revalidatePath("/dashboard");
		revalidatePath(`/dashboard/${portfolioId}`);

		return { success: true };
	} catch (error) {
		console.error("Failed to update imported bond specs:", error);
		return { success: false, error };
	}
}

const getCachedBondDictionaries = unstable_cache(
	async () => {
		return getBondDictionaries();
	},
	["bond-dictionaries"],
	{
		revalidate: 86400,
		tags: ["inflation"],
	},
);

export async function syncBondsWithMarket(portfolioId: string) {
	try {
		const bonds = await db.asset.findMany({
			where: { portfolioId, category: "BONDS" },
			select: {
				id: true,
				ticker: true,
				investedCapital: true,
				interestRate: true,
				purchaseDate: true,
				currentValue: true,
				updatedAt: true,
			},
		});

		if (bonds.length === 0) return;

		const startOfToday = new Date();
		startOfToday.setHours(0, 0, 0, 0);

		const allSyncedToday = bonds.every((b) => b.updatedAt >= startOfToday);
		if (allSyncedToday) return;

		const { inflationMap, configMap } = await getCachedBondDictionaries();

		if (Object.keys(inflationMap).length === 0) {
			console.warn(
				"Brak słowników inflacji GUS. Pomijam sztuczne przeliczanie wycen.",
			);
			return;
		}

		const updates: Promise<unknown>[] = [];

		for (const bond of bonds) {
			const cleanTicker = bond.ticker
				? bond.ticker.split("_")[0].trim().toUpperCase()
				: "UNKNOWN";

			const calculated = calculateLiveBondValue(
				Number(bond.investedCapital),
				bond.interestRate ?? 0,
				bond.purchaseDate,
				cleanTicker,
				inflationMap,
				configMap,
			);

			const valueDelta = calculated.value - Number(bond.currentValue);

			if (valueDelta > 0.01 || valueDelta < -0.01) {
				updates.push(
					db.asset.update({
						where: { id: bond.id },
						data: { currentValue: calculated.value },
					}),
				);
			}
		}

		if (updates.length > 0) {
			await Promise.all(updates);
		}
	} catch (error) {
		console.error("Error syncing bonds:", error);
	}
}
