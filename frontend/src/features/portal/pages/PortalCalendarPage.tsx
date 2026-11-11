import { useEffect, useMemo, useState } from 'react'
import { addMonths, format, subMonths } from 'date-fns'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import PortalLayout from '../components/PortalLayout'
import RoomsGrid, {
    ROOM_COLUMN_WIDTH,
    ROOM_COLUMN_WIDTH_NARROW,
    DAY_COLUMN_WIDTH,
    DAY_COLUMN_WIDTH_NARROW,
} from '../../../shared/components/RoomsGrid'
import { getOwnerBookings, type OwnerBooking, type OwnerProperty } from '../services/ownerService'

const COLUMN_MIN_WIDTH = 22
const COLUMN_MAX_WIDTH = 160
const NARROW_VIEWPORT_QUERY = '(max-width: 639px)'
const isNarrowViewport = () => typeof window !== 'undefined' && window.matchMedia(NARROW_VIEWPORT_QUERY).matches

function CalendarForProperty({ property }: { property: OwnerProperty }) {
    const [bookings, setBookings] = useState<OwnerBooking[]>([])
    const [loading, setLoading] = useState(true)
    const [currentDate, setCurrentDate] = useState(() => new Date())
    const [columnWidth, setColumnWidth] = useState(() => (isNarrowViewport() ? DAY_COLUMN_WIDTH_NARROW : DAY_COLUMN_WIDTH))

    useEffect(() => {
        setLoading(true)
        getOwnerBookings(property._id)
            .then(setBookings)
            .finally(() => setLoading(false))
    }, [property._id])

    // RoomsGrid takes checkIn/checkOut as string | Date and the rest of the
    // shape matches, so the scoped payload drops straight in - the grid has
    // no idea it is rendering for an owner rather than for staff.
    const gridBookings = useMemo(
        () => bookings.map((b) => ({ ...b, unitId: b.unitId ?? undefined })),
        [bookings]
    )

    const handleColumnResize = (deltaX: number) =>
        setColumnWidth((w) => Math.min(COLUMN_MAX_WIDTH, Math.max(COLUMN_MIN_WIDTH, w + deltaX)))

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-lg font-semibold text-foreground">{format(currentDate, 'MMMM yyyy')}</h1>
                <div className="flex items-center gap-1">
                    <button
                        type="button"
                        onClick={() => setCurrentDate((d) => subMonths(d, 1))}
                        aria-label="Previous month"
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-input bg-card text-foreground hover:bg-muted"
                    >
                        <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                        type="button"
                        onClick={() => setCurrentDate((d) => addMonths(d, 1))}
                        aria-label="Next month"
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-input bg-card text-foreground hover:bg-muted"
                    >
                        <ChevronRight className="h-4 w-4" />
                    </button>
                </div>
                <button
                    type="button"
                    onClick={() => setCurrentDate(new Date())}
                    className="h-9 rounded-lg border border-input bg-card px-3 text-sm font-medium text-foreground hover:bg-muted"
                >
                    Today
                </button>
            </div>

            {loading ? (
                <p className="text-sm text-muted-foreground">Loading bookings...</p>
            ) : (
                <div className="bg-card p-3">
                    <RoomsGrid
                        date={currentDate}
                        units={property.units as never}
                        bookings={gridBookings as never}
                        height={520}
                        columnWidth={columnWidth}
                        onColumnResize={handleColumnResize}
                        highlightToday={false}
                        roomColumnWidth={isNarrowViewport() ? ROOM_COLUMN_WIDTH_NARROW : ROOM_COLUMN_WIDTH}
                    />
                </div>
            )}
        </div>
    )
}

function PortalCalendarPage() {
    return (
        <PortalLayout>
            {(property) => (property ? <CalendarForProperty property={property} /> : null)}
        </PortalLayout>
    )
}

export default PortalCalendarPage
