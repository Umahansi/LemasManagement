import { useEffect, useMemo, useState } from 'react';
import { getProperties } from '../services/propertyService';
import { getBookings, deleteBooking } from '../services/bookingService';
import { Trash } from 'lucide-react';

type Property = {
    _id: string;
    title: string;
    location: string;
    price: number;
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

    const handleDelete = async (id: string) => {
        try {
            await deleteBooking(id);
            setBookings((prev) => prev.filter((b) => b._id !== id));
        } catch (error) {
            setMessage({ type: 'error', text: 'Error deleting booking.' });
        }
    };

    if (loading) return <div className="p-4 text-slate-500">Loading bookings...</div>;

    return (
        <div className="bg-white p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Existing Bookings</h2>

            {message && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                    {message.text}
                </div>
            )}

            <table className="w-full border-collapse">
                <thead>
                    <tr className="bg-slate-50 text-left text-sm text-slate-500">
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
                                >
                                    <Trash size={16} />
                                </button>
                            </td>
                        </tr>
                    ))}
                    {bookings.length === 0 && (
                        <tr>
                            <td colSpan={7} className="p-3 text-sm text-slate-400 text-center">
                                No bookings yet.
                            </td>
                        </tr>
                    )}
                </tbody>
            </table>
        </div>
    );
}

export default OverviewPage;
