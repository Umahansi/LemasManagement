import { useEffect, useMemo, useState } from 'react'
import { Outlet, useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { Search } from 'lucide-react'
import { deleteBooking, getBookings } from '../services/bookingService'
import { getProperties } from '../services/propertyService'
import type { PropertyDetailContext } from './PropertyDetailLayout'

type Property = {
    _id: string
    title: string
    location: string
    price: number
    rating?: number
    type?: string
    images?: string[]
}

type Booking = {
    _id: string
    propertyId: string
    guestName: string
    checkIn: string
    checkOut: string
    source: string
    status: string
}

export type BookingLayoutContext = {
    loading: boolean
    bookings: Booking[]
    propertyMap: Record<string, Property>
    handleDelete: (id: string) => Promise<void>
    currentPage: number
    totalPages: number
    totalItems: number
    itemsPerPage: number
    setCurrentPage: React.Dispatch<React.SetStateAction<number>>
    setItemsPerPage: React.Dispatch<React.SetStateAction<number>>
}

function BookingLayout() {
    const [properties, setProperties] = useState<Property[]>([])
    const [bookings, setBookings] = useState<Booking[]>([])
    const [loading, setLoading] = useState(true)
    const [searchTerm, setSearchTerm] = useState('')
    const [statusFilter, setStatusFilter] = useState('All')
    const [sourceFilter, setSourceFilter] = useState('All')
    const [itemsPerPage, setItemsPerPage] = useState(10)
    const [currentPage, setCurrentPage] = useState(1)
    const navigate = useNavigate()
    const { id } = useParams()
    const { property } = useOutletContext<PropertyDetailContext>()

    useEffect(() => {
        const load = async () => {
            setLoading(true)
            const [propertyData, bookingData] = await Promise.all([getProperties(), getBookings(id)])
            setProperties(propertyData)
            setBookings(bookingData)
            setLoading(false)
        }

        load()
    }, [id])

    const handleDelete = async (bookingId: string) => {
        try {
            await deleteBooking(bookingId)
            setBookings((prev) => prev.filter((booking) => booking._id !== bookingId))
        } catch (error) {
            console.error('Error deleting booking.', error)
        }
    }

    const propertyMap = useMemo(() => {
        const map: Record<string, Property> = {}
        properties.forEach((propertyItem) => {
            map[propertyItem._id] = propertyItem
        })
        return map
    }, [properties])

    const filteredBookings = useMemo(() => {
        const term = searchTerm.trim().toLowerCase()

        return bookings.filter((booking) => {
            const propertyName = propertyMap[booking.propertyId]?.title ?? ''
            const matchesSearch =
                term.length === 0 ||
                booking.guestName.toLowerCase().includes(term) ||
                propertyName.toLowerCase().includes(term)
            const matchesStatus = statusFilter === 'All' || booking.status === statusFilter
            const matchesSource = sourceFilter === 'All' || booking.source === sourceFilter

            return matchesSearch && matchesStatus && matchesSource
        })
    }, [bookings, propertyMap, searchTerm, statusFilter, sourceFilter])

    const totalItems = filteredBookings.length
    const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage))

    const paginatedBookings = useMemo(() => {
        const startIndex = (currentPage - 1) * itemsPerPage
        return filteredBookings.slice(startIndex, startIndex + itemsPerPage)
    }, [currentPage, filteredBookings, itemsPerPage])

    useEffect(() => {
        setCurrentPage(1)
    }, [id, searchTerm, statusFilter, sourceFilter, itemsPerPage])

    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(totalPages)
        }
    }, [currentPage, totalPages])

    if (!id) {
        return <div className="p-4 text-slate-500">No property selected.</div>
    }

    return (
    <div className="flex h-full flex-col bg-white">

        <div className="shrink-0 flex flex-wrap items-end justify-between gap-4 p-5">

            <div className="flex flex-wrap items-end gap-3">
                    <div className="space-y-1">
                        <div className="flex h-10 items-center gap-2 bg-white px-3 shadow-sm focus-within:border-emerald-500">
                            <Search className="h-4 w-4 text-slate-400" />
                            <input
                                type="text"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                placeholder="Search..."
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
                            className="h-10 bg-white px-5 text-sm text-slate-700 shadow-sm outline-none focus:border-emerald-500"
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
                    onClick={() => navigate(`/properties/${id}/bookings/new`)}
                    className=" bg-emerald-500 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-600"
                >
                    + New Booking
                </button>

            </div>

            <div className="flex-1 min-h-0 overflow-hidden border border-slate-200 bg-white shadow-sm">
                <Outlet
                    context={{
                        loading,
                        bookings: paginatedBookings,
                        propertyMap,
                        handleDelete,
                        currentPage,
                        totalPages,
                        totalItems,
                        itemsPerPage,
                        setCurrentPage,
                        setItemsPerPage,
                    } satisfies BookingLayoutContext}
                />
            </div>
    </div>
    )
}

export default BookingLayout