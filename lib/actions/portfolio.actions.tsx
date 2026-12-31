"use server";

import {
	ALLOWED_PORTFOLIO_THEME_SET,
	RESERVED_CONSOLIDATED_THEME,
} from "@/app/lib/portfolio-themes";
import { PortfolioFormValues, PortfolioSchema } from "../validations/portfolio";

import { Category } from "@prisma/client";
import { PORTFOLIO_STRATEGY_MAP } from "../constants";
import { auth } from "@/auth";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { syncUserAlerts } from "../notifications/alert-engine";

export async function createPortfolio(values: PortfolioFormValues) {
	const session = await auth();
	if (!session?.user?.id) return { success: false, error: "Błąd autoryzacji" };

	const validatedFields = PortfolioSchema.safeParse(values);

	if (!validatedFields.success) {
		return { error: "Invalid data format" };
	}

	const { isDefault, ...portfolioData } = validatedFields.data;

	// Safe read works whether or not colorTheme is declared in PortfolioSchema
	const requestedTheme = (portfolioData as { colorTheme?: string }).colorTheme;
	if (
		requestedTheme !== undefined &&
		!ALLOWED_PORTFOLIO_THEME_SET.has(requestedTheme)
	) {
		return {
			error:
				requestedTheme === RESERVED_CONSOLIDATED_THEME
					? "Ten kolor jest zarezerwowany dla widoku skonsolidowanego."
					: "Wybrano nieprawidłowy motyw kolorystyczny.",
		};
	}

	try {
		const newPortfolio = await db.portfolio.create({
			data: {
				...portfolioData,
				description: portfolioData.description || null,
				goal: portfolioData.goal ?? null,
				user: {
					connect: {
						id: session.user.id,
					},
				},
			},
		});

		if (isDefault) {
			await db.user.update({
				where: { id: session.user.id },
				data: { defaultPortfolioId: newPortfolio.id },
			});
		}

		revalidatePath("/portfolios");
		revalidatePath("/", "layout");

		return {
			success: true,
			id: newPortfolio.id,
		};
	} catch (error) {
		console.error("Prisma Create Error:", error);
		return { error: "Database connection error during creation" };
	}
}

export async function updatePortfolio(id: string, values: PortfolioFormValues) {
	const session = await auth();
	if (!session?.user?.id) {
		return { error: "Błąd autoryzacji" };
	}

	const validatedFields = PortfolioSchema.safeParse(values);

	if (!validatedFields.success) {
		return { error: "Invalid data format" };
	}

	const { isDefault, ...portfolioData } = validatedFields.data;

	const requestedTheme = (portfolioData as { colorTheme?: string }).colorTheme;
	if (
		requestedTheme !== undefined &&
		!ALLOWED_PORTFOLIO_THEME_SET.has(requestedTheme)
	) {
		return {
			error:
				requestedTheme === RESERVED_CONSOLIDATED_THEME
					? "Ten kolor jest zarezerwowany dla widoku skonsolidowanego."
					: "Wybrano nieprawidłowy motyw kolorystyczny.",
		};
	}

	try {
		// Enforce ownership on update to prevent modifying another user's portfolio
		const updated = await db.portfolio.updateMany({
			where: { id, userId: session.user.id },
			data: {
				...portfolioData,
				description: portfolioData.description || null,
				goal: portfolioData.goal ?? null,
			},
		});

		if (updated.count === 0) {
			return { error: "Portfolio not found or unauthorized" };
		}

		if (isDefault) {
			await db.user.update({
				where: { id: session.user.id },
				data: { defaultPortfolioId: id },
			});
		}

		revalidatePath("/portfolios");
		try {
			await syncUserAlerts(session.user.id);
		} catch (alertError) {
			console.error("Alert sync failed:", alertError);
		}
		revalidatePath("/dashboard");
		revalidatePath("/", "layout");

		return { success: true };
	} catch (error) {
		console.error("Prisma Update Error:", error);
		return { error: "Database connection error during update" };
	}
}

