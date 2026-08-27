import { useEffect, useMemo, useState } from 'react';
import { getProperties } from '../../properties/services/propertyService';
import { deleteBooking, getBookings } from '../services/bookingService';
import { Search, Trash } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import Pagination from '../../../shared/components/Pagination';
import { groupBookingsForDisplay } from '../utils/groupBookings';

type Property = {
    _id: string;
    title: string;
    location: string;
    price?: number;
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
    groupId?: string;
    createdBy?: string;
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
    const { id } = useParams();

    useEffect(() => {
        const load = async () => {
            setLoading(true);
            const [propertyData, bookingData] = await Promise.all([
                getProperties(),
                getBookings(id),
            ]);
            setProperties(propertyData);
            setBookings(bookingData);
            setLoading(false);
        };
        load();
    }, [id]);

    const handleDelete = async (id: string | string[]) => {
        const ids = Array.isArray(id) ? id : [id];
        try {
            await Promise.all(ids.map((bookingId) => deleteBooking(bookingId)));
            setBookings((prev) => prev.filter((booking) => !ids.includes(booking._id)));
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

    // One row per reservation, not per unit - see groupBookings.ts.
    const groupedBookings = useMemo(() => groupBookingsForDisplay(bookings), [bookings]);

    const filteredBookings = useMemo(() => {
        const term = searchTerm.trim().toLowerCase();

        return groupedBookings.filter((booking) => {
            const propertyName = propertyMap[booking.propertyId]?.title ?? '';
            const matchesSearch =
                term.length === 0 ||
                booking.guestName.toLowerCase().includes(term) ||
                propertyName.toLowerCase().includes(term);
            const matchesStatus = statusFilter === 'All' || booking.status === statusFilter;
            const matchesSource = sourceFilter === 'All' || booking.source === sourceFilter;

            return matchesSearch && matchesStatus && matchesSource;
        });
    }, [groupedBookings, propertyMap, searchTerm, statusFilter, sourceFilter]);

    const totalItems = filteredBookings.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage));

    const paginatedBookings = useMemo(() => {
        const startIndex = (currentPage - 1) * itemsPerPage;
        return filteredBookings.slice(startIndex, startIndex + itemsPerPage);
    }, [currentPage, filteredBookings, itemsPerPage]);

    useEffect(() => {
        setCurrentPage(1);
    }, [id, searchTerm, statusFilter, sourceFilter, itemsPerPage]);

    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(totalPages);
        }
    }, [currentPage, totalPages]);

    if (loading) return <div className="p-4 text-muted-foreground">Loading bookings...</div>;

    return (
        <div className="bg-card h-full flex flex-col space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-4 px-4 pt-5 sm:px-5">
                <div className="flex flex-wrap items-end gap-3">
                    <div className="w-full space-y-1 sm:w-auto">
                        <div className="flex h-10 items-center gap-2 bg-card px-3 shadow-sm focus-within:border-ring">
                            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                            <input
                                type="text"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                placeholder="Search guest or property"
                                className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground sm:w-64"
                            />
                        </div>
                    </div>

                    <div className="space-y-1">
                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="h-10 bg-card px-3 text-sm text-foreground shadow-sm outline-none focus:border-ring"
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
                            className="h-10 bg-card px-3 text-sm text-foreground shadow-sm outline-none focus:border-ring"
                        >
                            <option value="All">All</option>
                            <option value="Manual">Manual</option>
                            <option value="Booking.com">Booking.com</option>
                            <option value="Airbnb">Airbnb</option>
                        </select>
                    </div>
                </div>

                <button
                    type="button"
                    onClick={() => navigate(id ? `/properties/${id}/bookings/new` : '/bookings/new')}
                    className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
                >
                    Add New Booking
                </button>
            </div>

            <div className="flex-1 min-h-0 overflow-auto border border-border mx-4 sm:mx-5">
                <table className="w-full min-w-[720px] border-collapse">
                    <thead className="sticky top-0">
                        <tr className="bg-muted text-left text-sm text-muted-foreground">
                            <th className="p-3 font-medium">Property</th>
                            <th className="p-3 font-medium">Guest Name</th>
                            <th className="p-3 font-medium">Check In</th>
                            <th className="p-3 font-medium">Check Out</th>
                            <th className="p-3 font-medium">Source</th>
                            <th className="p-3 font-medium">Status</th>
                            <th className="p-3 font-medium">Created By</th>
                            <th className="p-3 font-medium"></th>
                        </tr>
                    </thead>
                    <tbody>
                        {paginatedBookings.map((booking) => (
                            <tr
                                key={booking._id}
                                onDoubleClick={() =>
                                    navigate(id ? `/properties/${id}/bookings/${booking._id}/edit` : `/bookings/${booking._id}/edit`)
                                }
                                className="cursor-pointer border-b border-border hover:bg-muted"
                            >
                                <td className="p-3 text-sm text-foreground">
                                    {propertyMap[booking.propertyId]?.title ?? 'Unknown'}
                                </td>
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
                        {filteredBookings.length === 0 && (
                            <tr>
                                <td colSpan={8} className="p-3 text-sm text-muted-foreground text-center">
                                    No bookings yet.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            <div className="px-4 pb-5 sm:px-5">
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
    );
}

export default BookingPage;
