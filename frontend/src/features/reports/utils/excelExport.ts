import { format } from 'date-fns';
import type { CurrencyTotals, RevenueFilters, RevenueMetricsResult } from './metricsTypes';

function currencyRows(totals: CurrencyTotals): Record<string, string | number>[] {
    return Object.entries(totals).map(([currency, t]) => ({
        Currency: currency,
        Revenue: t.revenue,
        Bookings: t.bookingCount,
    }));
}

function windowLabel(filters: RevenueFilters): string {
    switch (filters.windowMode) {
        case 'thisMonth': return 'This Month';
        case 'thisYear': return 'This Year';
        case 'custom': return `${filters.customStart ?? '?'} to ${filters.customEnd ?? '?'}`;
        case 'allTime': return 'All Time';
    }
}

function sanitizeForFileName(value: string): string {
    return value.replace(/[\\/:*?"<>|]/g, '').trim().replace(/\s+/g, '-');
}

/**
 * Builds and immediately downloads (via XLSX.writeFile) a multi-sheet Excel
 * export of the current Revenue Metrics view: a Summary sheet with the
 * filter description and per-currency totals, a long-format Trend sheet, one
 * sheet per breakdown (Source/Country/Property), and a raw Bookings sheet
 * carrying every filtered row (including its Live/Imported origin, for
 * traceability back to whether it came from the live API or a session-only
 * import).
 */
export async function exportRevenueMetricsToExcel(
    result: RevenueMetricsResult,
    filters: RevenueFilters,
    propertyLabel: string
): Promise<void> {
    const XLSX = await import('xlsx');

    const summaryHeader: Record<string, string>[] = [
        { Field: 'Property', Value: propertyLabel },
        { Field: 'Window', Value: windowLabel(filters) },
        { Field: 'Granularity', Value: filters.granularity === 'month' ? 'Monthly' : 'Yearly' },
        { Field: 'Sources', Value: filters.sources.length > 0 ? filters.sources.join(', ') : 'All' },
        { Field: 'Countries', Value: filters.countries.length > 0 ? filters.countries.join(', ') : 'All' },
        { Field: 'Imported data included', Value: filters.includeImported ? 'Yes' : 'No' },
        { Field: '', Value: '' },
        { Field: 'Totals by currency', Value: '' },
    ];
    const summarySheet = XLSX.utils.json_to_sheet(summaryHeader, { skipHeader: true });
    XLSX.utils.sheet_add_json(summarySheet, currencyRows(result.totalsByCurrency), {
        origin: -1,
        skipHeader: false,
    });

    const trendRows: Record<string, string | number>[] = [];
    result.trend.forEach((bucket) => {
        const currencies = Object.entries(bucket.totalsByCurrency);
        if (currencies.length === 0) {
            trendRows.push({ Bucket: bucket.label, Currency: '', Revenue: 0, Bookings: 0 });
            return;
        }
        currencies.forEach(([currency, t]) => {
            trendRows.push({ Bucket: bucket.label, Currency: currency, Revenue: t.revenue, Bookings: t.bookingCount });
        });
    });
    const trendSheet = XLSX.utils.json_to_sheet(trendRows);

    const breakdownSheet = (entries: RevenueMetricsResult['bySource']) => {
        const rows: Record<string, string | number>[] = [];
        entries.forEach((entry) => {
            Object.entries(entry.totalsByCurrency).forEach(([currency, t]) => {
                rows.push({ Name: entry.name, Currency: currency, Revenue: t.revenue, Bookings: t.bookingCount });
            });
        });
        return XLSX.utils.json_to_sheet(rows);
    };

    const bookingRows = result.filteredRows.map((row) => ({
        Origin: row.origin === 'live' ? 'Live' : 'Imported',
        Property: row.propertyTitle,
        'Guest Country': row.guestCountry,
        Source: row.sourceTag,
        Status: row.status,
        Currency: row.currency,
        'Total Price': row.totalPrice,
        'Check In': format(new Date(row.checkIn), 'yyyy-MM-dd'),
        'Check Out': format(new Date(row.checkOut), 'yyyy-MM-dd'),
    }));
    const bookingsSheet = XLSX.utils.json_to_sheet(bookingRows);

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary');
    XLSX.utils.book_append_sheet(workbook, trendSheet, 'Trend');
    XLSX.utils.book_append_sheet(workbook, breakdownSheet(result.bySource), 'By Source');
    XLSX.utils.book_append_sheet(workbook, breakdownSheet(result.byCountry), 'By Country');
    XLSX.utils.book_append_sheet(workbook, breakdownSheet(result.byProperty), 'By Property');
    XLSX.utils.book_append_sheet(workbook, bookingsSheet, 'Bookings');

    const timestamp = format(new Date(), 'yyyyMMdd-HHmmss');
    const fileName = `revenue-metrics-${sanitizeForFileName(propertyLabel)}-${filters.windowMode}-${timestamp}.xlsx`;
    XLSX.writeFile(workbook, fileName);
}
