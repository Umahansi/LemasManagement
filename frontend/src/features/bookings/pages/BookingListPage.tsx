import { useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { Trash } from 'lucide-react'
import type { BookingLayoutContext } from '../components/BookingLayout'
import Pagination from '../../../shared/components/Pagination'

function BookingListPage() {
    const {
        loading,
        bookings,
        handleDelete,
        currentPage,
        totalPages,
        totalItems,
        itemsPerPage,
        setCurrentPage,
        setItemsPerPage,
    } = useOutletContext<BookingLayoutContext>()
    const navigate = useNavigate()
    const { id } = useParams()

    if (loading) return <div className="p-4 text-muted-foreground">Loading bookings...</div>

    return (
        <div className="flex h-full flex-col">
            <div className="flex-1 min-h-0 overflow-auto border-b border-border">
                <table className="w-full min-w-[720px] border-collapse">
                    <thead className="sticky top-0">
                        <tr className="bg-muted text-left text-sm text-muted-foreground">
                            <th className="p-3 font-medium">Guest Name</th>
                            <th className="p-3 font-medium">Check In</th>
                            <th className="p-3 font-medium">Check Out</th>
                            <th className="p-3 font-medium">Source</th>
                            <th className="p-3 font-medium">Status</th>
                            <th className="p-3 font-medium">Created By</th>
                            <th className="p-3 font-medium">Booking Created</th>
                            <th className="p-3 font-medium"></th>
                        </tr>
                    </thead>
                    <tbody>
                        {bookings.map((booking) => (
                            <tr
                                key={booking._id}
                                onDoubleClick={() => navigate(`/properties/${id}/bookings/${booking._id}/edit`)}
                                className="cursor-pointer border-b border-border hover:bg-muted"
                            >
                                <td className="p-3 text-sm text-foreground">
                                    {booking.guestName}
                                    {booking.groupBookingIds && booking.groupBookingIds.length > 1 && (
                                        <span className="ml-1.5 text-xs text-muted-foreground">
                                            ({booking.groupBookingIds.length} units)
                                        </span>
                                    )}
                                </td>
                                <td className="p-3 text-sm text-foreground">
                                    {new Date(booking.checkIn).toLocaleDateString()}
                                </td>
                                <td className="p-3 text-sm text-foreground">
                                    {new Date(booking.checkOut).toLocaleDateString()}
                                </td>
                                <td className="p-3 text-sm text-foreground">{booking.source}</td>
                                <td className="p-3 text-sm text-foreground">{booking.status}</td>
                                <td className="p-3 text-sm text-muted-foreground">{booking.createdBy ?? '-'}</td>
                                <td className="p-3 text-sm text-muted-foreground">
                                    {booking.createdAt ? new Date(booking.createdAt).toLocaleDateString() : '-'}
                                </td>
                                <td className="p-3">
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation()
                                            const isGroup = booking.groupBookingIds && booking.groupBookingIds.length > 1
                                            const confirmMessage = isGroup
                                                ? `Delete this booking? It covers ${booking.groupBookingIds!.length} units, all will be removed.`
                                                : 'Delete this booking? This cannot be undone.'
                                            if (!window.confirm(confirmMessage)) return
                                            handleDelete(booking.groupBookingIds ?? booking._id)
                                        }}
                                        className="text-destructive hover:text-destructive/80"
                                        type="button"
                                    >
                                        <Trash size={16} />
                                    </button>
                                </td>
                            </tr>
                        ))}
                        {bookings.length === 0 && (
                            <tr>
                                <td colSpan={8} className="p-3 text-center text-sm text-muted-foreground">
                                    No bookings yet.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            <div className="shrink-0 px-5 py-3">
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

export default BookingListPage