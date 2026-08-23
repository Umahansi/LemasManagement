import { motion } from 'framer-motion';
import { Area, AreaChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useChartPalette } from '../../dashboard/utils/chartPalette';
import { currencies } from '../../bookings/constants/currencies';
import type { TrendBucket } from '../utils/metricsTypes';

type RevenueTrendChartProps = {
    trend: TrendBucket[];
    granularityLabel: string;
};

function currencySymbol(code: string): string {
    return currencies.find((c) => c.code === code)?.symbol ?? code;
}

type TooltipEntry = { dataKey?: string | number; value?: string | number };
type CustomTooltipProps = { active?: boolean; payload?: TooltipEntry[]; label?: string };

function CustomTooltip({ active, payload, label }: CustomTooltipProps) {
    if (!active || !payload?.length) return null;
    return (
        <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-lg">
            <p className="font-medium text-popover-foreground">{label}</p>
            {payload.map((entry) => (
                <p key={String(entry.dataKey)} className="mt-0.5 text-muted-foreground">
                    {currencySymbol(String(entry.dataKey))} {Number(entry.value).toLocaleString()}
                </p>
            ))}
        </div>
    );
}

const containerVariants = { hidden: { opacity: 0, y: 16 }, show: { opacity: 1, y: 0 } };

// Cycles through the app's two-tone chart palette (amber/blue) for the first
// two currencies - the vast majority of the time that's LKR and USD, the
// only two currencies this app otherwise deals in. Anything beyond that
// (only possible via an imported spreadsheet with an odd currency) falls
// back to a neutral tone so it still renders distinctly.
function seriesColor(index: number, palette: { amber: string; blue: string }): string {
    if (index === 0) return palette.amber;
    if (index === 1) return palette.blue;
    return 'var(--color-muted-foreground)';
}

function RevenueTrendChart({ trend, granularityLabel }: RevenueTrendChartProps) {
    const palette = useChartPalette();

    const currencyCodes = Array.from(
        new Set(trend.flatMap((bucket) => Object.keys(bucket.totalsByCurrency)))
    ).sort((a, b) => {
        const priority = (code: string) => (code === 'LKR' ? 0 : code === 'USD' ? 1 : 2);
        return priority(a) - priority(b) || a.localeCompare(b);
    });

    const data = trend.map((bucket) => {
        const point: Record<string, string | number> = { label: bucket.label };
        currencyCodes.forEach((code) => {
            point[code] = bucket.totalsByCurrency[code]?.revenue ?? 0;
        });
        return point;
    });

    return (
        <motion.div
            variants={containerVariants}
            className="rounded-xl border border-border bg-card p-4 shadow-sm sm:col-span-2"
        >
            <div className="flex items-baseline justify-between">
                <div>
                    <p className="text-sm font-semibold text-foreground">Revenue Trend</p>
                    <p className="text-xs text-muted-foreground">Confirmed bookings by check-in {granularityLabel}</p>
                </div>
            </div>

            <div className="mt-4 h-64 w-full">
                {data.length === 0 || currencyCodes.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                        No data for the current filters.
                    </div>
                ) : (
                    <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={data} margin={{ left: -16, right: 8, top: 8, bottom: 0 }}>
                            <defs>
                                {currencyCodes.map((code, i) => (
                                    <linearGradient key={code} id={`revenue-fill-${code}`} x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" stopColor={seriesColor(i, palette)} stopOpacity={0.35} />
                                        <stop offset="100%" stopColor={seriesColor(i, palette)} stopOpacity={0} />
                                    </linearGradient>
                                ))}
                            </defs>
                            <CartesianGrid vertical={false} stroke="var(--color-border)" />
                            <XAxis
                                dataKey="label"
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
                            <Tooltip content={<CustomTooltip />} cursor={{ stroke: 'var(--color-border)', strokeWidth: 1 }} />
                            <Legend wrapperStyle={{ fontSize: 11 }} />
                            {currencyCodes.map((code, i) => (
                                <Area
                                    key={code}
                                    type="monotone"
                                    dataKey={code}
                                    name={code}
                                    stroke={seriesColor(i, palette)}
                                    strokeWidth={2}
                                    fill={`url(#revenue-fill-${code})`}
                                    isAnimationActive
                                    animationDuration={1100}
                                    animationEasing="ease-out"
                                    dot={false}
                                    activeDot={{ r: 4, fill: seriesColor(i, palette), stroke: 'var(--color-card)', strokeWidth: 2 }}
                                />
                            ))}
                        </AreaChart>
                    </ResponsiveContainer>
                )}
            </div>
        </motion.div>
    );
}

export default RevenueTrendChart;
