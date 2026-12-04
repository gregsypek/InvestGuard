"use server";

import { RESEND_FROM_EMAIL, resend } from "@/lib/resend";

import { auth } from "@/auth";
import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { syncUserAlerts } from "@/lib/notifications/alert-engine";

export async function runSmartAlerts(forceTest: boolean = false) {
	try {
		if (!resend) {
			return {
				success: false,
				error: "Brak skonfigurowanego klucza RESEND_API_KEY.",
			};
		}

		const session = await auth();
		if (!session?.user?.id) {
			return { success: false, error: "Brak autoryzacji." };
		}

		const userId = session.user.id;

		// Fetch user profile along with email address
		const dbUser = await db.user.findUnique({
			where: { id: userId },
			select: {
				name: true,
				email: true,
			},
		});

		if (!dbUser || !dbUser.email) {
			return {
				success: false,
				error: "Nie znaleziono użytkownika lub adresu e-mail.",
			};
		}

		const userName = dbUser.name || "Inwestorze";

		// Sync all alert rules into the Notification table and get pending email alerts
		const pendingEmailAlerts = await syncUserAlerts(userId);

		// When manually forced from settings, also include active unread alerts even if emailed earlier
		const alertsToSend = forceTest
			? await db.notification.findMany({
					where: { userId },
					orderBy: { createdAt: "desc" },
					take: 5,
				})
			: pendingEmailAlerts;

		if (alertsToSend.length > 0) {
			const alertsHtml = alertsToSend
				.map((alert) => {
					const color =
						alert.severity === "CRITICAL"
							? "#ef4444"
							: alert.severity === "WARNING"
								? "#d97706"
								: "#2563eb";

					return `
						<div style="background: #f8fafc; padding: 12px; border-radius: 6px; margin-bottom: 10px; border-left: 4px solid ${color};">
							<p style="margin: 0; font-weight: bold;">${alert.title}</p>
							<p style="margin: 4px 0 0 0; font-size: 14px; color: #334155;">${alert.message}</p>
						</div>
					`;
				})
				.join("");

			await resend.emails.send({
				from: RESEND_FROM_EMAIL,
				to: [dbUser.email],
				subject: `🔔 InvestGuard: Raport alertów portfelowych (${alertsToSend.length})`,
				html: `
					<div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 25px; border: 1px solid #e2e8f0; border-radius: 12px;">
						<h2 style="color: #334155; margin-top: 0;">Raport Alokacji i Zdarzeń Portfela</h2>
						<p>Witaj <strong>${userName}</strong>,</p>
						<p>System wykrył następujące zdarzenia wymagające Twojej uwagi:</p>
						<div style="margin: 20px 0;">
							${alertsHtml}
						</div>
						<p style="font-size: 14px; color: #475569;">Zaloguj się do aplikacji, aby przejść bezpośrednio do odpowiedniej sekcji portfela.</p>
					</div>
				`,
			});

			await db.notification.updateMany({
				where: { id: { in: alertsToSend.map((a) => a.id) } },
				data: { emailedAt: new Date() },
			});
		}

		revalidatePath("/", "layout");

		if (alertsToSend.length > 0) {
			return {
				success: true,
				message: `Skrypt zakończony. Wysłano ${alertsToSend.length} powiadomień e-mail.`,
			};
		}

		return {
			success: true,
			message:
				"Strażnik sprawdził portfel. Wszystko pod kontrolą, brak akcji do wykonania.",
		};
	} catch (error) {
		console.error("Błąd systemu alertów:", error);
		return {
			success: false,
			error: "Nie udało się uruchomić strażnika alertów.",
		};
	}
}

// Mark a single in-app notification as read when clicked in NotificationBell
export async function markNotificationAsRead(notificationId: string) {
	const session = await auth();
	if (!session?.user?.id) return;

	await db.notification.updateMany({
		where: {
			id: notificationId,
			userId: session.user.id,
		},
		data: { isRead: true },
	});

	revalidatePath("/", "layout");
}

// Mark all unread in-app notifications as read
export async function markAllNotificationsAsRead() {
	const session = await auth();
	if (!session?.user?.id) return;

	await db.notification.updateMany({
		where: {
			userId: session.user.id,
			isRead: false,
		},
		data: { isRead: true },
	});

	revalidatePath("/", "layout");
}
