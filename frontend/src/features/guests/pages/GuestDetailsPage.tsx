import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Search } from 'lucide-react'
import { getGuests } from '../services/guestService'
import Pagination from '../../../shared/components/Pagination'
import { countries } from '../../../shared/constants/countries'

type Booking = {
    _id: string
    propertyId: string
    guestName: string
    checkIn: string
    checkOut: string
    country: string
    email: string
}

function GuestDetailsPage() {
    const { id } = useParams()
    const [bookings, setBookings] = useState<Booking[]>([])
    const [loading, setLoading] = useState(true)
    const [itemsPerPage, setItemsPerPage] = useState(10)
    const [currentPage, setCurrentPage] = useState(1)
    const [searchTerm, setSearchTerm] = useState('')
    const [statusFilter, setStatusFilter] = useState('All')
    const [sourceFilter, setSourceFilter] = useState('All')

    useEffect(() => {
        const load = async () => {
            setLoading(true)
            const data = await getGuests(id)
            // sort by most recently created (_id contains timestamp)
            const sorted = [...data].sort((a: any, b: any) => 
                new Date(b.checkIn).getTime() - new Date(a.checkIn).getTime()
            )
            setBookings(sorted)
            setLoading(false)
        }

        load()
    }, [id])

    const filteredBookings = useMemo(() => {
    const term = searchTerm.trim().toLowerCase()
    return bookings.filter((booking) => {
        const matchesSearch = term.length === 0 || 
            booking.guestName.toLowerCase().includes(term) ||
            booking.email?.toLowerCase().includes(term)
        return matchesSearch
    })
    }, [bookings, searchTerm])

    const totalItems = filteredBookings.length
    const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage))

    const paginatedBookings = useMemo(() => {
        const startIndex = (currentPage - 1) * itemsPerPage
        return filteredBookings.slice(startIndex, startIndex + itemsPerPage)
    }, [bookings, currentPage, itemsPerPage])

    useEffect(() => {
        setCurrentPage(1)
    }, [itemsPerPage])

    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(totalPages)
        }
    }, [currentPage, totalPages])

    if (loading) return <div className="p-6 text-sm text-muted-foreground">Loading guest details...</div>

    return (
        <div className="flex h-full flex-col  ">

                <div className="flex flex-wrap items-end gap-3 p-4 sm:p-5">
                    <div className="w-full space-y-1 sm:w-auto">
                        <div className="flex h-10 items-center gap-2 bg-card px-3 shadow-sm focus-within:border-ring">
                            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                            <input
                                type="text"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                placeholder="Search..."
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
                            className="h-10 bg-card px-5 text-sm text-foreground shadow-sm outline-none focus:border-ring"
                        >
                            <option value="All">All</option>
                            <option value="Manual">Manual</option>
                            <option value="Booking.com">Booking.com</option>
                            <option value="Airbnb">Airbnb</option>
                        </select>
                    </div>
                </div>

            <div className="flex-1 min-h-0 overflow-auto">
                <table className="w-full min-w-[640px] border-collapse">
                    <thead className="sticky top-0">
                        <tr className="bg-muted text-left text-sm text-muted-foreground">
                            <th className="p-3 font-medium">Guest Name</th>
                            <th className="p-3 font-medium">Country</th>
                            <th className="p-3 font-medium">Contact Details</th>
                            <th className="p-3 font-medium">Check In</th>
                            <th className="p-3 font-medium">Check Out</th>
                            <th className="p-3 font-medium">No. Nights</th>
                        </tr>
                    </thead>
                    <tbody>
                        {paginatedBookings.map((booking) => (
                            <tr key={booking._id} className="border-b border-border hover:bg-muted">
                                <td className="p-3 text-sm text-foreground">{booking.guestName}</td>
                                <td className="p-3 text-sm text-foreground">
                                    {countries.find(c => c.code === booking.country)?.name ?? booking.country ?? 'N/A'}
                                </td>                                <td className="p-3 text-sm text-foreground">{booking.email ?? 'N/A'}</td>
                                <td className="p-3 text-sm text-foreground">{new Date(booking.checkIn).toLocaleDateString()}</td>
                                <td className="p-3 text-sm text-foreground">{new Date(booking.checkOut).toLocaleDateString()}</td>
                            </tr>
                        ))}
                        {paginatedBookings.length === 0 && (
                            <tr>
                                <td colSpan={5} className="p-3 text-center text-sm text-muted-foreground">
                                    No guest bookings found.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            <div className="shrink-0">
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

export default GuestDetailsPage