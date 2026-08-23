import StatCard from '../../dashboard/components/StatCard';
import { currencies } from '../../bookings/constants/currencies';
import type { CurrencyTotals } from '../utils/metricsTypes';

type RevenueStatCardsProps = {
    totalsByCurrency: CurrencyTotals;
};

const ACCENTS: ('amber' | 'blue')[] = ['amber', 'blue'];

function currencySymbol(code: string): string {
    return currencies.find((c) => c.code === code)?.symbol ?? code;
}

function RevenueStatCards({ totalsByCurrency }: RevenueStatCardsProps) {
    const currencyCodes = Object.keys(totalsByCurrency).sort((a, b) => {
        // LKR and USD lead (the two currencies actually used across the app),
        // anything else (an imported oddity) sorts alphabetically after them.
        const priority = (code: string) => (code === 'LKR' ? 0 : code === 'USD' ? 1 : 2);
        return priority(a) - priority(b) || a.localeCompare(b);
    });

    const totalBookings = Object.values(totalsByCurrency).reduce((sum, t) => sum + t.bookingCount, 0);

    if (currencyCodes.length === 0) {
        return (
            <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground shadow-sm">
                No confirmed revenue for the current filters.
            </div>
        );
    }

    return (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {currencyCodes.map((code, i) => {
                const totals = totalsByCurrency[code];
                const symbol = currencySymbol(code);
                return (
                    <StatCard
                        key={code}
                        label={`Revenue (${code})`}
                        value={Math.round(totals.revenue)}
                        formatValue={(v) => `${symbol} ${v.toLocaleString()}`}
                        caption={`${totals.bookingCount} booking${totals.bookingCount === 1 ? '' : 's'}`}
                        accent={ACCENTS[i % ACCENTS.length]}
                    />
                );
            })}
            <StatCard
                label="Total Confirmed Bookings"
                value={totalBookings}
                accent="blue"
            />
        </div>
    );
}

export default RevenueStatCards;
