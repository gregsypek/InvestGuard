import { APP_NAME } from "@/lib/constants";
import { Resend } from "resend";

// Shared Resend client instance (null when API key is missing in local env)
export const resend = process.env.RESEND_API_KEY
	? new Resend(process.env.RESEND_API_KEY)
	: null;

// Unified sender address across newsletters, portfolio alerts, and auth emails
export const RESEND_FROM_EMAIL =
	process.env.RESEND_FROM_EMAIL || `${APP_NAME} <onboarding@resend.dev>`;
