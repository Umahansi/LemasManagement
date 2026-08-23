import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { motion } from 'framer-motion';
import { getProperties } from '../../properties/services/propertyService';
import { getBookings } from '../../bookings/services/bookingService';
import useRevenueMetrics, { type LiveBooking, type LiveProperty } from '../hooks/useRevenueMetrics';
import RevenueFiltersBar from '../components/RevenueFiltersBar';
import RevenueStatCards from '../components/RevenueStatCards';
import RevenueTrendChart from '../components/RevenueTrendChart';
import BreakdownTable from '../components/BreakdownTable';
import ImportedDataPanel from '../components/ImportedDataPanel';
import ExportControls from '../components/ExportControls';
import type { ImportError } from '../utils/excelImport';
import type { NormalizedRow, RevenueFilters } from '../utils/metricsTypes';

const DEFAULT_FILTERS: RevenueFilters = {
    propertyId: 'all',
    windowMode: 'thisMonth',
    granularity: 'month',
    sources: [],
    countries: [],
    includeImported: true,
};

const pageVariants = {
    hidden: {},
    show: { transition: { staggerChildren: 0.08 } },
};

function sanitizeForFileName(value: string): string {
    return value.replace(/[\\/:*?"<>|]/g, '').trim().replace(/\s+/g, '-');
}

function RevenueMetricsPage() {
    const [properties, setProperties] = useState<LiveProperty[]>([]);
    const [bookings, setBookings] = useState<LiveBooking[]>([]);
    const [loading, setLoading] = useState(true);

    const [filters, setFilters] = useState<RevenueFilters>(DEFAULT_FILTERS);
    const [importedRows, setImportedRows] = useState<NormalizedRow[]>([]);
    const [importErrors, setImportErrors] = useState<ImportError[]>([]);

    useEffect(() => {
        const load = async () => {
            setLoading(true);
            const [propertyData, bookingData] = await Promise.all([getProperties(), getBookings()]);
            setProperties(propertyData);
            setBookings(bookingData);
            setLoading(false);
        };
        load();
    }, []);

    const result = useRevenueMetrics(bookings, properties, importedRows, filters);

    const propertyLabel = useMemo(() => {
        if (filters.propertyId === 'all') return 'All Properties';
        return properties.find((p) => p._id === filters.propertyId)?.title ?? 'Unknown Property';
    }, [filters.propertyId, properties]);

    const granularityLabel = filters.granularity === 'month' ? 'month' : 'year';

    const handleImportComplete = (rows: NormalizedRow[], errors: ImportError[]) => {
        setImportedRows(rows);
        setImportErrors(errors);
        if (rows.length > 0) {
            setFilters((prev) => ({ ...prev, includeImported: true }));
        }
    };

    const handleClearImported = () => {
        setImportedRows([]);
        setImportErrors([]);
    };

    const handleExportExcel = async () => {
        const { exportRevenueMetricsToExcel } = await import('../utils/excelExport');
        await exportRevenueMetricsToExcel(result, filters, propertyLabel);
    };

    const handleExportPdf = async () => {
        const { buildRevenueMetricsPdf, downloadPdf } = await import('../utils/pdfExport');
        const bytes = await buildRevenueMetricsPdf(result, filters, propertyLabel);
        const timestamp = format(new Date(), 'yyyyMMdd-HHmmss');
        downloadPdf(bytes, `revenue-metrics-${sanitizeForFileName(propertyLabel)}-${timestamp}.pdf`);
    };

    if (loading) return <div className="p-4 text-muted-foreground">Loading revenue metrics...</div>;

    return (
        <motion.div
            variants={pageVariants}
            initial="hidden"
            animate="show"
            className="flex flex-col gap-4 p-4 sm:p-6"
        >
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-lg font-semibold text-foreground">Revenue Metrics</h1>
                    <p className="text-sm text-muted-foreground">
                        Confirmed booking revenue by property, time period, source, and guest country.
                    </p>
                </div>
                <ExportControls onExportExcel={handleExportExcel} onExportPdf={handleExportPdf} />
            </div>

            <RevenueFiltersBar
                filters={filters}
                onFiltersChange={setFilters}
                properties={properties}
                availableCountries={result.availableCountries}
            />

            <ImportedDataPanel
                properties={properties}
                importedCount={result.importedCount}
                errors={importErrors}
                includeImported={filters.includeImported}
                onIncludeImportedChange={(includeImported) => setFilters((prev) => ({ ...prev, includeImported }))}
                onImportComplete={handleImportComplete}
                onClear={handleClearImported}
            />

            <RevenueStatCards totalsByCurrency={result.totalsByCurrency} />

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                <RevenueTrendChart trend={result.trend} granularityLabel={granularityLabel} />
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                <BreakdownTable title="Revenue by Source" nameHeader="Source" entries={result.bySource} />
                <BreakdownTable title="Revenue by Country" nameHeader="Country" entries={result.byCountry} />
                <BreakdownTable title="Revenue by Property" nameHeader="Property" entries={result.byProperty} />
            </div>
        </motion.div>
    );
}

export default RevenueMetricsPage;
