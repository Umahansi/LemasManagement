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
    } = state

    if (loading) return <SkeletonRows />
    if (bookings.length === 0) {
        return <EmptyState filtered={hasActiveFilters} onClear={clearFilters} onNewBooking={isClient ? undefined : onNewBooking} />
    }

    return (
        <div className="flex h-full min-h-0 flex-col">
            {/* Desktop / tablet: AG Grid (own paging, column filters, ⋮ menus) */}
            <div className="hidden min-h-0 flex-1 px-4 pb-4 pt-4 sm:px-5 sm:pb-5 md:block">
                <BookingsGrid state={state} showProperty={showProperty} onEdit={onEdit} />
            </div>

            <div className="flex-1 min-h-0 overflow-auto md:hidden">
                {/* Mobile: cards */}
                <ul className="divide-y divide-border md:hidden">
                    {bookings.map((booking) => {
                        const stay = stayInfo(booking.checkIn, booking.checkOut, booking.status)
                        const total = formatMoney(booking.totalPrice, booking.currency)
                        return (
                            <li key={booking._id}>
                                <div
                                    role={isClient ? undefined : 'button'}
                                    tabIndex={isClient ? undefined : 0}
                                    onClick={isClient ? undefined : () => onEdit(booking)}
                                    onKeyDown={isClient ? undefined : (e) => e.key === 'Enter' && onEdit(booking)}
                                    className={`flex gap-3 px-4 py-4 ${isClient ? '' : 'active:bg-muted'}`}
                                >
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
