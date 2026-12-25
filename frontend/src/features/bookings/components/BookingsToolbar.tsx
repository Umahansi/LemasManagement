import { Search, X } from 'lucide-react'
import { SOURCE_OPTIONS, STATUS_OPTIONS, type BookingsListState } from '../hooks/useBookingsList'
import BookingsTableControls from './BookingsTableControls'
import BookingsDateFilter from './BookingsDateFilter'

type Props = {
    state: BookingsListState
    subtitle?: string
    showProperty?: boolean
    reportTitle: string
}

// New bookings are made from the calendar (click or drag on free days), so
// this toolbar is only about finding the ones already there.
function BookingsToolbar({ state, subtitle, showProperty = false, reportTitle }: Props) {
    const {
        totalBookings,
        statusCounts,
        searchTerm,
        setSearchTerm,
        statusFilter,
        setStatusFilter,
        sourceFilter,
        setSourceFilter,
        dateFilter,
        setDateFilter,
    } = state

    return (
        <div className="shrink-0 space-y-3 border-b border-border p-3 sm:space-y-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm font-medium text-foreground">
                    {subtitle ?? `${totalBookings} ${totalBookings === 1 ? 'reservation' : 'reservations'}`}
                </p>

                <div className="flex w-full items-center gap-2 rounded-md border border-border bg-card px-3 focus-within:ring-2 focus-within:ring-ring/20 sm:w-80">
                    <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <input
                        type="search"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Search guest, phone…"
                        aria-label="Search bookings"
                        className="h-10 w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
                    />
                    {searchTerm && (
                        <button
                            type="button"
                            onClick={() => setSearchTerm('')}
                            aria-label="Clear search"
                            className="text-muted-foreground hover:text-foreground"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    )}
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
                {/* Status as tabs - one tap instead of opening a dropdown */}
                <div role="tablist" aria-label="Filter by status" className="flex max-w-full overflow-x-auto rounded-md bg-muted p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {STATUS_OPTIONS.map((status) => {
                        const active = statusFilter === status
                        return (
                            <button
                                key={status}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                onClick={() => setStatusFilter(status)}
                                className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded px-3 text-sm font-medium transition-colors ${
                                    active
                                        ? 'bg-card text-foreground shadow-sm'
                                        : 'text-muted-foreground hover:text-foreground'
                                }`}
                            >
                                {status}
                                <span className={`text-xs tabular-nums ${active ? 'text-muted-foreground' : 'opacity-70'}`}>
                                    {statusCounts[status] ?? 0}
                                </span>
                            </button>
                        )
                    })}
                </div>

                <select
                    value={sourceFilter}
                    onChange={(e) => setSourceFilter(e.target.value)}
                    aria-label="Filter by source"
                    className="h-10 rounded-md border border-border bg-card px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring/20"
                >
                    {SOURCE_OPTIONS.map((source) => (
                        <option key={source} value={source}>
                            {source === 'All' ? 'All sources' : source}
                        </option>
                    ))}
                </select>

                <BookingsDateFilter value={dateFilter} onChange={setDateFilter} />

                <div className="ml-auto">
                    <BookingsTableControls state={state} showProperty={showProperty} reportTitle={reportTitle} />
                </div>
            </div>
        </div>
    )
}

export default BookingsToolbar
