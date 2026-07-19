import { useEffect, useMemo, useState } from 'react';
import { getProperties } from '../../properties/services/propertyService';
import { getBookings, deleteBooking } from '../../bookings/services/bookingService';
import { Trash } from 'lucide-react';
import Pagination from '../../../shared/components/Pagination';

type Property = {
    _id: string;
    title: string;
    location: string;
    price?: number;
};

type Booking = {
    _id: string;
    propertyId: string;
    guestName: string;
    checkIn: string;
    checkOut: string;
    source: string;
    status: string;
};

function OverviewPage() {
    const [properties, setProperties] = useState<Property[]>([]);
    const [bookings, setBookings] = useState<Booking[]>([]);
    const [loading, setLoading] = useState(true);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [itemsPerPage, setItemsPerPage] = useState(10);
    const [currentPage, setCurrentPage] = useState(1);

    useEffect(() => {
        const load = async () => {
            setLoading(true);
            const [propertyData, bookingData] = await Promise.all([
                getProperties(),
                getBookings(),
            ]);
            setProperties(propertyData);
            setBookings(bookingData);
            setLoading(false);
        };
        load();
    }, []);

    const propertyMap = useMemo(() => {
        const map: Record<string, Property> = {};
        properties.forEach((p) => { map[p._id] = p; });
        return map;
    }, [properties]);

    const totalItems = bookings.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage));

    const paginatedBookings = useMemo(() => {
        const startIndex = (currentPage - 1) * itemsPerPage;
        return bookings.slice(startIndex, startIndex + itemsPerPage);
    }, [bookings, currentPage, itemsPerPage]);

    useEffect(() => {
        setCurrentPage(1);
    }, [itemsPerPage]);

    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(totalPages);
        }
    }, [currentPage, totalPages]);

    const handleDelete = async (id: string) => {
        try {
            await deleteBooking(id);
            setBookings((prev) => prev.filter((b) => b._id !== id));
        } catch (error) {
            setMessage({ type: 'error', text: 'Error deleting booking.' });
        }
    };

    if (loading) return <div className="p-4 text-muted-foreground">Loading bookings...</div>;

    return (
        <div className="bg-card p-4 h-full flex flex-col space-y-4 sm:p-6">
            <h2 className="text-base font-semibold text-foreground">Existing Bookings</h2>

            {message && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                    {message.text}
                </div>
            )}

            <div className="flex-1 min-h-0 overflow-auto rounded-lg border border-border">
                <table className="w-full min-w-[720px] border-collapse">
                    <thead className="sticky top-0">
                        <tr className="bg-muted text-left text-sm text-muted-foreground">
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
                        {paginatedBookings.map((booking) => (
                            <tr key={booking._id} className="border-b border-border hover:bg-muted">
                                <td className="p-3 text-sm text-foreground">
                                    {propertyMap[booking.propertyId]?.title ?? 'Unknown'}
                                </td>
                                <td className="p-3 text-sm text-foreground">{booking.guestName}</td>
                                <td className="p-3 text-sm text-foreground">
                                    {new Date(booking.checkIn).toLocaleDateString()}
                                </td>
                                <td className="p-3 text-sm text-foreground">
                                    {new Date(booking.checkOut).toLocaleDateString()}
                                </td>
                                <td className="p-3 text-sm text-foreground">{booking.source}</td>
                                <td className="p-3 text-sm text-foreground">{booking.status}</td>
                                <td className="p-3">
                                    <button
                                        onClick={() => handleDelete(booking._id)}
                                        className="text-destructive hover:text-destructive/80"
                                    >
                                        <Trash size={16} />
                                    </button>
                                </td>
                            </tr>
                        ))}
                        {paginatedBookings.length === 0 && (
                            <tr>
                                <td colSpan={7} className="p-3 text-sm text-muted-foreground text-center">
                                    No bookings yet.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                totalItems={totalItems}
                itemsPerPage={itemsPerPage}
                onPageChange={setCurrentPage}
                onItemsPerPageChange={setItemsPerPage}
            />
        </div>
    );
}

export default OverviewPage;
