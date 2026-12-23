import "./globals.css";

import { APP_DESCRIPTION, APP_NAME, SERVER_URL } from "@/lib/constants";

import BulbTip from "@/components/shared/BulbTip";
import { Inter } from "next/font/google";
import type { Metadata } from "next";
import NextTopLoader from "nextjs-toploader";
import { ThemeProvider } from "next-themes";
import { Toaster } from "sonner";
import { cookies } from "next/headers";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
	title: {
		template: `%s | Invest Guard`,
		default: APP_NAME,
	},
	// icons: {
	// 	icon: [
	// 		{ url: "/favicon-96x96.png", sizes: "96x96", type: "image/png" },
	// 		{ url: "/favicon.svg", type: "image/svg+xml" },
	// 	],
	// 	shortcut: "/favicon.ico",
	// 	apple: "/apple-touch-icon.png",
	// },
	manifest: "/site.webmanifest",
	// Odpowiednik <meta name="apple-mobile-web-app-title" ... />
	appleWebApp: {
		title: "InvestGuard",
		statusBarStyle: "default",
		capable: true,
	},
	description: APP_DESCRIPTION,
	metadataBase: new URL(SERVER_URL),
};

export default async function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	// 1. Odczytujemy ciastko na serwerze
	const cookieStore = await cookies();
	const hideBulbTip = cookieStore.get("hide_bulbtip")?.value === "true";
	return (
		<html lang="pl" suppressHydrationWarning className="overflow-y-hidden">
			<body
				className={`${inter.className} antialiased overflow-x-hidden`}
				suppressHydrationWarning
			>
				{/* globalny loader Premium na każdej stronie */}
				<NextTopLoader
					color="var(--theme-primary)"
					height={3}
					showSpinner={false}
					shadow="0 0 10px var(--theme-primary), 0 0 5px var(--theme-primary)"
				/>
				<ThemeProvider
					attribute="class"
					defaultTheme="dark" /* Startujemy w dark mode! */
					enableSystem={
						false
					} /* Ignorujemy system, wymuszamy giełdowy klimat */
					disableTransitionOnChange
				>
					{children}
					<Toaster position="bottom-right" richColors />
					{/* 2. Wyświetlamy BulbTip TYLKO, gdy ciastko 'hide_bulbtip' nie jest ustawione na 'true' */}
					{!hideBulbTip && <BulbTip />}
				</ThemeProvider>
			</body>
		</html>
	);
}
