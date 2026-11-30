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

	// Single lightweight query: fetches all user portfolios for header stats and extracts edited portfolio
	const allPortfolios = await db.portfolio.findMany({
		where: {
			userId: session.user.id,
		},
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
	});

	const portfolio = allPortfolios.find((p) => p.id === id);

	if (!portfolio) {
		notFound();
	}

	const { totalValue, portfoliosCount, assetsCount } = getGlobalStats(
		allPortfolios as any,
	);

	return (
		<div className="space-y-8 animate-in fade-in duration-500 pb-20">
			<PortfoliosHeader
				title="Edytuj portfel"
				totalValue={totalValue}
				portfoliosCount={portfoliosCount}
				assetsCount={assetsCount}
				customBreadcrumbs={
					<nav className="flex items-center gap-1.5 text-[10px] sm:text-xs md:text-sm text-slate-400 italic">
						<Link
							href={`/dashboard/${id}`}
							className="inline-flex items-center transition-opacity text-theme-primary hover:opacity-80 cursor-pointer font-medium mr-1"
						>
							<ChevronLeft className="h-4 w-4" />
							<span>Aktywny Portfel</span>
						</Link>
						<span className="text-slate-500">/</span>
						<span className="text-slate-300 lowercase">edycja</span>
						<span className="text-slate-500">/</span>
						<span className="text-slate-200 font-medium lowercase">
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
				<PortfolioForm initialData={portfolio} portfolioId={id} />
			</SectionLayout>
		</div>
	);
}
