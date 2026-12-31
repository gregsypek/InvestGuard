"use server";

import { UAParser } from "ua-parser-js";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";

type SessionWithDeviceId = {
	user?: {
		id?: string;
		sessionId?: string;
	};
};

function getSessionMeta(session: unknown): {
	userId: string | null;
	currentSessionId: string | null;
} {
	const candidate = session as SessionWithDeviceId | null;
	const userId =
		typeof candidate?.user?.id === "string" ? candidate.user.id : null;
	const currentSessionId =
		typeof candidate?.user?.sessionId === "string"
			? candidate.user.sessionId
			: null;
	return { userId, currentSessionId };
}

function formatLastActive(date: Date): string {
	return date.toLocaleString("pl-PL", {
		timeZone: "Europe/Warsaw",
		day: "2-digit",
		month: "2-digit",
		year: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});
}

// 1. Fetch all active device sessions for the signed-in user
export async function getActiveSessions() {
	const session = await auth();
	const { userId, currentSessionId } = getSessionMeta(session);

	if (!userId) {
		throw new Error("Brak autoryzacji.");
	}

	const dbSessions = await db.deviceSession.findMany({
		where: {
			userId,
			isValid: true,
		},
		orderBy: { lastActive: "desc" },
	});

	return dbSessions
		.map((s) => {
			const parser = new UAParser(s.userAgent ?? "");
			const browser = parser.getBrowser();
			const os = parser.getOS();
			const device = parser.getDevice();

			const deviceType =
				device.type === "mobile" || device.type === "tablet"
					? "mobile"
					: "desktop";
			const deviceName =
				device.vendor && device.model
					? `${device.vendor} ${device.model}`
					: os.name
						? `Komputer ${os.name}`
						: "Nieznane urządzenie";

			const browserName = browser.name || "Nieznana przeglądarka";
			const browserLabel = os.name
				? `${browserName} · ${os.name}`
				: browserName;

			return {
				id: s.id,
				device: deviceName,
				browser: browserLabel,
				location: "Zgodnie z Twoim IP",
				ip: s.ipAddress || null,
				lastActive: formatLastActive(s.lastActive),
				isCurrent: Boolean(currentSessionId) && s.id === currentSessionId,
				type: deviceType,
			};
		})
		.sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent));
}

// 2. Revoke all active sessions except the current device
export async function revokeOtherSessions(): Promise<{
	success: boolean;
	count?: number;
	error?: string;
}> {
	try {
		const session = await auth();
		const { userId, currentSessionId } = getSessionMeta(session);

		if (!userId) {
			return { success: false, error: "Brak autoryzacji." };
		}
		if (!currentSessionId) {
			return {
				success: false,
				error: "Brak identyfikatora bieżącej sesji.",
			};
		}

		const result = await db.deviceSession.updateMany({
			where: {
				userId,
				isValid: true,
				id: { not: currentSessionId },
			},
			data: { isValid: false },
		});

		revalidatePath("/settings");
		return { success: true, count: result.count };
	} catch (error) {
		console.error("Failed to revoke other sessions:", error);
		return {
			success: false,
			error: "Nie udało się zakończyć pozostałych sesji.",
		};
	}
}

// 3. Revoke a single non-current device session owned by the signed-in user
export async function revokeSingleSession(sessionId: string): Promise<{
	success: boolean;
	error?: string;
}> {
	try {
		const session = await auth();
		const { userId, currentSessionId } = getSessionMeta(session);

		if (!userId) {
			return { success: false, error: "Brak autoryzacji." };
		}

		const cleanedId = typeof sessionId === "string" ? sessionId.trim() : "";
		if (!cleanedId) {
			return { success: false, error: "Nieprawidłowy identyfikator sesji." };
		}

		if (currentSessionId && cleanedId === currentSessionId) {
			return {
				success: false,
				error: "Nie możesz wylogować bieżącej sesji z tego miejsca.",
			};
		}

		// updateMany avoids P2025 exceptions while enforcing ownership
		const result = await db.deviceSession.updateMany({
			where: {
				id: cleanedId,
				userId,
				isValid: true,
			},
			data: { isValid: false },
		});

		if (result.count === 0) {
			return {
				success: false,
				error: "Sesja nie istnieje lub została już zakończona.",
			};
		}

		revalidatePath("/settings");
		return { success: true };
	} catch (error) {
		console.error("Failed to revoke single session:", error);
		return {
			success: false,
			error: "Nie udało się wylogować wybranego urządzenia.",
		};
	}
}
