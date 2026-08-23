import MultiSelectDropdown from '../../../shared/components/MultiSelectDropdown';
import { BOOKING_SOURCES } from '../../../shared/utils/bookingSource';
import DateRangeControls from './DateRangeControls';
import type { Granularity, RevenueFilters, WindowMode } from '../utils/metricsTypes';

type Property = { _id: string; title: string };

type RevenueFiltersBarProps = {
    filters: RevenueFilters;
    onFiltersChange: (filters: RevenueFilters) => void;
    properties: Property[];
    availableCountries: string[];
};

const SOURCE_OPTIONS = [...BOOKING_SOURCES, 'Other'].map((s) => ({ value: s, label: s }));

function RevenueFiltersBar({ filters, onFiltersChange, properties, availableCountries }: RevenueFiltersBarProps) {
    const countryOptions = availableCountries.map((c) => ({ value: c, label: c }));

    const patch = (partial: Partial<RevenueFilters>) => onFiltersChange({ ...filters, ...partial });

    const handleWindowModeChange = (windowMode: WindowMode) => {
        // Whenever the window changes to something that doesn't offer the
        // currently-selected granularity (e.g. leaving This Month's forced
        // Monthly for a mode that can't show Yearly), fall back to Monthly
        // rather than leaving an invalid combination selected.
        const nextGranularity: Granularity = windowMode === 'thisMonth' ? 'month' : filters.granularity;
        patch({ windowMode, granularity: nextGranularity });
    };

    return (
        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,220px)_1fr]">
                <div className="space-y-1">
                    <label className="text-sm font-medium text-foreground">Property</label>
                    <select
                        value={filters.propertyId}
                        onChange={(e) => patch({ propertyId: e.target.value })}
                        className="w-full rounded-lg border border-input px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                        <option value="all">All Properties</option>
                        {properties.map((p) => (
                            <option key={p._id} value={p._id}>{p.title}</option>
                        ))}
                    </select>
                </div>

                <DateRangeControls
                    windowMode={filters.windowMode}
                    onWindowModeChange={handleWindowModeChange}
                    customStart={filters.customStart ?? ''}
                    customEnd={filters.customEnd ?? ''}
                    onCustomRangeChange={(start, end) => patch({ customStart: start, customEnd: end })}
                    granularity={filters.granularity}
                    onGranularityChange={(granularity) => patch({ granularity })}
                />
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <MultiSelectDropdown
                    label="Source"
                    options={SOURCE_OPTIONS}
                    selected={filters.sources}
                    onChange={(sources) => patch({ sources })}
                    placeholder="All Sources"
                />
                <MultiSelectDropdown
                    label="Guest Country"
                    options={countryOptions}
                    selected={filters.countries}
                    onChange={(countries) => patch({ countries })}
                    placeholder="All Countries"
                />
            </div>
        </div>
    );
}

export default RevenueFiltersBar;
