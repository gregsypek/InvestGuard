import { ChevronLeft, Settings2 } from "lucide-react";
import { notFound, redirect } from "next/navigation";

import Link from "next/link";
import PortfolioForm from "@/components/PortfolioForm";
import { PortfoliosHeader } from "@/components/PortfoliosHeader";
import { SectionLayout } from "@/components/shared/SectionLayout";
import { db } from "@/lib/db";
import { getCachedSession } from "@/app/lib/data/session-cache";
import { getGlobalStats } from "@/lib/calculations";

interface Props {
	params: Promise<{ id: string }>;
}

export default async function EditPortfolioPage({ params }: Props) {
	// Resolve deduplicated session and route params concurrently
	const [session, { id }] = await Promise.all([getCachedSession(), params]);

	if (!session?.user?.id) {
		redirect("/sign-in");
	}

	// Fetch portfolios for stats and user's default portfolio ID in parallel
	const [allPortfolios, currentUser] = await Promise.all([
		db.portfolio.findMany({
			where: {
				userId: session.user.id,
			},
			orderBy: { createdAt: "asc" },
			include: {
				assets: {
					select: {
						id: true,
						category: true,
						currentValue: true,
						investedCapital: true,
					},
				},
			},
		}),
		db.user.findUnique({
			where: { id: session.user.id },
			select: { defaultPortfolioId: true },
		}),
	]);

	const portfolio = allPortfolios.find((p) => p.id === id);

	if (!portfolio) {
		notFound();
	}

	const { totalValue, portfoliosCount, assetsCount } = getGlobalStats(
		allPortfolios as unknown as Parameters<typeof getGlobalStats>[0],
	);

	// Exclude assets array from client component payload while preserving allPortfolios intact
	const { assets, ...portfolioData } = portfolio;
	void assets;

	const isDefaultPortfolio = currentUser?.defaultPortfolioId === portfolio.id;

	return (
		<div className="space-y-8 animate-in fade-in duration-500 pb-20">
			<PortfoliosHeader
				title="Edytuj portfel"
				totalValue={totalValue}
				portfoliosCount={portfoliosCount}
				assetsCount={assetsCount}
				customBreadcrumbs={
					<nav className="flex items-center gap-1.5 text-[10px] sm:text-xs md:text-sm text-slate-400 italic min-w-0">
						<Link
							href={`/dashboard/${id}`}
							className="inline-flex items-center transition-opacity text-theme-primary hover:opacity-80 cursor-pointer font-medium mr-1 shrink-0"
						>
							<ChevronLeft className="h-4 w-4" />
							<span>Aktywny Portfel</span>
						</Link>
						<span className="text-slate-500 shrink-0">/</span>
						<span className="text-slate-300 lowercase shrink-0">edycja</span>
						<span className="text-slate-500 shrink-0">/</span>
						<span
							className="text-slate-200 font-medium truncate max-w-[160px] sm:max-w-[260px]"
							title={portfolio.name}
						>
							{portfolio.name}
						</span>
					</nav>
				}
			/>

			<SectionLayout
				title={`Edycja: ${portfolio.name}`}
				titleIcon={Settings2}
				subtitle="Konfiguracja parametrów"
				description="Zaktualizuj główne założenia, cel finansowy oraz docelową alokację procentową dla tego portfela."
			>
				<PortfolioForm
					key={portfolio.id}
					initialData={portfolioData}
					portfolioId={id}
					isDefault={isDefaultPortfolio}
				/>
			</SectionLayout>
		</div>
	);
}
