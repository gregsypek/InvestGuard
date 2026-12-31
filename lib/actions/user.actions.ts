"use server";

import { auth } from "@/auth";
import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";

const ALLOWED_CURRENCIES = new Set(["PLN", "USD", "EUR", "GBP"]);
const ALLOWED_LANGUAGES = new Set(["PL", "EN"]);
const ALLOWED_AVATAR_MIME_TYPES = new Set([
	"image/jpeg",
	"image/png",
	"image/webp",
]);
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const MAX_NAME_LENGTH = 80;

export async function updateUserData(formData: FormData) {
	try {
		const session = await auth();
		if (!session?.user?.id) {
			return { success: false, error: "Brak autoryzacji." };
		}

		const updateData: { name?: string; image?: string } = {};
		const rawName = formData.get("name");

		if (typeof rawName === "string") {
			const trimmedName = rawName.trim();
			if (trimmedName.length > 0) {
				if (trimmedName.length < 2 || trimmedName.length > MAX_NAME_LENGTH) {
					return {
						success: false,
						error: `Nazwa musi mieć od 2 do ${MAX_NAME_LENGTH} znaków.`,
					};
				}
				updateData.name = trimmedName;
			}
		}

		const rawAvatar = formData.get("avatar");
		if (rawAvatar instanceof File && rawAvatar.size > 0) {
			if (rawAvatar.size > MAX_AVATAR_BYTES) {
				return { success: false, error: "Zdjęcie nie może przekraczać 2 MB." };
			}
			// Restrict MIME types to prevent storing executable data URIs such as SVG
			if (!ALLOWED_AVATAR_MIME_TYPES.has(rawAvatar.type)) {
				return {
					success: false,
					error: "Dozwolone formaty zdjęcia to JPG, PNG lub WebP.",
				};
			}

			const arrayBuffer = await rawAvatar.arrayBuffer();
			const base64 = Buffer.from(arrayBuffer).toString("base64");
			updateData.image = `data:${rawAvatar.type};base64,${base64}`;
		}

		if (Object.keys(updateData).length === 0) {
			return { success: true };
		}

		await db.user.update({
			where: { id: session.user.id },
			data: updateData,
		});

		revalidatePath("/", "layout");

		return { success: true };
	} catch (error) {
		console.error("Failed to update user profile:", error);
		return { success: false, error: "Wystąpił błąd podczas zapisu danych." };
	}
}

export async function updateUserAlerts(alerts: {
	alertBonds: boolean;
	alertRebalancing: boolean;
	alertPlans: boolean;
}) {
	try {
		const session = await auth();
		if (!session?.user?.id) {
			return { success: false, error: "Brak autoryzacji." };
		}

		if (
			!alerts ||
			typeof alerts.alertBonds !== "boolean" ||
			typeof alerts.alertRebalancing !== "boolean" ||
			typeof alerts.alertPlans !== "boolean"
		) {
			return { success: false, error: "Nieprawidłowe parametry powiadomień." };
		}

		await db.user.update({
			where: { id: session.user.id },
			data: {
				alertBonds: alerts.alertBonds,
				alertRebalancing: alerts.alertRebalancing,
				alertPlans: alerts.alertPlans,
			},
		});

		revalidatePath("/profile");

		return { success: true };
	} catch (error) {
		console.error("Failed to update alert preferences:", error);
		return { success: false, error: "Nie udało się zapisać ustawień." };
	}
}

export async function updateUserPreferences(
	userId: string,
	preferences: { mainCurrency?: string; appLanguage?: string },
) {
	try {
		const session = await auth();
		if (!session?.user?.id) {
			return { success: false, error: "Brak autoryzacji." };
		}

		// Always scope the update to the authenticated user to prevent IDOR
		if (userId && userId !== session.user.id) {
			return { success: false, error: "Brak uprawnień do tej operacji." };
		}

		const updateData: { mainCurrency?: string; appLanguage?: string } = {};

		if (preferences?.mainCurrency !== undefined) {
			if (!ALLOWED_CURRENCIES.has(preferences.mainCurrency)) {
				return { success: false, error: "Nieobsługiwana waluta." };
			}
			updateData.mainCurrency = preferences.mainCurrency;
		}

		if (preferences?.appLanguage !== undefined) {
			if (!ALLOWED_LANGUAGES.has(preferences.appLanguage)) {
				return { success: false, error: "Nieobsługiwany język." };
			}
			updateData.appLanguage = preferences.appLanguage;
		}

		if (Object.keys(updateData).length === 0) {
			return {
				success: false,
				error: "Brak poprawnych preferencji do zapisu.",
			};
		}

		await db.user.update({
			where: { id: session.user.id },
			data: updateData,
		});

		revalidatePath("/", "layout");
		return { success: true };
	} catch (error) {
		console.error("Failed to update user preferences:", error);
		return { success: false, error: "Nie udało się zapisać ustawień." };
	}
}