export async function updatePortfolioThemes(
	themes: { id: string; colorTheme: string }[],
) {
	const session = await auth();
	if (!session?.user?.id) {
		return { success: false, error: "Brak autoryzacji." };
	}

	if (!Array.isArray(themes) || themes.length === 0) {
		return { success: false, error: "Brak zmian do zapisania." };
	}

	for (const theme of themes) {
		if (!theme.id || typeof theme.colorTheme !== "string") {
			return { success: false, error: "Nieprawidłowe dane motywu." };
		}
		if (theme.colorTheme === RESERVED_CONSOLIDATED_THEME) {
			return {
				success: false,
				error: "Ten kolor jest zarezerwowany dla widoku skonsolidowanego.",
			};
		}
		if (!ALLOWED_PORTFOLIO_THEME_SET.has(theme.colorTheme)) {
			return {
				success: false,
				error: "Wybrano nieobsługiwany motyw kolorystyczny.",
			};
		}
	}

	try {
		await db.$transaction(async (tx) => {
			for (const theme of themes) {
				// Atomic ownership check per portfolio without throwing P2025
				const result = await tx.portfolio.updateMany({
					where: {
						id: theme.id,
						userId: session.user.id,
					},
					data: { colorTheme: theme.colorTheme },
				});

				if (result.count === 0) {
					throw new Error("PORTFOLIO_NOT_FOUND");
				}
			}
		});

		revalidatePath("/profile");
		revalidatePath("/portfolios");
		revalidatePath("/", "layout");

		return { success: true };
	} catch (error) {
		if (error instanceof Error && error.message === "PORTFOLIO_NOT_FOUND") {
			return {
				success: false,
				error: "Nie znaleziono jednego z portfeli lub brak uprawnień.",
			};
		}
		console.error("Błąd zapisu motywów:", error);
		return { success: false, error: "Nie udało się zapisać zmian." };
	}
}

export async function deletePortfolio(id: string) {
	try {
		// 1. NOWE: Usuwamy wszystkie historyczne zrzuty z CRONa powiązane z tym portfelem
		await db.portfolioSnapshot.deleteMany({
			where: { portfolioId: id },
		});

		// Opcjonalnie: Jeśli w pliku schema.prisma NIE masz dopisanego "onDelete: Cascade",
		// musisz w tym miejscu usunąć również transakcje i aktywa (odkomentuj poniższe linie):
		// await db.transactionHistory.deleteMany({ where: { portfolioId: id } });
		// await db.asset.deleteMany({ where: { portfolioId: id } });

		// 2. Usuwamy właściwy portfel
		await db.portfolio.delete({ where: { id } });

		// 3. Pobierz sklep ciasteczek (w Next 15+ użyj await)
		const cookieStore = await cookies();

		// 4. Jeśli usuwany portfel jest tym wybranym, usuń go z ciastek
		if (cookieStore.get("selectedPortfolioId")?.value === id) {
			cookieStore.delete("selectedPortfolioId");
		}

		revalidatePath("/portfolios");
	} catch (error) {
		console.error("Błąd usuwania portfela:", error);
		return { error: "Błąd usuwania" };
	}

	// 5. KLUCZOWE: Przekieruj na listę bez parametrów w URL
	redirect("/portfolios");
}

// EN: Performs a hard delete of an asset and its entire transaction history
export async function deleteAsset(assetId: string) {
	try {
		// EN: 1. Retrieve the asset to get its identifiers
		const asset = await db.asset.findUnique({
			where: { id: assetId },
		});

		if (!asset) {
			return { success: false, error: "Asset not found" };
		}

		// EN: 2. Execute deletion of both history and the asset within a Prisma transaction
		await db.$transaction(async (tx) => {
			// EN: Delete the transaction history linked to this specific asset in this portfolio
			await tx.transactionHistory.deleteMany({
				// where: {
				// 	portfolioId: asset.portfolioId,
				// 	assetName: asset.name,
				// 	...(asset.ticker ? { ticker: asset.ticker } : {}),
				// },
				where: {
					portfolioId: asset.portfolioId,
					OR: [
						// Opcja A: Ticker się zgadza (najważniejsze dla CASH)
						{ ticker: asset.ticker },
						// Opcja B: Nazwa się zgadza (dla aktywów bez tickera)
						{ assetName: asset.name },
					],
				},
			});

			// EN: Finally, delete the actual asset from the Asset table
			await tx.asset.delete({
				where: { id: assetId },
			});
		});

		// EN: Force refresh the client side to immediately reflect the deletion
		revalidatePath(`/dashboard/${asset.portfolioId}`);
		revalidatePath("/dashboard");
		return { success: true };
	} catch (error) {
		console.error("Delete asset error:", error);
		return { success: false, error: "Failed to delete asset" };
	}
}

