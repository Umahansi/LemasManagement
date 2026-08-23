import { useMemo } from 'react';
import { parseISO } from 'date-fns';
import { countries } from '../../../shared/constants/countries';
import { canonicalizeSource } from '../../../shared/utils/bookingSource';
import {
    bucketKeyForDate,
    buildTrendBuckets,
    deriveRowBounds,
    resolveWindowBounds,
    type DateBounds,
} from '../utils/dateWindows';
import type {
    BreakdownEntry,
    CurrencyTotals,
    NormalizedRow,
    RevenueFilters,
    RevenueMetricsResult,
} from '../utils/metricsTypes';

export type LiveBooking = {
    _id: string;
    propertyId: string;
    guestCountry?: string;
    checkIn: string;
    checkOut: string;
    source?: string;
    status?: string;
    totalPrice?: number;
    currency?: string;
};

export type LiveProperty = { _id: string; title: string };

// Live bookings store guestCountry as an ISO country code (see
// CountryPhoneField.tsx / shared/constants/countries.ts) - resolve it to a
// display name for the country breakdown, falling back to the raw code for
// anything not in the list rather than dropping it.
function countryCodeToName(code: string | undefined | null): string {
    if (!code) return '';
    return countries.find((c) => c.code === code)?.name ?? code;
}

function normalizeLiveBooking(booking: LiveBooking, propertyMap: Record<string, LiveProperty | undefined>): NormalizedRow {
    return {
        id: booking._id,
        origin: 'live',
        propertyId: booking.propertyId ?? null,
        propertyTitle: propertyMap[booking.propertyId]?.title ?? 'Unknown Property',
        guestCountry: countryCodeToName(booking.guestCountry),
        currency: booking.currency || 'LKR',
        totalPrice: booking.totalPrice ?? 0,
        status: booking.status || '',
        sourceTag: canonicalizeSource(booking.source),
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
    };
}

function withinBounds(dateStr: string, bounds: DateBounds): boolean {
    if (!bounds.start && !bounds.end) return true;
    const date = parseISO(dateStr);
    if (bounds.start && date < bounds.start) return false;
    if (bounds.end && date > bounds.end) return false;
    return true;
}

function addToCurrencyTotals(totals: CurrencyTotals, row: NormalizedRow): void {
    const bucket = totals[row.currency] ?? { revenue: 0, bookingCount: 0 };
    bucket.revenue += row.totalPrice;
    bucket.bookingCount += 1;
    totals[row.currency] = bucket;
}

function groupByCurrency(rows: NormalizedRow[]): CurrencyTotals {
    const totals: CurrencyTotals = {};
    rows.forEach((row) => addToCurrencyTotals(totals, row));
    return totals;
}

function groupBy(rows: NormalizedRow[], keyFn: (row: NormalizedRow) => string): BreakdownEntry[] {
    const map = new Map<string, BreakdownEntry>();
    rows.forEach((row) => {
        const name = keyFn(row) || 'Unknown';
        const entry = map.get(name) ?? { name, totalsByCurrency: {}, count: 0 };
        addToCurrencyTotals(entry.totalsByCurrency, row);
        entry.count += 1;
        map.set(name, entry);
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function useRevenueMetrics(
    liveBookings: LiveBooking[],
    properties: LiveProperty[],
    importedRows: NormalizedRow[],
    filters: RevenueFilters
): RevenueMetricsResult {
    // Captured once so bounds/derivations stay stable across re-renders that
    // don't change the underlying data or filters.
    const now = useMemo(() => new Date(), []);

    const propertyMap = useMemo(() => {
        const map: Record<string, LiveProperty | undefined> = {};
        properties.forEach((p) => { map[p._id] = p; });
        return map;
    }, [properties]);

    const normalizedLive = useMemo(
        () => liveBookings.map((b) => normalizeLiveBooking(b, propertyMap)),
        [liveBookings, propertyMap]
    );

    const mergedRows = useMemo(
        () => (filters.includeImported ? [...normalizedLive, ...importedRows] : normalizedLive),
        [normalizedLive, importedRows, filters.includeImported]
    );

    const windowBounds = useMemo(
        () => resolveWindowBounds(filters.windowMode, filters.customStart, filters.customEnd, now),
        [filters.windowMode, filters.customStart, filters.customEnd, now]
    );

    const filteredRows = useMemo(() => {
        return mergedRows.filter((row) => {
            if (row.status !== 'Confirmed') return false;
            if (filters.propertyId !== 'all' && row.propertyId !== filters.propertyId) return false;
            if (!withinBounds(row.checkIn, windowBounds)) return false;
            if (filters.sources.length > 0 && !filters.sources.includes(row.sourceTag)) return false;
            if (filters.countries.length > 0 && !filters.countries.includes(row.guestCountry)) return false;
            return true;
        });
    }, [mergedRows, filters.propertyId, windowBounds, filters.sources, filters.countries]);

    const totalsByCurrency = useMemo(() => groupByCurrency(filteredRows), [filteredRows]);

    const trend = useMemo(() => {
        // allTime (and any custom range missing a side) has no concrete
        // bounds to iterate - derive them from the filtered rows' own
        // checkIn dates instead so the chart still has a real span. Yields
        // an empty bucket list (not a crash) when there are zero rows.
        const effectiveBounds: DateBounds =
            windowBounds.start && windowBounds.end ? windowBounds : deriveRowBounds(filteredRows);
        const buckets = buildTrendBuckets(effectiveBounds, filters.granularity);
        if (buckets.length === 0) return buckets;

        const bucketByKey = new Map(buckets.map((b) => [b.key, b]));
        filteredRows.forEach((row) => {
            const key = bucketKeyForDate(parseISO(row.checkIn), filters.granularity);
            const bucket = bucketByKey.get(key);
            if (bucket) addToCurrencyTotals(bucket.totalsByCurrency, row);
        });
        return buckets;
    }, [filteredRows, windowBounds, filters.granularity]);

    const bySource = useMemo(() => groupBy(filteredRows, (r) => r.sourceTag), [filteredRows]);
    const byCountry = useMemo(() => groupBy(filteredRows, (r) => r.guestCountry), [filteredRows]);
    const byProperty = useMemo(() => groupBy(filteredRows, (r) => r.propertyTitle), [filteredRows]);

    const availableCountries = useMemo(() => {
        const set = new Set<string>();
        mergedRows.forEach((r) => {
            if (r.guestCountry) set.add(r.guestCountry);
        });
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }, [mergedRows]);

    return {
        filteredRows,
        totalsByCurrency,
        trend,
        bySource,
        byCountry,
        byProperty,
        importedCount: importedRows.length,
        availableCountries,
    };
}

export default useRevenueMetrics;
