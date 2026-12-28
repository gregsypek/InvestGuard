"use server";

import { revalidatePath, revalidateTag } from "next/cache";

import { BOND_DURATIONS } from "../constants";
import type { Category } from "@prisma/client";
import { PlannerSchema } from "@/lib/validations/planner";
import { db } from "@/lib/db";
import { isValidBondAmount } from "../utils";
import { rebuildPortfolioHistory } from "@/lib/portfolio-replay";
import { z } from "zod";

/**
 * EN: Create a new investment plan
 * UI: Tworzenie nowego planu inwestycyjnego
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

// Helper function to estimate simple accrued bond interest since purchase date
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
	convictionParam?: number,
) {
	try {
		if (!Number.isFinite(finalValue) || finalValue <= 0) {
			throw new Error("Kwota zakupu musi być większa od zera.");
		}
		if (!Number.isFinite(exchangeRateParam) || exchangeRateParam <= 0) {
			throw new Error("Kurs wymiany waluty musi być większy od zera.");
		}
		if (isBooked && !sourcePortfolioId) {
			throw new Error(
				"Wybierz portfel źródłowy dla automatycznego księgowania.",
			);
		}

		const executionDate = purchaseDate ? new Date(purchaseDate) : new Date();
		if (Number.isNaN(executionDate.getTime())) {
			throw new Error("Nieprawidłowa data zakupu.");
		}
		const purchaseDateStr = executionDate.toISOString().split("T")[0];

		const parsedConviction =
			typeof convictionParam === "number" && Number.isFinite(convictionParam)
				? Math.min(100, Math.max(1, Math.round(convictionParam)))
				: undefined;
		const hasConvictionOverride = parsedConviction !== undefined;

		const rate =
			typeof interestRate === "number" && Number.isFinite(interestRate)
				? interestRate
				: 0;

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

				if (!isCash && (!Number.isFinite(purchasePrice) || purchasePrice < 0)) {
					throw new Error("Cena zakupu nie może być ujemna.");
				}

				const effectivePrice = isCash
					? 1
					: purchasePrice > 0
						? purchasePrice
						: isBond
							? 100
							: 1;

				if (isBond && !isValidBondAmount(finalValue, effectivePrice)) {
					throw new Error(
						`Kwota obligacji musi być wielokrotnością ${effectivePrice} PLN.`,
					);
				}

				const calculatedQuantity =
					finalValue / (effectivePrice * exchangeRateParam);

				// 1. Unified bond naming (aligned with XTB/PKO BP imports)
				const rawTicker = finalTickerParam?.trim() || plan.ticker?.trim() || "";
				const currentTicker = rawTicker || (isCash ? "CASH" : "");
				const cleanBondName = finalNameParam
					?.replace(/^Obligacje\s+/i, "")
					.trim();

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
						: finalNameParam?.trim() || plan.name || resolvedTicker;

				const resolvedConviction = parsedConviction ?? plan.conviction;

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
				const initialCurrentValue = isBond
					? calculateAccruedValue(finalValue, rate, executionDate)
					: finalValue;

				let maturityDate: Date | null = null;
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
							...(hasConvictionOverride
								? { conviction: parsedConviction }
								: {}),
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
							maturityDate,
							nominalValue: isBond ? 100 : 0,
							interestRate: rate,
							targetPercentage: 0,
							conviction: resolvedConviction,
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
						originalPrice: effectivePrice,
						originalCurrency: originalCurrencyParam,
						exchangeRate: exchangeRateParam,
						category: targetCategory,
						executedAt: executionDate,
						rationale: executionNote || plan.rationale || "Realizacja planu",
						externalId: uniqueExternalId,
					},
				});

				// 8. Handle partial execution (rounded to grosze), recurring schedule, and cleanup
				const remainingValue =
					Math.round((plan.value - finalValue) * 100) / 100;

				if (remainingValue >= 0.01) {
					await tx.investmentPlan.update({
						where: { id: planId },
						data: {
							value: remainingValue,
							originalValue: plan.originalValue ?? plan.value,
							...(hasConvictionOverride
								? { conviction: parsedConviction }
								: {}),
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
								conviction: resolvedConviction,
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
	} catch (error: unknown) {
		console.error("Execute Plan Error:", error);

		const err = error as { code?: string; message?: string };
		if (err.code === "P2002") {
			return {
				success: false,
				error:
					"Ta transakcja (ten sam walor i data) jest już zaksięgowana w portfelu. Zamknij plan bez księgowania.",
			};
		}

		return { success: false, error: err.message || "Błąd bazy danych" };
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
	const year = parseInt(parts[0], 10);
	const month = parseInt(parts[1], 10);

	if (!Number.isFinite(year) || !Number.isFinite(month)) {
		const now = new Date();
		const fallback = new Date(now.getFullYear(), now.getMonth() + 1, 1);
		return `${fallback.getFullYear()}-${String(fallback.getMonth() + 1).padStart(2, "0")}`;
	}

	const date = new Date(year, month - 1, 1);
	date.setMonth(date.getMonth() + 1);

	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export async function closePlanWithoutExecution(planId: string) {
	try {
		await db.$transaction(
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
			},
			{
				maxWait: 10000,
				timeout: 30000,
			},
		);

		revalidatePath("/planner");
		return { success: true };
	} catch (error: unknown) {
		console.error("Close Plan Error:", error);
		const err = error as { message?: string };
		return { success: false, error: err.message || "Błąd bazy danych" };
	}
}