export async function getPortfolioCategories(id: string) {
	try {
		const portfolio = await db.portfolio.findUnique({
			where: { id },
			select: {
				targetDeveloped: true,
				targetEmerging: true,
				targetBonds: true,
				targetGold: true,
				targetBooster: true,
				targetCash: true,
				targetCrypto: true,
				targetCommodities: true,
				targetRealEstate: true,
				targetCustom: true,
			},
		});
		// console.log("🚀 ~ getPortfolioCategories ~ portfolio:", portfolio);

		if (!portfolio) return { success: false, categories: [] };

		// EN: Map numeric targets to category strings if target > 0
		// UI: Mapujemy cele liczbowe na nazwy kategorii, jeśli cel > 0
		// const activeCategories = [];
		// if (portfolio.targetBonds > 0) activeCategories.push("BONDS");
		// if (portfolio.targetDeveloped > 0) activeCategories.push("DEVELOPED");
		// if (portfolio.targetEmerging > 0) activeCategories.push("EMERGING");
		// if (portfolio.targetGold > 0) activeCategories.push("GOLD");
		// if (portfolio.targetBooster > 0) activeCategories.push("BOOSTER");
		// if (portfolio.targetCash > 0) activeCategories.push("CASH");
		// if (portfolio.targetCrypto > 0) activeCategories.push("CRYPTO");
		// if (portfolio.targetCommodities > 0) activeCategories.push("COMMODITIES");
		// Twoja logika w formie "reusable function"

		const activeCategories = Object.entries(PORTFOLIO_STRATEGY_MAP)
			.filter(([key]) => portfolio[key as keyof typeof portfolio] > 0) // Najpierw odsiewamy to, co nas nie interesuje
			.map(([, value]) => value); // Potem zostawiamy tylko nazwy kategorii

		return { success: true, categories: activeCategories };
	} catch (error) {
		console.error("Error:", error);
		return { success: false, categories: [] };
	}
}

export async function getPortfolioAssets(portfolioId: string) {
	try {
		const assets = await db.asset.findMany({
			where: { portfolioId },
			select: {
				id: true,
				name: true,
				ticker: true,
				category: true,
			},
			orderBy: { name: "asc" }, // Ułatwi to szukanie na liście
		});

		return { success: true, data: assets };
	} catch (error) {
		console.error("Error fetching assets:", error);
		return { success: false, data: [] };
	}
}

// EN: Dynamically look up previously saved categories for a list of tickers within a portfolio
export async function inferTickersCategories(
	tickers: string[],
	portfolioId: string,
): Promise<Record<string, Category>> {
	try {
		// EN: Fetch existing assets matching the imported tickers to reuse their assigned categories
		const existingAssets = await db.asset.findMany({
			where: {
				portfolioId,
				ticker: { in: tickers },
			},
			select: {
				ticker: true,
				category: true,
			},
		});

		// EN: Build a dynamic dictionary mapping ticker -> Category
		const mapping: Record<string, Category> = {};
		existingAssets.forEach((asset) => {
			if (asset.ticker && asset.category) {
				mapping[asset.ticker] = asset.category;
			}
		});

		return mapping;
	} catch (error) {
		console.error("Failed to infer categories:", error);
		return {};
	}
}

export async function setDefaultPortfolio(portfolioId: string) {
	const session = await auth();
	if (!session?.user?.id) {
		return { success: false, error: "Brak autoryzacji" };
	}

	try {
		await db.user.update({
			where: { id: session.user.id },
			data: { defaultPortfolioId: portfolioId },
		});

		// Odświeżamy cache, aby aplikacja od razu zareagowała na zmianę
		revalidatePath("/portfolios");
		revalidatePath("/dashboard");
		revalidatePath("/", "layout");

		return { success: true };
	} catch (error) {
		console.error("Set Default Portfolio Error:", error);
		return {
			success: false,
			error: "Nie udało się zaktualizować portfela domyślnego.",
		};
	}
}

export async function updatePortfolioTargets(
	id: string,
	weights: Record<string, number>,
) {
	try {
		const updatedPortfolio = await db.portfolio.update({
			where: { id },
			data: {
				targetBonds: weights["BONDS"] || 0,
				targetDeveloped: weights["DEVELOPED"] || 0,
				targetEmerging: weights["EMERGING"] || 0,
				targetGold: weights["GOLD"] || 0,
				targetBooster: weights["BOOSTER"] || 0,
				targetCash: weights["CASH"] || 0,
				targetCrypto: weights["CRYPTO"] || 0,
				targetCommodities: weights["COMMODITIES"] || 0,
				targetRealEstate: weights["REAL_ESTATE"] || 0,
				targetCustom: weights["CUSTOM"] || 0,
			},
			select: { userId: true },
		});

		// Trigger in-app alert evaluation after target allocation changes
		try {
			await syncUserAlerts(updatedPortfolio.userId);
		} catch (alertError) {
			console.error("Alert sync failed:", alertError);
		}

		revalidatePath("/dashboard");
		revalidatePath(`/dashboard/${id}`);
		revalidatePath("/", "layout");
		return { success: true };
	} catch (error) {
		console.error("Target update error:", error);
		return { success: false, error: "Nie udało się zapisać celów" };
	}
}
