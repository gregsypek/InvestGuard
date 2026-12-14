"use server";

import { revalidatePath, revalidateTag } from "next/cache";

import { BOND_DURATIONS } from "../constants";
import type { Category } from "@prisma/client";
import { PlannerSchema } from "@/lib/validations/planner";
import { db } from "@/lib/db";
import { rebuildPortfolioHistory } from "@/lib/portfolio-replay";
import { z } from "zod";

/**
 * EN: Durations for bonds in years to calculate maturity date
 * UI: Czas trwania obligacji w latach do obliczenia daty wykupu
 */

export async function createInvestmentPlan(
	values: z.infer<typeof PlannerSchema>,
) {
	const validatedFields = PlannerSchema.safeParse(values);
	if (!validatedFields.success)
		throw new Error("Nieprawidłowe dane formularza");

	const {
		name,
		ticker,
		value,
		plannedDate,
		portfolioId,
		category,
		rationale,
		isRecurring,
		conviction,
	} = validatedFields.data;

	try {
		await db.investmentPlan.create({
			data: {
				name: name || "",
				ticker,
				value,
				plannedDate,
				portfolioId,
				targetCategory: category as Category,
				rationale,
				isRecurring,
				conviction,
			},
		});
		revalidatePath("/planner");
		return { success: true };
	} catch (error) {
		console.error("Błąd tworzenia planu:", error);
		return { success: false, error: "Błąd zapisu" };
	}
}

// Funkcja pomocnicza do obliczania narosłych odsetek
function calculateAccruedValue(
	principal: number,
	rate: number,
	purchaseDate: Date,
) {
	const now = new Date();
	const diffTime = now.getTime() - purchaseDate.getTime();
	if (diffTime <= 0) return principal;

	const yearsPassed = diffTime / (1000 * 60 * 60 * 24 * 365.25);
	return principal * (1 + (rate / 100) * yearsPassed);
}

/**
 * EN: Execute a plan, creating an asset and potentially withdrawing cash
 * UI: Realizacja planu - tworzenie aktywa i opcjonalne pobranie gotówki
 */
