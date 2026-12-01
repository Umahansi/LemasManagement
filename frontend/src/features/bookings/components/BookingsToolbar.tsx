import { useAuth } from '../../auth/AuthContext'
import { Plus, Search, X } from 'lucide-react'
import { SOURCE_OPTIONS, STATUS_OPTIONS, type BookingsListState } from '../hooks/useBookingsList'
import BookingsTableControls from './BookingsTableControls'

type Props = {
    state: BookingsListState
    subtitle?: string
    onNewBooking: () => void
    showProperty?: boolean
    reportTitle: string
}

function BookingsToolbar({ state, subtitle, onNewBooking, showProperty = false, reportTitle }: Props) {
    // Clients see bookings read-only.
    const { isClient } = useAuth()
    const {
        totalBookings,
        statusCounts,
        searchTerm,
        setSearchTerm,
        statusFilter,
        setStatusFilter,
        sourceFilter,
        setSourceFilter,
    } = state

    return (
        <div className="shrink-0 space-y-3 border-b border-border p-3 sm:space-y-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <p className="text-sm font-medium text-foreground">
                        {subtitle ?? `${totalBookings} ${totalBookings === 1 ? 'reservation' : 'reservations'}`}
                    </p>
                </div>
                {!isClient && <button
                    type="button"
                    onClick={onNewBooking}
                    className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                    <Plus className="h-4 w-4" />
                    New booking
                </button>}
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

                <div className="flex min-w-[220px] flex-1 items-center gap-2 rounded-md border border-border bg-card px-3 focus-within:ring-2 focus-within:ring-ring/20 sm:max-w-sm">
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

                <div className="ml-auto">
                    <BookingsTableControls state={state} showProperty={showProperty} reportTitle={reportTitle} />
                </div>
            </div>
        </div>
    )
}

export default BookingsToolbar
