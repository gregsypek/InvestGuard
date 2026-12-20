"use client";

import {
	CartesianGrid,
	ComposedChart,
	Line,
	ResponsiveContainer,
	Scatter,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import { Loader2, Maximize2, Minimize2 } from "lucide-react";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils/format-currency";
import { useEffect, useState } from "react";

import { ChartContainer } from "../shared/ChartContainer";
import { format } from "date-fns";
import {
	getCachedHistoricalPrices,
	type HistoricalPricePoint,
} from "@/lib/actions/yahoo.actions";
import { pl } from "date-fns/locale";
import { useChartContext } from "../providers/ChartProvider";

export interface TransactionPoint {
	date: string;
	type: "BUY" | "SELL";
	price: number;
}

interface ChartPoint {
	date: string;
	price: number;
	currency: string;
	buyPoint: number | null;
	sellPoint: number | null;
	txs: TransactionPoint[];
}

interface AssetHistoryChartProps {
	ticker: string;
	transactions: TransactionPoint[];
}

export function AssetHistoryChart({
	ticker,
	transactions,
}: AssetHistoryChartProps) {
	const [chartData, setChartData] = useState<ChartPoint[]>([]);
	const [isLoading, setIsLoading] = useState(true);
	const [isFullscreen, setIsFullscreen] = useState(false);

	useEffect(() => {
		let cancelled = false;

		async function loadData() {
			if (!ticker) {
				setChartData([]);
				setIsLoading(false);
				return;
			}
			setIsLoading(true);

			const sortedTxs = [...transactions].sort(
				(a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
			);

			const startDate =
				sortedTxs.length > 0
					? new Date(
							new Date(sortedTxs[0].date).getTime() - 14 * 24 * 60 * 60 * 1000,
						)
					: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);

			const rawYahooData: HistoricalPricePoint[] =
				await getCachedHistoricalPrices(ticker, startDate.toISOString());

			if (cancelled) return;

			// Index transactions by YYYY-MM-DD so multiple same-day orders or ISO timestamps match
			const txByDate = new Map<string, TransactionPoint[]>();
			for (const tx of transactions) {
				const dayKey = tx.date.slice(0, 10);
				const bucket = txByDate.get(dayKey) ?? [];
				bucket.push(tx);
				txByDate.set(dayKey, bucket);
			}

			const mergedData: ChartPoint[] = rawYahooData.map((day) => {
				const dayTxs = txByDate.get(day.date) ?? [];
				const hasBuy = dayTxs.some((t) => t.type === "BUY");
				const hasSell = dayTxs.some((t) => t.type === "SELL");

				return {
					date: day.date,
					price: day.price,
					currency: day.currency || "",
					buyPoint: hasBuy ? day.price : null,
					sellPoint: hasSell ? day.price : null,
					txs: dayTxs,
				};
			});

			setChartData(mergedData);
			setIsLoading(false);
		}

		loadData();

		return () => {
			cancelled = true;
		};
	}, [ticker, transactions]);

	if (isLoading) {
		return (
			<div className="flex flex-col items-center justify-center h-48 sm:h-64 border border-t-border-subtle rounded-xl bg-t-bg-panel/50">
				<Loader2 className="w-6 h-6 animate-spin text-blue-500 mb-2" />
				<span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
					Pobieranie notowań giełdowych...
				</span>
			</div>
		);
	}

	if (chartData.length === 0) {
		return (
			<div className="flex items-center justify-center h-48 text-xs font-bold uppercase text-slate-500">
				Brak danych historycznych dla tego tickera.
			</div>
		);
	}

	const chartElement = (
		<ChartContainer className="h-full min-h-0 w-full">
			<ResponsiveContainer width="100%" height="100%">
				<ComposedChart
					data={chartData}
					margin={{ top: 10, right: 0, left: 0, bottom: 0 }}
				>
					<CartesianGrid
						strokeDasharray="3 3"
						vertical={false}
						stroke="rgba(255,255,255,0.05)"
					/>
					<XAxis
						dataKey="date"
						tickFormatter={(val: string) =>
							format(new Date(`${val}T00:00:00.000Z`), "dd MMM", { locale: pl })
						}
						tick={{ fontSize: 10, fill: "#64748b" }}
						tickLine={false}
						axisLine={false}
						minTickGap={30}
					/>

					<YAxis
						domain={["auto", "auto"]}
						tickFormatter={(val: number) =>
							val >= 1000 ? `${(val / 1000).toFixed(0)}k` : String(val)
						}
						tick={{ fontSize: 10, fill: "#64748b" }}
						tickLine={false}
						axisLine={false}
						width={45}
						tickMargin={5}
					/>

					<Tooltip
						content={<CustomTxTooltip />}
						cursor={{ fill: "rgba(255,255,255,0.05)" }}
					/>
					<Line
						type="monotone"
						dataKey="price"
						stroke="#3b82f6"
						strokeWidth={2}
						dot={false}
						activeDot={{ r: 4, fill: "#3b82f6" }}
					/>
					<Scatter dataKey="buyPoint" fill="#10b981" />
					<Scatter dataKey="sellPoint" fill="#ef4444" />
				</ComposedChart>
			</ResponsiveContainer>
		</ChartContainer>
	);

	if (isFullscreen) {
		return (
			<div className="fixed inset-0 z-[100] bg-slate-950/95 backdrop-blur-md flex flex-col p-4 md:p-8 animate-in fade-in zoom-in-95 duration-200">
				<div className="flex items-center justify-between mb-6">
					<div>
						<h2 className="text-xl font-black text-white uppercase tracking-widest">
							Historia Notowań: <span className="text-blue-400">{ticker}</span>
						</h2>
						<p className="text-slate-400 text-sm mt-1 mb-4">
							Zaawansowana analiza techniczna waloru
						</p>
					</div>
					<button
						onClick={() => setIsFullscreen(false)}
						className="p-3 bg-slate-800 hover:bg-rose-500/20 hover:text-rose-400 text-slate-300 rounded-xl transition-colors border border-slate-700 hover:border-rose-500/50 self-start"
					>
						<Minimize2 className="w-5 h-5" />
					</button>
				</div>
				<div className="flex-1 min-h-0 w-full bg-slate-900 border border-slate-800 rounded-2xl p-4 md:p-8 shadow-2xl">
					{chartElement}
				</div>
			</div>
		);
	}

	return (
		<div className="h-64 w-full p-2 bg-t-bg-panel border border-t-border rounded-xl relative group">
			<button
				onClick={() => setIsFullscreen(true)}
				className="absolute top-2 right-2 z-10 p-2 bg-slate-800/80 hover:bg-slate-700 text-slate-300 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-sm border border-slate-600 shadow-sm"
				title="Pełny ekran"
			>
				<Maximize2 className="w-4 h-4" />
			</button>
			<div className="flex flex-col h-full">{chartElement}</div>
		</div>
	);
}

interface CustomTooltipProps {
	active?: boolean;
	payload?: Array<{ payload: ChartPoint }>;
	label?: string;
}

function CustomTxTooltip({ active, payload, label }: CustomTooltipProps) {
	const { currency, convertPLN } = useChartContext();
	const currencySymbol = getCurrencySymbol(currency);

	if (active && payload && payload.length > 0 && label) {
		const data = payload[0].payload;
		const dateStr = format(new Date(`${label}T00:00:00.000Z`), "dd MMMM yyyy", {
			locale: pl,
		});

		return (
			<div className="bg-slate-900/95 backdrop-blur-md border border-slate-700/50 rounded-xl p-3 shadow-xl z-50">
				<p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 border-b border-slate-800 pb-1">
					{dateStr}
				</p>
				<p className="text-sm font-bold text-blue-400">
					Wycena rynkowa: {data.price.toFixed(2)}
					{data.currency ? ` ${data.currency}` : ""}
				</p>

				{data.txs.length > 0 && (
					<div className="mt-2 pt-2 border-t border-slate-800 border-dashed space-y-2">
						{data.txs.map((tx, idx) => (
							<div key={`${tx.date}-${tx.type}-${idx}`}>
								<p className="text-xs font-bold text-slate-300">
									Twój kurs (baza):{" "}
									<span className="text-white">
										{formatCurrency(convertPLN(tx.price))} {currencySymbol}
									</span>
								</p>
								{tx.type === "BUY" ? (
									<p className="text-[11px] font-black text-emerald-500 uppercase tracking-widest mt-0.5">
										🎯 Dokonano zakupu
									</p>
								) : (
									<p className="text-[11px] font-black text-rose-500 uppercase tracking-widest mt-0.5">
										🤝 Sprzedaż waloru
									</p>
								)}
							</div>
						))}
					</div>
				)}
			</div>
		);
	}
	return null;
}
