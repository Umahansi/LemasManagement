// A booking row already normalized to a common shape, regardless of whether
// it came from the live GET /bookings API or a session-only Excel import.
// Everything downstream (useRevenueMetrics, the breakdown tables, the
// exporters) works off this shape rather than either source's raw fields.
export type NormalizedRow = {
    id: string;
    origin: 'live' | 'imported';
    propertyId: string | null;
    propertyTitle: string;
    guestCountry: string;
    currency: string;
    totalPrice: number;
    status: string;
    sourceTag: string;
    checkIn: string;
    checkOut: string;
};

export type WindowMode = 'thisMonth' | 'thisYear' | 'custom' | 'allTime';
export type Granularity = 'month' | 'year';

export type RevenueFilters = {
    propertyId: string | 'all';
    windowMode: WindowMode;
    customStart?: string;
    customEnd?: string;
    granularity: Granularity;
    sources: string[];
    countries: string[];
    includeImported: boolean;
};

export type CurrencyTotals = Record<string, { revenue: number; bookingCount: number }>;

export type TrendBucket = {
    key: string;
    label: string;
    totalsByCurrency: CurrencyTotals;
};

export type BreakdownEntry = {
    name: string;
    totalsByCurrency: CurrencyTotals;
    count: number;
};

export type RevenueMetricsResult = {
    filteredRows: NormalizedRow[];
    totalsByCurrency: CurrencyTotals;
    trend: TrendBucket[];
    bySource: BreakdownEntry[];
    byCountry: BreakdownEntry[];
    byProperty: BreakdownEntry[];
    importedCount: number;
    availableCountries: string[];
};
