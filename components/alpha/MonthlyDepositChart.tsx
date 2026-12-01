"use client";

import {
	Bar,
	BarChart,
	CartesianGrid,
	ReferenceLine,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";

import { ChartContainer } from "../shared/ChartContainer";
import { useChartContext } from "../providers/ChartProvider";

interface MonthlyDepositProps {
	month: string;
	amount: number;
}

export function MonthlyDepositsChart({
	data,
}: {
	data: MonthlyDepositProps[];
}) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	if (!data || data.length === 0) {
		return (
			<div className="flex h-full items-center justify-center text-xs text-muted-foreground italic ">
				Brak danych do wyświetlenia
			</div>
		);
	}

	// 🚀 NOWOŚĆ: Obliczanie średniej wpłaty
	const averageAmount =
		data.reduce((sum, item) => sum + item.amount, 0) / data.length;

	return (
		<ChartContainer className="flex-1 w-full">
			<ResponsiveContainer
				width="100%"
				height="100%"
				minWidth={1}
				minHeight={1}
			>
				{" "}
				<BarChart
					data={data}
					margin={{ top: 20, right: 10, left: -20, bottom: 0 }}
					barCategoryGap="5%" // 🚀 FIX: Wymusza elastyczny odstęp między słupkami
				>
					<CartesianGrid
						strokeDasharray="3 3"
						vertical={false}
						strokeOpacity={0.1}
					/>
					<XAxis
						dataKey="month"
						fontSize={10}
						tickLine={false}
						axisLine={false}
						tick={{ fill: "#94a3b8" }}
					/>
					<YAxis
						fontSize={10}
						tickLine={false}
						axisLine={false}
						tick={{ fill: "#94a3b8" }}
						tickFormatter={(v: number) =>
							v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v.toString()
						}
					/>
					<Tooltip
						cursor={{ fill: "rgba(255,255,255,0.05)" }}
						contentStyle={{
							backgroundColor: "var(--t-bg-panel)", // 👈 Zmiana
							borderRadius: "12px",
							borderColor: "var(--t-border-subtle)", // 👈 Zmiana
							boxShadow: "0 10px 15px -3px rgba(0, 0, 0, 0.5)",
							padding: "8px 12px",
						}}
						itemStyle={{
							color: "var(--t-text-primary)", // 👈 Zmiana
							fontSize: "11px",
							fontWeight: "bold",
							textTransform: "uppercase",
						}}
						labelStyle={{
							color: "var(--t-text-tertiary)", // 👈 Zmiana
							fontSize: "10px",
							marginBottom: "4px",
						}}
						formatter={(value) => {
							const num =
								typeof value === "number" ? value : Number(value ?? 0);
							return [
								`${formatCurrency(convertPLN(num))} ${currencySymbol}`,
								"Wpłata",
							];
						}}
					/>

					{/* 🚀 NOWOŚĆ: Linia referencyjna pokazująca średnią */}
					{/* 1. Najpierw rysujemy kolumny */}
					<Bar
						dataKey="amount"
						fill="var(--theme-primary)"
						radius={[4, 4, 0, 0]}
						maxBarSize={48}
						opacity={0.8}
						// 🚀 FIX: Zamiast sztywnego barSize={32}, pozwalamy słupkom oddychać, ale nie pozwalamy im urosnąć powyżej 48px
					/>

					{/* 2. Następnie rysujemy linię (będzie na wierzchu) w kontrastowym kolorze */}
					<ReferenceLine
						y={averageAmount}
						// Używamy systemowego koloru dla detali (będzie subtelny, ale widoczny w obu trybach)
						stroke="var(--t-text-tertiary)"
						strokeDasharray="4 4"
						strokeOpacity={0.8}
						label={{
							position: "insideTopLeft",
							value: `ŚREDNIA: ${formatCurrency(convertPLN(averageAmount), 0)} ${currencySymbol}`,
							// 🚀 To załatwia sprawę: var(--t-text-primary) automatycznie da czarny w Light i biały w Dark
							fill: "var(--t-text-primary)",
							fontSize: 10,
							fontWeight: "bold",
							opacity: 1,
						}}
					/>
				</BarChart>
			</ResponsiveContainer>
		</ChartContainer>
	);
}
