import {
	getCachedSession,
	getCachedUserPortfolios,
} from "@/app/lib/data/session-cache";

import PortfolioEmptyState from "@/components/PortfolioEmptyState";
import { getActivePortfolioId } from "@/lib/session";
// import {
// 	getCachedSession,
// 	getCachedUserPortfolios,
// } from "@/lib/data/session-cache";
import { redirect } from "next/navigation";

interface Props {
	searchParams: Promise<{ portfolioId?: string }>;
}

export default async function BondReportsLanding({ searchParams }: Props) {
	// Resolve deduplicated session and active portfolioId (from URL or cookie) in parallel
	const [session, requestedPortfolioId] = await Promise.all([
		getCachedSession(),
		getActivePortfolioId(searchParams),
	]);

	if (!session?.user?.id) redirect("/sign-in");

	// Reuse request-cached portfolio list from RootLayout (avoids fetching full assets/transactions before redirect)
	const userPortfolios = await getCachedUserPortfolios(session.user.id);

	if (userPortfolios.length === 0) {
		return (
			<main className="container mx-auto">
				<PortfolioEmptyState variant="PORTFOLIOS" />
			</main>
		);
	}

	if (requestedPortfolioId) {
		const hasAccess = userPortfolios.some((p) => p.id === requestedPortfolioId);
		if (!hasAccess) {
			return (
				<main className="container mx-auto">
					<PortfolioEmptyState variant="NOT_FOUND" />
				</main>
			);
		}
		redirect(`/bond-reports/${requestedPortfolioId}`);
	}

	// Auto-select when the user owns exactly one portfolio
	if (userPortfolios.length === 1) {
		redirect(`/bond-reports/${userPortfolios[0].id}`);
	}

	return (
		<main className="container mx-auto">
			<PortfolioEmptyState variant="NOT_SELECTED" />
		</main>
	);
}