export async function executePlan(
	planId: string,
	finalValue: number,
	purchasePrice: number,
	isBooked: boolean,
	sourcePortfolioId?: string,
	executionNote?: string,
	finalNameParam?: string,
	purchaseDate?: string,
	interestRate?: number,
	finalTickerParam?: string,
	originalCurrencyParam: string = "PLN",
	exchangeRateParam: number = 1,
) {
	try {
		const txResult = await db.$transaction(
			async (tx) => {
				const plan = await tx.investmentPlan.findUnique({
					where: { id: planId },
					include: { portfolio: true },
				});

				if (!plan) throw new Error("Plan nie znaleziony");

				const targetCategory = (plan.targetCategory as Category) || "CASH";
				const isBond = targetCategory === "BONDS";
				const isCash = targetCategory === "CASH";

				const effectivePrice = isCash ? 1 : purchasePrice || 1;
				const calculatedQuantity =
					finalValue / (effectivePrice * exchangeRateParam);

				const executionDate = purchaseDate
					? new Date(purchaseDate)
					: new Date();
				const purchaseDateStr = executionDate.toISOString().split("T")[0];

				// 1. Unified bond naming (aligned with XTB/PKO BP imports)
				const currentTicker = finalTickerParam || plan.ticker || "CASH";
				const cleanBondName = finalNameParam?.replace("Obligacje ", "").trim();

				const resolvedTicker =
					isBond && cleanBondName
						? `${cleanBondName}_${purchaseDateStr}`
						: currentTicker;

				if (!resolvedTicker && !isCash) {
					throw new Error(
						"Musisz podać Ticker podczas zatwierdzania realizacji.",
					);
				}

				const resolvedName =
					isBond && cleanBondName
						? `Obligacje ${cleanBondName}`
						: finalNameParam || plan.name || resolvedTicker;

				// 2. Asset lookup (including bonds to catch duplicates)
				const existingAsset = await tx.asset.findFirst({
					where: {
						portfolioId: plan.portfolioId,
						ticker: { equals: resolvedTicker, mode: "insensitive" },
					},
				});

				// 3. Hard block duplicate bond entries
				if (isBond && existingAsset) {
					throw new Error(
						"Ta obligacja z tą datą zakupu jest już w portfelu (np. z importu XTB). Kliknij 'Zamknij bez księgowania'.",
					);
				}

				// 4. Bond maturity & initial valuation logic
				const baseTickerForDuration = currentTicker
					? currentTicker.split("_")[0].replace(/\d+$/, "").toUpperCase()
					: "";
				const rate = interestRate || 0;
				const initialCurrentValue = isBond
					? calculateAccruedValue(finalValue, rate, executionDate)
					: finalValue;

				let maturityDate = null;
				if (isBond && baseTickerForDuration) {
					const duration = BOND_DURATIONS[baseTickerForDuration] || 0;
					if (duration > 0) {
						maturityDate = new Date(executionDate);
						if (duration < 1) {
							maturityDate.setMonth(maturityDate.getMonth() + 3);
						} else {
							maturityDate.setFullYear(
								maturityDate.getFullYear() + Math.floor(duration),
							);
						}
					}
				}
				const transactionType = isCash ? "DEPOSIT" : "BUY";

				// 5. Cash deduction from source portfolio (if booked)
				if (isBooked && sourcePortfolioId) {
					const sourceCash = await tx.asset.findFirst({
						where: { portfolioId: sourcePortfolioId, ticker: "CASH" },
					});

					if (!sourceCash || sourceCash.currentValue < finalValue) {
						throw new Error("Niewystarczająca gotówka w portfelu źródłowym.");
					}

					await tx.asset.update({
						where: { id: sourceCash.id },
						data: {
							quantity: { decrement: finalValue },
							investedCapital: { decrement: finalValue },
							currentValue: { decrement: finalValue },
						},
					});

					await tx.transactionHistory.create({
						data: {
							type: "SELL",
							portfolioId: sourcePortfolioId,
							assetName: sourceCash.name,
							ticker: sourceCash.ticker,
							quantity: -finalValue,
							executedValue: finalValue,
							originalPrice: 1,
							originalCurrency: "PLN",
							exchangeRate: 1,
							category: "CASH",
							executedAt: executionDate,
							rationale: `Transfer środków na: ${resolvedName}`,
						},
					});
				}

				// 6. Create or increment target Asset
				if (existingAsset) {
					await tx.asset.update({
						where: { id: existingAsset.id },
						data: {
							quantity: { increment: calculatedQuantity },
							investedCapital: { increment: finalValue },
							currentValue: { increment: finalValue },
						},
					});
				} else {
					await tx.asset.create({
						data: {
							name: resolvedName,
							ticker: resolvedTicker,
							category: targetCategory,
							quantity: calculatedQuantity,
							investedCapital: finalValue,
							currentValue: initialCurrentValue,
							portfolioId: plan.portfolioId,
							purchaseDate: executionDate,
							maturityDate: maturityDate,
							nominalValue: isBond ? 100 : 0,
							interestRate: Number(interestRate) || 0,
							targetPercentage: 0,
							conviction: plan.conviction,
							rationale: plan.rationale,
						},
					});
				}

				// 7. Record TransactionHistory with deterministic externalId
				const uniqueExternalId = isBond
					? `BOND_${resolvedTicker}`
					: `PLAN_${resolvedTicker}_${executionDate.getTime()}_${calculatedQuantity}`;

				await tx.transactionHistory.create({
					data: {
						type: transactionType,
						portfolioId: plan.portfolioId,
						assetName: resolvedName,
						ticker: resolvedTicker,
						quantity: calculatedQuantity,
						executedValue: finalValue,
						originalPrice: purchasePrice,
						originalCurrency: originalCurrencyParam,
						exchangeRate: exchangeRateParam,
						category: targetCategory,
						executedAt: executionDate,
						rationale: executionNote || plan.rationale || "Realizacja planu",
						externalId: uniqueExternalId,
					},
				});

				// 8. Handle partial execution, recurring schedule, and plan cleanup
				const remainingValue = plan.value - finalValue;

				if (remainingValue > 0) {
					await tx.investmentPlan.update({
						where: { id: planId },
						data: {
							value: remainingValue,
							originalValue: plan.originalValue ?? plan.value,
						},
					});
				} else {
					if (plan.isRecurring) {
						await tx.investmentPlan.create({
							data: {
								name: plan.name,
								ticker: plan.ticker,
								value: plan.originalValue ?? plan.value,
								plannedDate: getNextMonth(plan.plannedDate),
								targetCategory: plan.targetCategory,
								portfolioId: plan.portfolioId,
								isRecurring: true,
								rationale: plan.rationale,
								conviction: plan.conviction,
							},
						});
					}
					await tx.investmentPlan.delete({ where: { id: planId } });
				}

				return {
					portfolioId: plan.portfolioId,
					sourcePortfolioId:
						isBooked && sourcePortfolioId ? sourcePortfolioId : null,
				};
			},
			{
				maxWait: 10000,
				timeout: 30000,
			},
		);

		// Rebuild daily snapshots & TWR index after transaction commits
		const portfoliosToRebuild = new Set<string>([txResult.portfolioId]);
		if (txResult.sourcePortfolioId) {
			portfoliosToRebuild.add(txResult.sourcePortfolioId);
		}

		await Promise.all(
			Array.from(portfoliosToRebuild).map((id) => rebuildPortfolioHistory(id)),
		);

		revalidateTag("snapshots", "max");
		revalidatePath("/planner");
		revalidatePath("/dashboard");
		revalidatePath(`/dashboard/${txResult.portfolioId}`);
		if (txResult.sourcePortfolioId) {
			revalidatePath(`/dashboard/${txResult.sourcePortfolioId}`);
		}
		revalidatePath("/", "layout");

		return { success: true };
	} catch (error: any) {
		console.error("Execute Plan Error:", error);

		if (error.code === "P2002") {
			return {
				success: false,
				error:
					"Ta transakcja (ten sam walor i data) jest już zaksięgowana w portfelu. Zamknij plan bez księgowania.",
			};
		}

		return { success: false, error: error.message || "Błąd bazy danych" };
	}
}

