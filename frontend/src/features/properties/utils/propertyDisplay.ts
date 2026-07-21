export type UnitsSummary = {
    count: number
    activeCount: number
    availableToday: number | null
    priceMin: number | null
    priceMax: number | null
    syncedCount: number
    usesLegacyIcalFallback: boolean
}

const CURRENCY_PREFIX = 'Rs'

function formatAmount(value: number): string {
    return value.toLocaleString(undefined, { maximumFractionDigits: 0 })
}

/**
 * "Rs 20,000" for a single value (or when every unit matches), "Rs 20,000 –
 * 35,000" for a real range, "N/A" when nothing is known. priceMin/priceMax
 * already carry the legacy Property.price fallback from the backend for
 * properties whose units have no price of their own - this function doesn't
 * need to know about that fallback itself.
 */
export function formatPriceRange(summary?: UnitsSummary | null): string {
    if (!summary || summary.priceMin === null || summary.priceMax === null) return 'N/A'
    if (summary.priceMin === summary.priceMax) return `${CURRENCY_PREFIX} ${formatAmount(summary.priceMin)}`
    return `${CURRENCY_PREFIX} ${formatAmount(summary.priceMin)} – ${formatAmount(summary.priceMax)}`
}

/**
 * "2/2 available" for today - how many of a property's Active units have no
 * booking covering today. "N/A" when there are no active units to report on.
 * "Not available" when every Active unit is booked today - paired with
 * isFullyBookedToday so callers can style that case (e.g. in red).
 */
export function formatAvailability(summary?: UnitsSummary | null): string {
    if (!summary || summary.availableToday === null) return 'N/A'
    if (summary.availableToday === 0) return 'Not available'
    return `${summary.availableToday}/${summary.activeCount} available`
}

/**
 * True when a property has at least one Active unit and every one of them
 * is booked today (availableToday === 0) - the "fully booked" case
 * formatAvailability renders as "Not available".
 */
export function isFullyBookedToday(summary?: UnitsSummary | null): boolean {
    return summary?.availableToday === 0
}

/**
 * "All synced" / "3/4 synced" / "Synced via property feed" (the legacy
 * whole-property iCal fallback, when no unit has its own feed) / "Not
 * synced".
 */
export function formatSyncStatus(summary?: UnitsSummary | null): string {
    if (!summary || summary.count === 0) return 'No units'
    if (summary.usesLegacyIcalFallback) return 'Synced via property feed'
    if (summary.syncedCount === summary.count) return 'All synced'
    if (summary.syncedCount === 0) return 'Not synced'
    return `${summary.syncedCount}/${summary.count} synced`
}
