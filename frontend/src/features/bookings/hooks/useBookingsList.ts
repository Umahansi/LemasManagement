import { useEffect, useMemo, useRef, useState } from 'react'
import type { GridApi } from 'ag-grid-community'
import { bulkCancelBookings, deleteBooking, getBookings } from '../services/bookingService'
import { askBulkRemoval, type RemovalReason } from '../utils/askRemoval'
import { isTypedPlatformBooking } from '../utils/bookingSource'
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

export const SOURCE_OPTIONS = ['All', 'Manual', 'Booking.com', 'Airbnb', 'Expedia', 'Agoda', 'Travel Agent'] as const

// Filter by a stretch of calendar days, both ends included (YYYY-MM-DD).
//  - booking: the day the reservation was entered into the system.
//  - stay:    any night of the stay falls inside it, so a guest leaving on
//             the first day (no night there) is not counted.
export type DateFilterKind = 'booking' | 'stay'
export type DateFilter = { kind: DateFilterKind; from: string; to: string }

/** The local calendar day of an instant, as YYYY-MM-DD. */
const localDay = (ms: number) => {
    const d = new Date(ms)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function matchesDateFilter(
    b: { checkIn: string; checkOut: string; createdAtMs: number },
    filter: DateFilter | null
): boolean {
    if (!filter) return true
    if (filter.kind === 'booking') {
        const day = localDay(b.createdAtMs)
        return day >= filter.from && day <= filter.to
    }
    // Stay dates are stored as calendar-day markers at UTC midnight, so the
    // date part of the string is the day itself, in any timezone.
    const checkIn = b.checkIn.slice(0, 10)
    const checkOut = b.checkOut.slice(0, 10)
    return checkIn <= filter.to && checkOut > filter.from
}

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
    const [dateFilter, setDateFilterRaw] = useState<DateFilter | null>(null)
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
    const setDateFilter = resetting(setDateFilterRaw)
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
                const [propertyData, bookingData] = await Promise.all([getProperties(), getBookings(propertyId, true)])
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

    const handleDelete = async (bookingId: string | string[], reason: RemovalReason) => {
        const ids = Array.isArray(bookingId) ? bookingId : [bookingId]
        try {
            await Promise.all(ids.map((id) => deleteBooking(id, reason === 'platform-cancelled')))
            // A wrong entry just goes; a cancellation is kept on the list as a record.
            setBookings((prev) => reason === 'entry-removed'
                ? prev.filter((b) => !ids.includes(b._id))
                : prev.map((b) => (ids.includes(b._id) ? { ...b, status: 'Cancelled' } : b)))
        } catch (error) {
            console.error('Error cancelling booking.', error)
        }
    }

    // Bulk delete. Ids are display rows (one per reservation); the rooms
    // behind each are cancelled with it, as the bin button does.
    const [selectedIds, setSelectedIds] = useState<string[]>([])
    const [bulkBusy, setBulkBusy] = useState(false)
    const [bulkMessage, setBulkMessage] = useState<string | null>(null)
    const toggleSelected = (id: string) =>
        setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
    const clearSelection = () => {
        setSelectedIds([])
        gridApiRef.current?.deselectAll()
    }

    const handleBulkDelete = async (rows: DisplayBooking[]) => {
        const live = rows.filter((b) => b.status !== 'Cancelled')
        if (live.length === 0) return
        const answer = await askBulkRemoval(live)
        if (!answer) return
        const typedIds = new Set(live.filter((b) => isTypedPlatformBooking(b)).flatMap((b) => b.groupBookingIds ?? [b._id]))
        const ids = live.flatMap((b) => b.groupBookingIds ?? [b._id])
        setBulkBusy(true)
        setBulkMessage(null)
        try {
            const result = await bulkCancelBookings(ids, answer.typed === 'platform-cancelled')
            const done = new Set([...result.cancelled, ...result.alreadyCancelled, ...result.notFound])
            // Typed-in platform bookings entered by mistake just go; everything else stays as a record.
            const goes = (id: string) => answer.typed === 'entry-removed' && typedIds.has(id)
            setBookings((prev) => prev
                .filter((b) => !(done.has(b._id) && goes(b._id)))
                .map((b) => (done.has(b._id) ? { ...b, status: 'Cancelled' } : b)))
            const reservations = live.filter((b) => (b.groupBookingIds ?? [b._id]).every((id) => done.has(id))).length
            setBulkMessage(result.failed.length
                ? `Cancelled ${reservations} of ${live.length}. ${result.failed.length} room${result.failed.length === 1 ? '' : 's'} could not be cancelled - try those again.`
                : `Cancelled ${reservations} booking${reservations === 1 ? '' : 's'}.`)
            clearSelection()
        } catch (error) {
            console.error('Error cancelling bookings.', error)
            setBulkMessage('Could not cancel them. Nothing was changed for the ones that failed - try again.')
        } finally {
            setBulkBusy(false)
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

    // Search, source and dates applied first so the status tab counts reflect them.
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
            return matchesSearch && matchesSource && matchesDateFilter(booking, dateFilter)
        })
    }, [groupedBookings, propertyMap, searchTerm, sourceFilter, dateFilter])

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

    const hasActiveFilters = searchTerm.trim() !== '' || statusFilter !== 'All' || sourceFilter !== 'All' || dateFilter !== null
    const clearFilters = () => {
        setSearchTermRaw('')
        setStatusFilterRaw('All')
        setSourceFilterRaw('All')
        setDateFilterRaw(null)
        setCurrentPage(1)
    }

    return {
        loading,
        propertyMap,
        handleDelete,
        selectedIds,
        setSelectedIds,
        toggleSelected,
        clearSelection,
        handleBulkDelete,
        bulkBusy,
        bulkMessage,
        setBulkMessage,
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
        dateFilter,
        setDateFilter,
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
