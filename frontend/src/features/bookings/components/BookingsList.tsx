import { bookingTotal } from '../utils/bookingTotal'
import { Loader2, Trash2, X } from 'lucide-react'
import { useAuth } from '../../auth/AuthContext'
import Pagination from '../../../shared/components/Pagination'
import type { BookingsListState, DisplayBooking } from '../hooks/useBookingsList'
import { formatMoney, stayInfo } from '../utils/bookingFormat'
import { EmptyState, GuestMeta, RowActions, SkeletonRows, StatusBadge } from './bookingCells'
import BookingsGrid from './BookingsGrid'

type Props = {
    state: BookingsListState
    showProperty?: boolean
    onEdit: (booking: DisplayBooking) => void
    onNewBooking: () => void
}

function BookingsList({ state, showProperty = false, onEdit, onNewBooking }: Props) {
    // Clients see bookings read-only: no opening, editing or deleting.
    const { isClient } = useAuth()
    const {
        loading,
        paginatedBookings: bookings,
        propertyMap,
        handleDelete,
        hasActiveFilters,
        clearFilters,
        currentPage,
        totalPages,
        totalItems,
        itemsPerPage,
        setCurrentPage,
        setItemsPerPage,
        filteredBookings,
        selectedIds,
        toggleSelected,
        clearSelection,
        handleBulkDelete,
        bulkBusy,
        bulkMessage,
        setBulkMessage,
    } = state

    // Only what is on screen counts, and nothing already cancelled.
    const selected = filteredBookings.filter((b) => selectedIds.includes(b._id) && b.status !== 'Cancelled')

    if (loading) return <SkeletonRows />
    if (bookings.length === 0) {
        return <EmptyState filtered={hasActiveFilters} onClear={clearFilters} onNewBooking={isClient ? undefined : onNewBooking} />
    }

    return (
        <div className="flex h-full min-h-0 flex-col">
            {!isClient && (selected.length > 0 || bulkMessage) && (
                <div className="mx-4 mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm sm:mx-5" role="status">
                    {selected.length > 0 ? (
                        <>
                            <span className="font-medium text-foreground">{selected.length} selected</span>
                            <button
                                type="button" disabled={bulkBusy}
                                onClick={() => { void handleBulkDelete(selected) }}
                                className="inline-flex items-center gap-1.5 rounded-md bg-destructive px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
                            >
                                {bulkBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                                {bulkBusy ? 'Cancelling…' : 'Cancel selected'}
                            </button>
                            <button type="button" disabled={bulkBusy} onClick={clearSelection} className="rounded-md px-2 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
                                Clear
                            </button>
                        </>
                    ) : (
                        <>
                            <span className="text-foreground">{bulkMessage}</span>
                            <button type="button" onClick={() => setBulkMessage(null)} aria-label="Dismiss" className="ml-auto rounded p-1 text-muted-foreground hover:bg-muted">
                                <X className="h-4 w-4" />
                            </button>
                        </>
                    )}
                </div>
            )}

            {/* Desktop / tablet: AG Grid (own paging, column filters, ⋮ menus) */}
            <div className="hidden min-h-0 flex-1 px-4 pb-4 pt-4 sm:px-5 sm:pb-5 md:block">
                <BookingsGrid state={state} showProperty={showProperty} onEdit={onEdit} />
            </div>

            <div className="flex-1 min-h-0 overflow-auto md:hidden">
                {/* Mobile: cards */}
                <ul className="divide-y divide-border md:hidden">
                    {bookings.map((booking) => {
                        const stay = stayInfo(booking.checkIn, booking.checkOut, booking.status)
                        const total = formatMoney(bookingTotal(booking) ?? undefined, booking.currency)
                        return (
                            <li key={booking._id}>
                                <div
                                    role={isClient ? undefined : 'button'}
                                    tabIndex={isClient ? undefined : 0}
                                    onClick={isClient ? undefined : () => onEdit(booking)}
                                    onKeyDown={isClient ? undefined : (e) => e.key === 'Enter' && onEdit(booking)}
                                    className={`flex gap-3 px-4 py-4 ${isClient ? '' : 'active:bg-muted'}`}
                                >
                                    {!isClient && (
                                        <input
                                            type="checkbox" className="mt-1 h-4 w-4 shrink-0"
                                            disabled={booking.status === 'Cancelled' || bulkBusy}
                                            checked={selectedIds.includes(booking._id)}
                                            onClick={(e) => e.stopPropagation()}
                                            onKeyDown={(e) => e.stopPropagation()}
                                            onChange={() => toggleSelected(booking._id)}
                                            aria-label={`Select ${booking.guestName}`}
                                        />
                                    )}
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="truncate font-medium text-foreground">{booking.guestName}</span>
                                            <StatusBadge status={booking.status} />
                                        </div>
                                        {showProperty && (
                                            <div className="mt-0.5 text-sm text-muted-foreground">
                                                {propertyMap[booking.propertyId]?.title ?? 'Unknown'}
                                            </div>
                                        )}
                                        <div className="mt-1.5 text-sm text-foreground">{stay.range}</div>
                                        <div className="mt-0.5 text-xs text-muted-foreground">
                                            {stay.nights} {stay.nights === 1 ? 'night' : 'nights'}
                                            {stay.label && <span className={`font-medium ${stay.tone}`}> · {stay.label}</span>}
                                            {booking.source && ` · ${booking.source}`}
                                            {total && ` · ${total}`}
                                        </div>
                                        <GuestMeta booking={booking} />
                                        {booking.createdAtMs > 0 && (
                                            <div className="mt-1 text-xs text-muted-foreground">
                                                Added {new Date(booking.createdAtMs).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
                                            </div>
                                        )}
                                    </div>
                                    {!isClient && <RowActions booking={booking} onEdit={onEdit} onDelete={handleDelete} />}
                                </div>
                            </li>
                        )
                    })}
                </ul>
            </div>

            <div className="shrink-0 border-t border-border md:hidden">
                <Pagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    totalItems={totalItems}
                    itemsPerPage={itemsPerPage}
                    onPageChange={setCurrentPage}
                    onItemsPerPageChange={setItemsPerPage}
                />
            </div>
        </div>
    )
}

export default BookingsList
