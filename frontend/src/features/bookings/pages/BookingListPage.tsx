import { useOutletContext } from 'react-router-dom'
import { Trash } from 'lucide-react'
import type { BookingLayoutContext } from '../components/BookingLayout'
import Pagination from '../../../shared/components/Pagination'

function BookingListPage() {
    const {
        loading,
        bookings,
        propertyMap,
        handleDelete,
        currentPage,
        totalPages,
        totalItems,
        itemsPerPage,
        setCurrentPage,
        setItemsPerPage,
    } = useOutletContext<BookingLayoutContext>()

    if (loading) return <div className="p-4 text-slate-500">Loading bookings...</div>

    return (
        <div className="flex h-full flex-col">
            <div className="flex-1 min-h-0 overflow-auto border-b border-slate-200">
                <table className="w-full min-w-[720px] border-collapse">
                    <thead className="sticky top-0">
                        <tr className="bg-slate-200 text-left text-sm text-slate-500">
                            <th className="p-3 font-medium">Property</th>
                            <th className="p-3 font-medium">Guest Name</th>
                            <th className="p-3 font-medium">Check In</th>
                            <th className="p-3 font-medium">Check Out</th>
                            <th className="p-3 font-medium">Source</th>
                            <th className="p-3 font-medium">Status</th>
                            <th className="p-3 font-medium"></th>
                        </tr>
                    </thead>
                    <tbody>
                        {bookings.map((booking) => (
                            <tr key={booking._id} className="border-b border-slate-200 hover:bg-slate-50">
                                <td className="p-3 text-sm text-slate-700">
                                    {propertyMap[booking.propertyId]?.title ?? 'Unknown'}
                                </td>
                                <td className="p-3 text-sm text-slate-700">{booking.guestName}</td>
                                <td className="p-3 text-sm text-slate-700">
                                    {new Date(booking.checkIn).toLocaleDateString()}
                                </td>
                                <td className="p-3 text-sm text-slate-700">
                                    {new Date(booking.checkOut).toLocaleDateString()}
                                </td>
                                <td className="p-3 text-sm text-slate-700">{booking.source}</td>
                                <td className="p-3 text-sm text-slate-700">{booking.status}</td>
                                <td className="p-3">
                                    <button
                                        onClick={() => handleDelete(booking._id)}
                                        className="text-red-500 hover:text-red-700"
                                        type="button"
                                    >
                                        <Trash size={16} />
                                    </button>
                                </td>
                            </tr>
                        ))}
                        {bookings.length === 0 && (
                            <tr>
                                <td colSpan={7} className="p-3 text-center text-sm text-slate-400">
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