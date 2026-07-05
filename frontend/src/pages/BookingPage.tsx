import { useEffect, useMemo, useState } from 'react';
import { getProperties } from '../services/propertyService';
import { deleteBooking, getBookings } from '../services/bookingService';
import { ChevronLeft, ChevronRight, Search, Trash } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

type Property = {
    _id: string;
    title: string;
    location: string;
    price: number;
    rating?: number;
    type?: string;
    images?: string[];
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

function BookingPage() {
    const [properties, setProperties] = useState<Property[]>([]);
    const [bookings, setBookings] = useState<Booking[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState('All');
    const [sourceFilter, setSourceFilter] = useState('All');
    const [itemsPerPage, setItemsPerPage] = useState(10);
    const [currentPage, setCurrentPage] = useState(1);
    const navigate = useNavigate();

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

    const handleDelete = async (id: string) => {
        try {
            await deleteBooking(id);
            setBookings((prev) => prev.filter((booking) => booking._id !== id));
        } catch (error) {
            console.error('Error deleting booking.', error);
        }
    };

    const propertyMap = useMemo(() => {
        const map: Record<string, Property> = {};
        properties.forEach((property) => {
            map[property._id] = property;
        });
        return map;
    }, [properties]);

    const filteredBookings = useMemo(() => {
        const term = searchTerm.trim().toLowerCase();

        return bookings.filter((booking) => {
            const propertyName = propertyMap[booking.propertyId]?.title ?? '';
            const matchesSearch =
                term.length === 0 ||
                booking.guestName.toLowerCase().includes(term) ||
                propertyName.toLowerCase().includes(term);
            const matchesStatus = statusFilter === 'All' || booking.status === statusFilter;
            const matchesSource = sourceFilter === 'All' || booking.source === sourceFilter;

            return matchesSearch && matchesStatus && matchesSource;
        });
    }, [bookings, propertyMap, searchTerm, statusFilter, sourceFilter]);

    const totalItems = filteredBookings.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage));

    const paginatedBookings = useMemo(() => {
        const startIndex = (currentPage - 1) * itemsPerPage;
        return filteredBookings.slice(startIndex, startIndex + itemsPerPage);
    }, [currentPage, filteredBookings, itemsPerPage]);

    useEffect(() => {
        setCurrentPage(1);
    }, [searchTerm, statusFilter, sourceFilter, itemsPerPage]);

    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(totalPages);
        }
    }, [currentPage, totalPages]);

    if (loading) return <div className="p-4 text-slate-500">Loading bookings...</div>;

    return (
        <div className="bg-white space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4 px-5 pt-5">
                <div className="flex flex-wrap items-end gap-3">
                    <div className="space-y-1">
                        <div className="flex h-10 items-center gap-2 bg-white px-3 shadow-sm focus-within:border-emerald-500">
                            <Search className="h-4 w-4 text-slate-400" />
                            <input
                                type="text"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                placeholder="Search guest or property"
                                className="w-64 bg-transparent text-sm text-slate-700 outline-none placeholder:text-slate-400"
                            />
                        </div>
                    </div>

                    <div className="space-y-1">
                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="h-10 bg-white px-3 text-sm text-slate-700 shadow-sm outline-none focus:border-emerald-500"
                        >
                            <option value="All">All</option>
                            <option value="Confirmed">Confirmed</option>
                            <option value="Pending">Pending</option>
                            <option value="Cancelled">Cancelled</option>
                        </select>
                    </div>

                    <div className="space-y-1">
                        <select
                            value={sourceFilter}
                            onChange={(e) => setSourceFilter(e.target.value)}
                            className="h-10 bg-white px-3 text-sm text-slate-700 shadow-sm outline-none focus:border-emerald-500"
                        >
                            <option value="All">All</option>
                            <option value="Manual">Manual</option>
                            <option value="Booking.com">Booking.com</option>
                            <option value="Airbnb">Airbnb</option>
                        </select>
                    </div>

                    <div className="flex items-center gap-3">
                        <span className="text-sm text-slate-600">Items per page</span>
                        <select
                            value={itemsPerPage}
                            onChange={(e) => setItemsPerPage(Number(e.target.value))}
                            className="h-10 bg-white px-3 text-sm text-slate-700 shadow-sm outline-none focus:border-emerald-500"
                        >
                            <option value={10}>10</option>
                            <option value={20}>20</option>
                            <option value={50}>50</option>
                        </select>
                    </div>
                </div>

                <button
                    type="button"
                    onClick={() => navigate('/bookings/new')}
                    className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-600"
                >
                    Add New Booking
                </button>
            </div>

            <div className="overflow-x-auto border border-slate-200">
                <table className="w-full border-collapse">
                    <thead>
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
                        {paginatedBookings.map((booking) => (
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
                        {filteredBookings.length === 0 && (
                            <tr>
                                <td colSpan={7} className="p-3 text-sm text-slate-400 text-center">
                                    No bookings yet.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 px-5 pb-5">


                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                        disabled={currentPage === 1}
                        className="inline-flex h-10 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        <ChevronLeft className="h-4 w-4" />
                        Previous
                    </button>

                    <div className="flex items-center gap-1">
                        {Array.from({ length: totalPages }, (_, index) => index + 1).map((page) => (
                            <button
                                key={page}
                                type="button"
                                onClick={() => setCurrentPage(page)}
                                className={[
                                    'h-10 min-w-10 rounded-lg px-3 text-sm font-medium shadow-sm',
                                    page === currentPage
                                        ? 'bg-emerald-500 text-white'
                                        : 'border border-slate-300 bg-white text-slate-700 hover:border-slate-400',
                                ].join(' ')}
                            >
                                {page}
                            </button>
                        ))}
                    </div>

                    <button
                        type="button"
                        onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                        disabled={currentPage === totalPages}
                        className="inline-flex h-10 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        Next
                        <ChevronRight className="h-4 w-4" />
                    </button>
                </div>

                <div className="text-sm text-slate-600">
                    {totalItems === 0 ? '0-0 of 0 items' : `${(currentPage - 1) * itemsPerPage + 1}-${Math.min(currentPage * itemsPerPage, totalItems)} of ${totalItems} items`}
                </div>
            </div>
        </div>
    );
}

export default BookingPage;
