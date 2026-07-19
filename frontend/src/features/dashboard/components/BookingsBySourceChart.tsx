import { motion } from 'framer-motion';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useChartPalette } from '../utils/chartPalette';

type SourcePoint = { source: string; count: number };

function CustomTooltip({ active, payload }: any) {
    if (!active || !payload?.length) return null;
    const point: SourcePoint = payload[0].payload;
    return (
        <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-lg">
            <p className="font-medium text-popover-foreground">{point.source}</p>
            <p className="mt-0.5 text-muted-foreground">{point.count} booking{point.count === 1 ? '' : 's'}</p>
        </div>
    );
}

const containerVariants = { hidden: { opacity: 0, y: 16 }, show: { opacity: 1, y: 0 } };

function BookingsBySourceChart({ data }: { data: SourcePoint[] }) {
    const palette = useChartPalette();
    const maxCount = Math.max(1, ...data.map((d) => d.count));

    return (
        <motion.div variants={containerVariants} className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <p className="text-sm font-semibold text-foreground">Bookings by Source</p>
            <p className="text-xs text-muted-foreground">All time</p>

            <div className="mt-4 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data} margin={{ left: -16, right: 8, top: 8, bottom: 0 }}>
                        <CartesianGrid vertical={false} stroke="var(--color-border)" />
                        <XAxis
                            dataKey="source"
                            tickLine={false}
                            axisLine={false}
                            tick={{ fill: 'var(--color-muted-foreground)', fontSize: 11 }}
                            interval={0}
                        />
                        <YAxis
                            tickLine={false}
                            axisLine={false}
                            width={32}
                            allowDecimals={false}
                            tick={{ fill: 'var(--color-muted-foreground)', fontSize: 11 }}
                        />
                        <Tooltip content={<CustomTooltip />} cursor={{ fill: 'var(--color-muted)' }} />
                        <Bar dataKey="count" radius={[4, 4, 0, 0]} isAnimationActive animationDuration={900} animationEasing="ease-out">
                            {data.map((entry) => (
                                <Cell
                                    key={entry.source}
                                    // Leading source gets the accent hue; the rest stay a neutral
                                    // gray so color reads as "highlighted", not as a second category.
                                    fill={entry.count === maxCount ? palette.amber : 'var(--color-muted-foreground)'}
                                    fillOpacity={entry.count === maxCount ? 1 : 0.35}
                                />
                            ))}
                        </Bar>
                    </BarChart>
                </ResponsiveContainer>
            </div>
        </motion.div>
    );
}

export default BookingsBySourceChart;