export async function deleteInvestmentPlan(id: string) {
	try {
		await db.investmentPlan.delete({ where: { id } });
		revalidatePath("/planner");
		return { success: true };
	} catch (error) {
		console.error("Delete Plan Error:", error);
		return { success: false, error: "Błąd usuwania planu" };
	}
}

function getNextMonth(dateStr: string): string {
	const parts = dateStr.split("-");
	const year = parseInt(parts[0]);
	const month = parseInt(parts[1]);

	const date = new Date(year, month - 1);
	date.setMonth(date.getMonth() + 1);

	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export async function closePlanWithoutExecution(planId: string) {
	try {
		return await db.$transaction(
			async (tx) => {
				const plan = await tx.investmentPlan.findUnique({
					where: { id: planId },
				});

				if (!plan) throw new Error("Plan nie znaleziony");

				if (plan.isRecurring) {
					await tx.investmentPlan.create({
						data: {
							name: plan.name,
							ticker: plan.ticker,
							value: plan.value,
							plannedDate: getNextMonth(plan.plannedDate),
							targetCategory: plan.targetCategory,
							portfolioId: plan.portfolioId,
							isRecurring: true,
							rationale: plan.rationale,
							conviction: plan.conviction,
						},
					});
				}

				await tx.investmentPlan.delete({ where: { id: planId } });

				return { success: true };
			},
			{
				maxWait: 10000,
				timeout: 30000,
			},
		);
	} catch (error: any) {
		console.error("Close Plan Error:", error);
		return { success: false, error: error.message || "Błąd bazy danych" };
	}
}
