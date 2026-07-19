import { motion } from 'framer-motion';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useChartPalette } from '../utils/chartPalette';

type RevenuePoint = { month: string; revenue: number };

type RevenueTrendChartProps = {
    data: RevenuePoint[];
    currencySymbol: string;
    hasNonLkrBookings: boolean;
};

function CustomTooltip({ active, payload, currencySymbol }: any) {
    if (!active || !payload?.length) return null;
    const point: RevenuePoint = payload[0].payload;
    return (
        <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-lg">
            <p className="font-medium text-popover-foreground">{point.month}</p>
            <p className="mt-0.5 text-muted-foreground">
                {currencySymbol} {point.revenue.toLocaleString()}
            </p>
        </div>
    );
}

const containerVariants = { hidden: { opacity: 0, y: 16 }, show: { opacity: 1, y: 0 } };

function RevenueTrendChart({ data, currencySymbol, hasNonLkrBookings }: RevenueTrendChartProps) {
    const palette = useChartPalette();

    return (
        <motion.div
            variants={containerVariants}
            className="rounded-xl border border-border bg-card p-4 shadow-sm sm:col-span-2"
        >
            <div className="flex items-baseline justify-between">
                <div>
                    <p className="text-sm font-semibold text-foreground">Revenue - Last 6 Months</p>
                    <p className="text-xs text-muted-foreground">
                        Confirmed bookings by check-in month{hasNonLkrBookings ? ' - LKR only' : ''}
                    </p>
                </div>
            </div>

            <div className="mt-4 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data} margin={{ left: -16, right: 8, top: 8, bottom: 0 }}>
                        <defs>
                            <linearGradient id="revenue-fill" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor={palette.amber} stopOpacity={0.35} />
                                <stop offset="100%" stopColor={palette.amber} stopOpacity={0} />
                            </linearGradient>
                        </defs>
                        <CartesianGrid vertical={false} stroke="var(--color-border)" />
                        <XAxis
                            dataKey="month"
                            tickLine={false}
                            axisLine={false}
                            tick={{ fill: 'var(--color-muted-foreground)', fontSize: 11 }}
                        />
                        <YAxis
                            tickLine={false}
                            axisLine={false}
                            width={48}
                            tick={{ fill: 'var(--color-muted-foreground)', fontSize: 11 }}
                            tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v))}
                        />
                        <Tooltip content={<CustomTooltip currencySymbol={currencySymbol} />} cursor={{ stroke: 'var(--color-border)', strokeWidth: 1 }} />
                        <Area
                            type="monotone"
                            dataKey="revenue"
                            stroke={palette.amber}
                            strokeWidth={2}
                            fill="url(#revenue-fill)"
                            isAnimationActive
                            animationDuration={1100}
                            animationEasing="ease-out"
                            dot={false}
                            activeDot={{ r: 4, fill: palette.amber, stroke: 'var(--color-card)', strokeWidth: 2 }}
                        />
                    </AreaChart>
                </ResponsiveContainer>
            </div>
        </motion.div>
    );
}

export default RevenueTrendChart;
