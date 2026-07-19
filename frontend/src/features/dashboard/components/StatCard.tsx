import { motion } from 'framer-motion';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { useCountUp } from '../hooks/useCountUp';
import { useChartPalette } from '../utils/chartPalette';

type StatCardProps = {
    label: string;
    value: number;
    formatValue?: (value: number) => string;
    /** Percent change vs the previous period; omitted (not 0) when there's nothing to compare against. */
    trendPercent?: number | null;
    caption?: string;
    sparkline?: number[];
    accent?: 'amber' | 'blue';
    wide?: boolean;
};

const cardVariants = {
    hidden: { opacity: 0, y: 16 },
    show: { opacity: 1, y: 0 },
};

function StatCard({ label, value, formatValue, trendPercent, caption, sparkline, accent = 'amber', wide }: StatCardProps) {
    const animatedValue = useCountUp(value);
    const palette = useChartPalette();
    const accentColor = palette[accent];
    const isUp = (trendPercent ?? 0) >= 0;

    return (
        <motion.div
            variants={cardVariants}
            whileHover={{ y: -3, boxShadow: '0 10px 24px -12px rgba(0,0,0,0.25)' }}
            transition={{ type: 'spring', stiffness: 300, damping: 24 }}
            className={[
                'rounded-xl border border-border bg-card p-4 shadow-sm',
                wide ? 'sm:col-span-2' : '',
            ].join(' ')}
        >
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-xs font-medium text-muted-foreground">{label}</p>
                    <p className="mt-1.5 text-2xl font-semibold tabular-nums text-foreground">
                        {formatValue ? formatValue(animatedValue) : animatedValue.toLocaleString()}
                    </p>
                    {caption && <p className="mt-1 text-xs text-muted-foreground">{caption}</p>}
                </div>

                {sparkline && sparkline.length > 1 && (
                    <div className="h-10 w-20 shrink-0">
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={sparkline.map((v, i) => ({ i, v }))}>
                                <defs>
                                    <linearGradient id={`spark-${label}`} x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" stopColor={accentColor} stopOpacity={0.35} />
                                        <stop offset="100%" stopColor={accentColor} stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                <Area
                                    type="monotone"
                                    dataKey="v"
                                    stroke={accentColor}
                                    strokeWidth={2}
                                    fill={`url(#spark-${label})`}
                                    isAnimationActive
                                    animationDuration={900}
                                />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                )}
            </div>

            {trendPercent !== null && trendPercent !== undefined && (
                <div className="mt-3 flex items-center gap-1.5">
                    <span
                        className={[
                            'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
                            isUp ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700',
                        ].join(' ')}
                    >
                        {isUp ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                        {Math.abs(trendPercent).toFixed(1)}%
                    </span>
                    <span className="text-xs text-muted-foreground">vs last month</span>
                </div>
            )}
        </motion.div>
    );
}

export default StatCard;
