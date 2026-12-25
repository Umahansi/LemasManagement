import { useEffect, useMemo, useRef, useState } from 'react'
import type { GridApi } from 'ag-grid-community'
import { deleteBooking, getBookings } from '../services/bookingService'
import { getProperties } from '../../properties/services/propertyService'
import { groupBookingsForDisplay, type GroupedForDisplay } from '../utils/groupBookings'

export type BookingProperty = {
    _id: string
    title: string
    location: string
}

export type BookingRow = {
    _id: string
    propertyId: string
    guestName: string
    guestPhone?: string
    guests?: number
    checkIn: string
    checkOut: string
    source: string
    status: string
    currency?: string
    totalPrice?: number
    advancePayment?: number | null
    fnbSale?: number | null
    groupId?: string
    createdBy?: string
    createdAt?: string
}

export type DisplayBooking = GroupedForDisplay<BookingRow> & { createdAtMs: number }

// When the booking was entered into the system. createdAt only exists on
// bookings saved after timestamps were enabled; for older ones, a MongoDB
// ObjectId's first 4 bytes are its creation time in seconds - the same moment.
export function bookingCreatedAt(b: { _id: string; createdAt?: string }): number {
    if (b.createdAt) return new Date(b.createdAt).getTime()
    const seconds = parseInt(b._id.slice(0, 8), 16)
    return Number.isFinite(seconds) ? seconds * 1000 : 0
}

export const STATUS_OPTIONS = ['All', 'Confirmed', 'Pending', 'Cancelled'] as const
// Columns the user can switch on/off in the bookings table. Guest and the
// action buttons are always shown; Property only exists on the all-properties page.
export const TOGGLEABLE_COLUMNS = [
    { id: 'property', label: 'Property', defaultVisible: true },
    { id: 'stay', label: 'Stay', defaultVisible: true },
    { id: 'status', label: 'Status', defaultVisible: true },
    { id: 'source', label: 'Source', defaultVisible: true },
    { id: 'total', label: 'Total', defaultVisible: true },
    { id: 'advance', label: 'Advance amount', defaultVisible: false },
    { id: 'fnb', label: 'F&B sale', defaultVisible: false },
    { id: 'created', label: 'Created', defaultVisible: true },
    { id: 'addedBy', label: 'Added by', defaultVisible: true },
] as const
export type ToggleableColumnId = (typeof TOGGLEABLE_COLUMNS)[number]['id']

const COLUMNS_STORAGE_KEY = 'bookingsVisibleColumns'
const readVisibleColumns = (): ToggleableColumnId[] => {
    try {
        const raw = localStorage.getItem(COLUMNS_STORAGE_KEY)
        if (raw) {
            const ids = JSON.parse(raw) as string[]
            return TOGGLEABLE_COLUMNS.filter((c) => ids.includes(c.id)).map((c) => c.id)
        }
    } catch {
        // fall through to defaults
    }
    return TOGGLEABLE_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.id)
}

export const SOURCE_OPTIONS = ['All', 'Manual', 'Booking.com', 'Airbnb', 'Expedia', 'Agoda'] as const

const canonical = (value: string | undefined, options: readonly string[]) => {
    if (!value) return value ?? ''
    const match = options.find((o) => o.toLowerCase() === value.toLowerCase())
    return match ?? value.charAt(0).toUpperCase() + value.slice(1)
}

