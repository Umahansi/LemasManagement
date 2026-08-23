import {
    differenceInCalendarMonths,
    eachMonthOfInterval,
    eachYearOfInterval,
    endOfMonth,
    endOfYear,
    format,
    parseISO,
    startOfMonth,
    startOfYear,
} from 'date-fns';
import type { Granularity, NormalizedRow, TrendBucket, WindowMode } from './metricsTypes';

export type DateBounds = { start: Date | null; end: Date | null };

/** Resolves a filters window mode (+ custom bounds, when relevant) to concrete Date bounds. `null` on either side means "unbounded". */
export function resolveWindowBounds(
    windowMode: WindowMode,
    customStart: string | undefined,
    customEnd: string | undefined,
    now: Date
): DateBounds {
    switch (windowMode) {
        case 'thisMonth':
            return { start: startOfMonth(now), end: endOfMonth(now) };
        case 'thisYear':
            return { start: startOfYear(now), end: endOfYear(now) };
        case 'custom':
            return {
                start: customStart ? parseISO(customStart) : null,
                end: customEnd ? parseISO(customEnd) : null,
            };
        case 'allTime':
            return { start: null, end: null };
    }
}

/** Which granularity options make sense to offer for a given window mode - a single-month window has nothing meaningful to show yearly. */
export function availableGranularities(windowMode: WindowMode): Granularity[] {
    return windowMode === 'thisMonth' ? ['month'] : ['month', 'year'];
}

/**
 * Derives min/max checkIn across a row set - used to give the "All Time"
 * window concrete bounds for bucket generation (rather than null/null, which
 * can't be iterated). Returns null/null when there are no rows at all.
 */
export function deriveRowBounds(rows: NormalizedRow[]): DateBounds {
    if (rows.length === 0) return { start: null, end: null };
    let min = parseISO(rows[0].checkIn);
    let max = min;
    for (const row of rows) {
        const d = parseISO(row.checkIn);
        if (d < min) min = d;
        if (d > max) max = d;
    }
    return { start: min, end: max };
}

/**
 * Picks a sensible default granularity for a resolved window: This Month is
 * always Monthly, This Year defaults to Monthly, and Custom/All Time default
 * to Yearly once the span exceeds ~18 months (keeps the trend chart legible)
 * else Monthly. The user can always override via the granularity control.
 */
export function suggestGranularity(windowMode: WindowMode, bounds: DateBounds): Granularity {
    if (windowMode === 'thisMonth' || windowMode === 'thisYear') return 'month';
    if (!bounds.start || !bounds.end) return 'month';
    const spanMonths = differenceInCalendarMonths(bounds.end, bounds.start);
    return spanMonths > 18 ? 'year' : 'month';
}

export function bucketKeyForDate(date: Date, granularity: Granularity): string {
    return granularity === 'month' ? format(date, 'yyyy-MM') : format(date, 'yyyy');
}

/** Builds the (empty, revenue-less) bucket shells for the trend chart across the resolved bounds - the hook fills in totalsByCurrency per row afterward. */
export function buildTrendBuckets(bounds: DateBounds, granularity: Granularity): TrendBucket[] {
    if (!bounds.start || !bounds.end) return [];
    const start = granularity === 'month' ? startOfMonth(bounds.start) : startOfYear(bounds.start);
    const end = granularity === 'month' ? startOfMonth(bounds.end) : startOfYear(bounds.end);
    if (start > end) return [];

    const points = granularity === 'month'
        ? eachMonthOfInterval({ start, end })
        : eachYearOfInterval({ start, end });

    return points.map((d) => ({
        key: bucketKeyForDate(d, granularity),
        label: granularity === 'month' ? format(d, 'MMM yyyy') : format(d, 'yyyy'),
        totalsByCurrency: {},
    }));
}
