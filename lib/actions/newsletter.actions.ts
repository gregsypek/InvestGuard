"use server";

import { RESEND_FROM_EMAIL, resend } from "@/lib/resend";

import { APP_NAME } from "@/lib/constants";
import { db } from "@/lib/db";
import { z } from "zod";

export type NewsletterActionState = {
	status: "idle" | "success" | "error";
	message: string;
};

const newsletterSchema = z.object({
	email: z.string().trim().toLowerCase().email("Podaj poprawny adres e-mail."),
});

export async function subscribeToNewsletter(
	_prevState: NewsletterActionState,
	formData: FormData,
): Promise<NewsletterActionState> {
	const parsed = newsletterSchema.safeParse({
		email: formData.get("email"),
	});

	if (!parsed.success) {
		return {
			status: "error",
			message:
				parsed.error.issues[0]?.message || "Podaj poprawny adres e-mail.",
		};
	}

	const { email } = parsed.data;

	try {
		const existing = await db.newsletterSubscriber.findUnique({
			where: { email },
		});

		if (existing?.isActive) {
			return {
				status: "success",
				message: "Ten adres jest już zapisany do newslettera.",
			};
		}

		if (existing && !existing.isActive) {
			await db.newsletterSubscriber.update({
				where: { email },
				data: { isActive: true },
			});
		} else {
			await db.newsletterSubscriber.create({
				data: { email },
			});
		}

		// Send welcome email asynchronously without failing subscription if mail delivery errors
		if (resend) {
			try {
				await resend.emails.send({
					from: RESEND_FROM_EMAIL,
					to: email,
					subject: `Witaj w ${APP_NAME} — potwierdzenie subskrypcji`,
					html: `<p>Dziękujemy za dołączenie do newslettera <strong>${APP_NAME}</strong>. Będziemy informować Cię o nowych funkcjach analitycznych i integracjach portfelowych.</p>`,
				});
			} catch (mailError) {
				console.error("Newsletter welcome email failed:", mailError);
			}
		}

		return {
			status: "success",
			message: "Zapisano! Powiadomimy Cię o nowych funkcjach.",
		};
	} catch (error) {
		console.error("Newsletter subscription error:", error);
		return {
			status: "error",
			message: "Wystąpił błąd podczas zapisu. Spróbuj ponownie.",
		};
	}
}