// Loads, groups, filters and paginates bookings for a list view. Shared by the
// per-property Bookings tab and the all-properties /bookings page so both
// behave identically.
export function useBookingsList(propertyId?: string) {
    const [properties, setProperties] = useState<BookingProperty[]>([])
    const [bookings, setBookings] = useState<BookingRow[]>([])
    const [loading, setLoading] = useState(true)
    const [searchTerm, setSearchTermRaw] = useState('')
    const [statusFilter, setStatusFilterRaw] = useState<string>('All')
    const [sourceFilter, setSourceFilterRaw] = useState<string>('All')
    const [itemsPerPage, setItemsPerPageRaw] = useState(10)
    const [requestedPage, setCurrentPage] = useState(1)
    const [loadedFor, setLoadedFor] = useState<string | undefined>(propertyId)
    const [visibleColumns, setVisibleColumnsRaw] = useState<ToggleableColumnId[]>(readVisibleColumns)
    const setVisibleColumns = (ids: ToggleableColumnId[]) => {
        setVisibleColumnsRaw(ids)
        localStorage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify(ids))
    }
    // The desktop table's grid - lets the toolbar export exactly what it shows
    // (after the column header filters and sorting).
    const gridApiRef = useRef<GridApi<DisplayBooking> | null>(null)

    // Any change to what's being listed jumps back to page 1.
    const resetting = <T,>(setter: (v: T) => void) => (value: T) => {
        setter(value)
        setCurrentPage(1)
    }
    const setSearchTerm = resetting(setSearchTermRaw)
    const setStatusFilter = resetting(setStatusFilterRaw)
    const setSourceFilter = resetting(setSourceFilterRaw)
    const setItemsPerPage = resetting(setItemsPerPageRaw)

    // Switching property: show loading and start from page 1 (adjusting
    // state during render, not in an effect).
    if (loadedFor !== propertyId) {
        setLoadedFor(propertyId)
        setLoading(true)
        setCurrentPage(1)
    }

    useEffect(() => {
        let cancelled = false
        const load = async () => {
            try {
                const [propertyData, bookingData] = await Promise.all([getProperties(), getBookings(propertyId)])
                if (cancelled) return
                setProperties(propertyData)
                setBookings(bookingData)
            } finally {
                if (!cancelled) setLoading(false)
            }
        }
        load()
        return () => {
            cancelled = true
        }
    }, [propertyId])

    const handleDelete = async (bookingId: string | string[]) => {
        const ids = Array.isArray(bookingId) ? bookingId : [bookingId]
        try {
            await Promise.all(ids.map((id) => deleteBooking(id)))
            // Kept on the list as a record of what was cancelled.
            setBookings((prev) => prev.map((b) => (ids.includes(b._id) ? { ...b, status: 'Cancelled' } : b)))
        } catch (error) {
            console.error('Error cancelling booking.', error)
        }
    }

    const propertyMap = useMemo(() => {
        const map: Record<string, BookingProperty> = {}
        properties.forEach((p) => {
            map[p._id] = p
        })
        return map
    }, [properties])

    // One row per reservation, not per unit - see groupBookings.ts.
    // iCal-synced rows can arrive lowercased ("confirmed", "booking.com") -
    // normalise for display/filtering only so they badge and count correctly.
    // Newest-entered reservations first.
    const groupedBookings = useMemo<DisplayBooking[]>(
        () =>
            groupBookingsForDisplay(bookings)
                .map((b) => ({
                    ...b,
                    status: canonical(b.status, STATUS_OPTIONS),
                    source: canonical(b.source, SOURCE_OPTIONS),
                    createdAtMs: bookingCreatedAt(b),
                }))
                .sort((a, b) => b.createdAtMs - a.createdAtMs),
        [bookings]
    )

    // Search + source applied first so the status tab counts reflect them.
    const searchedBookings = useMemo(() => {
        const term = searchTerm.trim().toLowerCase()
        return groupedBookings.filter((booking) => {
            const propertyName = propertyMap[booking.propertyId]?.title ?? ''
            const matchesSearch =
                term.length === 0 ||
                booking.guestName.toLowerCase().includes(term) ||
                propertyName.toLowerCase().includes(term) ||
                (booking.guestPhone ?? '').toLowerCase().includes(term)
            const matchesSource = sourceFilter === 'All' || booking.source === sourceFilter
            return matchesSearch && matchesSource
        })
    }, [groupedBookings, propertyMap, searchTerm, sourceFilter])

    const statusCounts = useMemo(() => {
        const counts: Record<string, number> = { All: searchedBookings.length }
        searchedBookings.forEach((b) => {
            counts[b.status] = (counts[b.status] ?? 0) + 1
        })
        return counts
    }, [searchedBookings])

    const filteredBookings = useMemo(
        () => searchedBookings.filter((b) => statusFilter === 'All' || b.status === statusFilter),
        [searchedBookings, statusFilter]
    )

    const totalItems = filteredBookings.length
    const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage))

    const currentPage = Math.min(requestedPage, totalPages)

    const paginatedBookings = useMemo(() => {
        const startIndex = (currentPage - 1) * itemsPerPage
        return filteredBookings.slice(startIndex, startIndex + itemsPerPage)
    }, [currentPage, filteredBookings, itemsPerPage])

    const hasActiveFilters = searchTerm.trim() !== '' || statusFilter !== 'All' || sourceFilter !== 'All'
    const clearFilters = () => {
        setSearchTermRaw('')
        setStatusFilterRaw('All')
        setSourceFilterRaw('All')
        setCurrentPage(1)
    }

    return {
        loading,
        propertyMap,
        handleDelete,
        totalBookings: groupedBookings.length,
        paginatedBookings,
        filteredBookings,
        statusCounts,
        visibleColumns,
        setVisibleColumns,
        gridApiRef,
        searchTerm,
        setSearchTerm,
        statusFilter,
        setStatusFilter,
        sourceFilter,
        setSourceFilter,
        hasActiveFilters,
        clearFilters,
        currentPage,
        totalPages,
        totalItems,
        itemsPerPage,
        setCurrentPage,
        setItemsPerPage,
    }
}

export type BookingsListState = ReturnType<typeof useBookingsList>
