import DateRangeCalendar from '../../properties/components/DateRangeCalendar';
import { availableGranularities } from '../utils/dateWindows';
import type { Granularity, WindowMode } from '../utils/metricsTypes';

type DateRangeControlsProps = {
    windowMode: WindowMode;
    onWindowModeChange: (mode: WindowMode) => void;
    customStart: string;
    customEnd: string;
    onCustomRangeChange: (start: string, end: string) => void;
    granularity: Granularity;
    onGranularityChange: (granularity: Granularity) => void;
};

const WINDOW_OPTIONS: { value: WindowMode; label: string }[] = [
    { value: 'thisMonth', label: 'This Month' },
    { value: 'thisYear', label: 'This Year' },
    { value: 'custom', label: 'Custom' },
    { value: 'allTime', label: 'All Time' },
];

const GRANULARITY_OPTIONS: { value: Granularity; label: string }[] = [
    { value: 'month', label: 'Monthly' },
    { value: 'year', label: 'Yearly' },
];

function segmentButtonClass(active: boolean): string {
    return [
        'h-9 shrink-0 rounded-lg border px-3 text-sm font-medium shadow-sm transition',
        active
            ? 'border-ring bg-accent text-accent-foreground'
            : 'border-border bg-card text-foreground hover:border-ring',
    ].join(' ');
}

function DateRangeControls({
    windowMode,
    onWindowModeChange,
    customStart,
    customEnd,
    onCustomRangeChange,
    granularity,
    onGranularityChange,
}: DateRangeControlsProps) {
    const allowedGranularities = availableGranularities(windowMode);

    return (
        <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
                <div className="flex flex-wrap gap-1.5">
                    {WINDOW_OPTIONS.map((opt) => (
                        <button
                            key={opt.value}
                            type="button"
                            onClick={() => onWindowModeChange(opt.value)}
                            className={segmentButtonClass(windowMode === opt.value)}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>

                <div className="flex flex-wrap gap-1.5">
                    {GRANULARITY_OPTIONS.filter((opt) => allowedGranularities.includes(opt.value)).map((opt) => (
                        <button
                            key={opt.value}
                            type="button"
                            onClick={() => onGranularityChange(opt.value)}
                            className={segmentButtonClass(granularity === opt.value)}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>
            </div>

            {windowMode === 'custom' && (
                <DateRangeCalendar
                    checkIn={customStart}
                    checkOut={customEnd}
                    onChange={onCustomRangeChange}
                />
            )}
        </div>
    );
}

export default DateRangeControls;
