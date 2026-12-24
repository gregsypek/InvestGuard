import { LucideIcon } from "lucide-react";
import { SectionHeader } from "./SectionHeader";
import { SubHeader } from "./SubHeader";

interface SectionLayoutProps {
	title: string;
	titleIcon?: LucideIcon;
	subtitle: string;
	// Kept optional for backward compatibility with existing callers
	subtitleIcon?: LucideIcon;
	description: string;
	action?: React.ReactNode;
	children: React.ReactNode;
}

export const SectionLayout = ({
	title,
	titleIcon,
	subtitle,
	description,
	action,
	children,
}: SectionLayoutProps) => (
	// Shared section spacing wrapper (.section-padding)
	<section className="flex flex-col section-padding w-full">
		<div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 lg:gap-6">
			<div className="flex-1 min-w-0">
				<SectionHeader title={title} icon={titleIcon} className="mb-1.5" />
				<SubHeader
					title={subtitle}
					description={description}
					className="pb-0"
				/>
			</div>

			{action && (
				<div className="shrink-0 w-full sm:w-auto sm:self-end mt-1 xl:mt-0">
					{action}
				</div>
			)}
		</div>

		{/* Radar-inspired axis hairline divider tying sections back to HeaderTexture */}
		<div className="relative flex items-center mt-4" aria-hidden="true">
			<span
				className="h-1.5 w-1.5 rounded-full shrink-0"
				style={{
					backgroundColor:
						"color-mix(in oklab, var(--theme-primary) 65%, white 20%)",
					opacity: 0.65,
				}}
			/>
			<div
				className="h-px flex-1"
				style={{
					background:
						"linear-gradient(to right, color-mix(in oklab, var(--theme-primary) 34%, transparent) 0%, var(--t-border-subtle) 28%, transparent 100%)",
				}}
			/>
		</div>

		<div className="w-full content-mt">{children}</div>
	</section>
);
