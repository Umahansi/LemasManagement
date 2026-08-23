import { motion } from 'framer-motion';
import { currencies } from '../../bookings/constants/currencies';
import type { BreakdownEntry } from '../utils/metricsTypes';

type BreakdownTableProps = {
    title: string;
    nameHeader: string;
    entries: BreakdownEntry[];
};

function currencySymbol(code: string): string {
    return currencies.find((c) => c.code === code)?.symbol ?? code;
}

const containerVariants = { hidden: { opacity: 0, y: 16 }, show: { opacity: 1, y: 0 } };

// Generic {name, per-currency totals, count} table - used as-is for the
// Source / Country / Property breakdowns. Currency columns are derived from
// whichever currencies actually appear across `entries`, so it never blends
// LKR and USD into one number.
function BreakdownTable({ title, nameHeader, entries }: BreakdownTableProps) {
    const currencyCodes = Array.from(
        new Set(entries.flatMap((e) => Object.keys(e.totalsByCurrency)))
    ).sort((a, b) => {
        const priority = (code: string) => (code === 'LKR' ? 0 : code === 'USD' ? 1 : 2);
        return priority(a) - priority(b) || a.localeCompare(b);
    });

    return (
        <motion.div variants={containerVariants} className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <p className="text-sm font-semibold text-foreground">{title}</p>

            <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[420px] border-collapse">
                    <thead>
                        <tr className="text-left text-xs text-muted-foreground">
                            <th className="pb-2 font-medium">{nameHeader}</th>
                            {currencyCodes.map((code) => (
                                <th key={code} className="pb-2 text-right font-medium">Revenue ({code})</th>
                            ))}
                            <th className="pb-2 text-right font-medium">Bookings</th>
                        </tr>
                    </thead>
                    <tbody>
                        {entries.map((entry) => (
                            <tr key={entry.name} className="border-t border-border">
                                <td className="py-2 text-sm font-medium text-foreground">{entry.name}</td>
                                {currencyCodes.map((code) => {
                                    const t = entry.totalsByCurrency[code];
                                    return (
                                        <td key={code} className="py-2 text-right text-sm tabular-nums text-muted-foreground">
                                            {t ? `${currencySymbol(code)} ${t.revenue.toLocaleString()}` : '-'}
                                        </td>
                                    );
                                })}
                                <td className="py-2 text-right text-sm tabular-nums text-foreground">{entry.count}</td>
                            </tr>
                        ))}
                        {entries.length === 0 && (
                            <tr>
                                <td colSpan={currencyCodes.length + 2} className="py-4 text-center text-sm text-muted-foreground">
                                    No data for the current filters.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </motion.div>
    );
}

export default BreakdownTable;
