import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { getBookings } from '../../bookings/services/bookingService'
import { getProperties } from '../services/propertyService'
import { getUnits, type Unit } from '../services/unitService'

import { Calendar, dateFnsLocalizer, Views } from 'react-big-calendar'
import { addMonths, format, getDay, parse, startOfWeek, subMonths } from 'date-fns'
import 'react-big-calendar/lib/css/react-big-calendar.css'
import './CalendarPage.css'

type BookingRecord = {
    _id: string
    propertyId: string
    unitId?: string
    guestName: string
    checkIn: string | Date
    checkOut: string | Date
    source?: string
    status?: string
    pricePerNight?: number
    totalPrice?: number
    currency?: string
}

type PropertyRecord = {
    _id: string
    price: number
}

type CalendarEvent = {
    title: string
    start: Date
    end: Date
    resource: BookingRecord
}

type RoomTabsProps = {
    units: Unit[]
    selectedTab: string
    onTabChange: (tab: string) => void
}

// The "All Rooms" / per-room tab switcher, shared between the month-view
// toolbar (individual rooms, and single/zero-unit properties where it never
// renders) and the range-view toolbar (the All Rooms grid).
function RoomTabs({ units, selectedTab, onTabChange }: RoomTabsProps) {
    if (units.length <= 1) return null
    return (
        <div className="flex flex-wrap gap-1.5">
            <button
                type="button"
                onClick={() => onTabChange('all')}
                className={[
                    'h-10 shrink-0 rounded-lg border px-3 text-sm font-medium shadow-sm transition sm:h-11 sm:px-4',
                    selectedTab === 'all'
                        ? 'border-ring bg-accent text-accent-foreground'
                        : 'border-border bg-card text-foreground hover:border-ring',
                ].join(' ')}
            >
                All Rooms
            </button>
            {units.map((unit) => (
                <button
                    key={unit._id}
                    type="button"
                    onClick={() => onTabChange(unit._id)}
                    className={[
                        'h-10 shrink-0 rounded-lg border px-3 text-sm font-medium shadow-sm transition sm:h-11 sm:px-4',
                        selectedTab === unit._id
                            ? 'border-ring bg-accent text-accent-foreground'
                            : 'border-border bg-card text-foreground hover:border-ring',
                    ].join(' ')}
                >
                    {unit.name}
                </button>
            ))}
        </div>
    )
}

type CalendarToolbarProps = {
    date: Date
    onNavigate: (action: 'PREV' | 'NEXT' | 'TODAY' | 'DATE', newDate?: Date) => void
    units: Unit[]
    selectedTab: string
    onTabChange: (tab: string) => void
}

const monthOptions = Array.from({ length: 12 }, (_, monthIndex) => monthIndex)

// The month-based toolbar - unchanged behavior, used for individual room
// tabs and single/zero-unit properties (requirement: "keep existing monthly
// calendar view unchanged").
function CustomToolbar({ date, onNavigate, units, selectedTab, onTabChange }: CalendarToolbarProps) {
    const selectedMonth = date.getMonth()
    const selectedYear = date.getFullYear()

    return (
        <div className="mb-4 flex flex-wrap items-center gap-2 sm:gap-3">
            <label className="relative inline-flex min-w-[130px] flex-1 items-center sm:min-w-[150px] sm:flex-none">
                <select
                    className="h-10 w-full cursor-pointer appearance-none rounded-lg border border-border bg-card px-3 pr-10 text-sm shadow-sm outline-none ring-0 transition focus:border-ring sm:h-11"
                    value={`${selectedMonth}-${selectedYear}`}
                    onChange={(event) => {
                        const [monthValue, yearValue] = event.target.value.split('-')
                        const nextDate = new Date(date)
                        nextDate.setMonth(Number(monthValue))
                        nextDate.setFullYear(Number(yearValue))
                        onNavigate('DATE', nextDate)
                    }}
                >
                    {monthOptions.map((monthIndex) => (
                        <option key={monthIndex} value={`${monthIndex}-${selectedYear}`}>
                            {format(new Date(selectedYear, monthIndex, 1), 'MMMM yyyy')}
                        </option>
                    ))}
                </select>
            </label>

            <div className="inline-flex shrink-0 overflow-hidden rounded-lg border border-border bg-card shadow-sm">
                <button
                    type="button"
                    className="flex h-10 w-10 items-center justify-center text-foreground transition hover:bg-muted sm:h-11 sm:w-12"
                    onClick={() => onNavigate('PREV')}
                    aria-label="Previous month"
                >
                    ‹
                </button>
                <button
                    type="button"
                    className="flex h-10 w-10 items-center justify-center border-l border-border text-foreground transition hover:bg-muted sm:h-11 sm:w-12"
                    onClick={() => onNavigate('NEXT')}
                    aria-label="Next month"
                >
                    ›
                </button>
            </div>

            <button
                type="button"
                className="h-10 shrink-0 rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground shadow-sm transition hover:border-ring hover:bg-muted sm:h-11 sm:px-4"
                onClick={(e) => {
                    e.stopPropagation()
                    onNavigate('TODAY')
                }}
            >
                Today
            </button>

            <RoomTabs units={units} selectedTab={selectedTab} onTabChange={onTabChange} />
        </div>
    )
}

// Source/status → bar color for the multi-unit "All Rooms" grid, per the
// requested legend (blue=Manual, red=Booking.com, orange=Airbnb,
// yellow=Pending regardless of source). Not applied to the single-room views
// - those stay exactly as the pre-existing month calendar looked.
const SOURCE_COLORS: Record<string, string> = {
    manual: 'bg-blue-500',
    'booking.com': 'bg-red-500',
    airbnb: 'bg-orange-500',
}

function sourceColor(booking: BookingRecord): string {
    if (booking.status === 'Pending') return 'bg-yellow-400'
    return SOURCE_COLORS[(booking.source ?? '').toLowerCase()] ?? 'bg-blue-500'
}

type RoomsGridProps = {
    date: Date
    units: Unit[]
    bookings: BookingRecord[]
    // Total height the user has dragged the grid to. Row height is derived
    // from this (not the other way around) so dragging actually grows the
    // rows themselves - a fixed row height with a taller scrollable
    // container just added blank space below instead of "looking bigger".
    height: number
    // Width (px) of a single day column - dragged via the vertical grip on
    // the grid's right edge, same "derive the cell size from the drag"
    // approach as row height.
    columnWidth: number
    onColumnResize: (deltaX: number) => void
    // True right after the "Today" button is clicked - highlights today's
    // column until the user clicks anywhere else (cleared by CalendarPage).
    highlightToday: boolean
    // Narrower on small screens so the sticky room label doesn't eat most of
    // the available width - see roomColumnWidth in CalendarPage.
    roomColumnWidth: number
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const MS_PER_DAY = 24 * 60 * 60 * 1000
const LEGEND_HEIGHT = 36
const HEADER_ROW_HEIGHT = 40
const MIN_ROW_HEIGHT = 36
const ROOM_COLUMN_WIDTH = 170
const ROOM_COLUMN_WIDTH_NARROW = 96
// The scrollable grid wrapper has a 2px border on top and bottom (border-2) -
// left out of the row-height math, the grid's content ends up a few px
// taller than the container, leaving a tiny sliver of vertical scrollbar.
const GRID_BORDER_HEIGHT = 4

/**
 * A custom month-timeline grid (not react-big-calendar's resource view, which
 * only renders resources as columns in Day/Week views, never Month) - one row
 * per unit, styled after Booking.com's own Extranet calendar: a two-line
 * weekend-shaded date header, a light-green "bookable" background strip per
 * day, with booking bars (colored by source) overlaid on top of it. checkIn
 * and checkOut are treated as a half-open [checkIn, checkOut) interval, same
 * as the rest of the codebase (e.g. availability.ts) - no per-source end-date
 * adjustment here, unlike the RBC-driven single-room views below.
 */
function RoomsGrid({ date, units, bookings, height, columnWidth, onColumnResize, highlightToday, roomColumnWidth }: RoomsGridProps) {
    const rangeStartDay = startOfDay(new Date(date.getFullYear(), date.getMonth(), 1))
    const totalDays = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
    const days = Array.from({ length: totalDays }, (_, i) => {
        const d = new Date(rangeStartDay)
        d.setDate(d.getDate() + i)
        return d
    })
    const dayOffset = (d: Date) => Math.round((startOfDay(d).getTime() - rangeStartDay.getTime()) / MS_PER_DAY)
    const isWeekend = (d: Date) => [0, 6].includes(d.getDay())
    const todayForHighlight = startOfDay(new Date())
    const isHighlighted = (d: Date) => highlightToday && startOfDay(d).getTime() === todayForHighlight.getTime()
    // Fixed px per column (not minmax(x, 1fr)) so the track size is fully
    // determined by columnWidth alone - a booking bar's guest-name text
    // (an absolutely-tracked grid item spanning several day columns) would
    // otherwise contribute its own unclipped intrinsic width to the grid's
    // max-content sizing, silently inflating every column on this page
    // (min-w-max below asks for exactly that max-content size) even though
    // the text visually renders truncated. A definite pixel track ignores
    // content size entirely, so overflow just clips as intended instead.
    const columns = `${roomColumnWidth}px repeat(${totalDays}, ${columnWidth}px)`
    const dayColumns = `repeat(${totalDays}, ${columnWidth}px)`
    const rowHeight = units.length > 0
        ? Math.max(MIN_ROW_HEIGHT, (height - LEGEND_HEIGHT - HEADER_ROW_HEIGHT - GRID_BORDER_HEIGHT) / units.length)
        : MIN_ROW_HEIGHT

    const [popover, setPopover] = useState<{ booking: BookingRecord; top: number; left: number } | null>(null)

    const closePopover = () => setPopover(null)

    // Every day of the month is still rendered and scrollable (so past dates
    // stay reachable) - but on first load of a month that contains today, the
    // horizontal scroll position starts at today's column instead of the
    // 1st, so already-passed days aren't what greets you by default.
    // useLayoutEffect (not useEffect) so this runs before the browser paints
    // the first frame - otherwise the user would briefly see day 1 and then
    // visibly jump to today a frame later.
    const scrollRef = useRef<HTMLDivElement>(null)
    useLayoutEffect(() => {
        if (!scrollRef.current) return
        const today = startOfDay(new Date())
        const isCurrentMonth = date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth()
        scrollRef.current.scrollLeft = isCurrentMonth ? Math.max(0, dayOffset(today)) * columnWidth : 0
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [date.getFullYear(), date.getMonth()])

    return (
        <div className="relative">
            <div ref={scrollRef} className="overflow-x-auto rounded-lg border-2 border-border">
            <div className="min-w-max">
                <div className="flex items-center gap-4 border-b-2 border-border bg-muted px-3 py-2 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-blue-500" /> Manual</span>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-red-500" /> Booking.com</span>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-orange-500" /> Airbnb</span>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-yellow-400" /> Pending</span>
                    <span className="ml-auto flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-50 ring-1 ring-inset ring-emerald-200" /> Bookable</span>
                </div>

                <div className="grid" style={{ gridTemplateColumns: columns }}>
                    <div className="sticky left-0 z-20 flex items-end bg-card p-2 text-xs font-medium text-muted-foreground">Room</div>
                    {days.map((d) => (
                        <div
                            key={d.getTime()}
                            className={[
                                'border-l-2 border-border py-1.5 text-center',
                                isHighlighted(d) ? 'bg-accent ring-1 ring-inset ring-ring' : isWeekend(d) ? 'bg-muted' : 'bg-card',
                            ].join(' ')}
                        >
                            <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{format(d, 'EEE')}</div>
                            <div className={['text-xs font-semibold', isHighlighted(d) ? 'text-accent-foreground' : isWeekend(d) ? 'text-foreground' : 'text-muted-foreground'].join(' ')}>
                                {format(d, 'd')}
                            </div>
                        </div>
                    ))}
                </div>

                {units.map((unit) => {
                    const unitBookings = bookings.filter((b) => b.unitId === unit._id)
                    return (
                        <div key={unit._id} className="grid border-t-2 border-border" style={{ gridTemplateColumns: columns, height: rowHeight }}>
                            <div className="sticky left-0 z-20 flex h-full items-center bg-card p-2 text-sm font-medium text-foreground">
                                {unit.name}
                            </div>
                            <div
                                className="relative grid h-full"
                                style={{ gridColumn: `2 / span ${totalDays}`, gridTemplateColumns: dayColumns }}
                                onClick={closePopover}
                            >
                                {days.map((d, i) => (
                                    <div
                                        key={`bg-${d.getTime()}`}
                                        style={{ gridColumn: i + 1, gridRow: 1 }}
                                        className={[
                                            'border-l-2 border-border',
                                            isHighlighted(d) ? 'bg-accent' : isWeekend(d) ? 'bg-emerald-50/60' : 'bg-emerald-50/30',
                                        ].join(' ')}
                                    />
                                ))}
                                {unitBookings.map((booking) => {
                                    const startCol = Math.max(0, dayOffset(new Date(booking.checkIn)))
                                    const endCol = Math.min(totalDays, dayOffset(new Date(booking.checkOut)))
                                    if (endCol <= startCol) return null
                                    return (
                                        <button
                                            key={booking._id}
                                            type="button"
                                            title={booking.guestName}
                                            onClick={(e) => {
                                                e.stopPropagation()
                                                const rect = e.currentTarget.getBoundingClientRect()
                                                setPopover((current) =>
                                                    current?.booking._id === booking._id ? null : { booking, top: rect.bottom + 6, left: rect.left }
                                                )
                                            }}
                                            style={{ gridColumn: `${startCol + 1} / ${endCol + 1}`, gridRow: 1 }}
                                            className={[sourceColor(booking), 'z-10 mx-px my-1 flex items-center truncate rounded px-1.5 text-left text-[11px] font-medium text-white shadow-sm'].join(' ')}
                                        >
                                            {booking.guestName}
                                        </button>
                                    )
                                })}
                            </div>
                        </div>
                    )
                })}
            </div>
            </div>

            <ColumnResizeHandle onDrag={onColumnResize} />

            {popover && (
                <>
                    <div className="fixed inset-0 z-30" onClick={closePopover} />
                    <div
                        className="fixed z-40 w-56 rounded-lg border border-border bg-popover p-3 text-xs shadow-lg"
                        style={{ top: popover.top, left: popover.left }}
                    >
                        <div className="flex items-start justify-between gap-2">
                            <p className="font-semibold text-popover-foreground">{popover.booking.guestName}</p>
                            <button type="button" onClick={closePopover} className="text-muted-foreground hover:text-foreground">✕</button>
                        </div>
                        <p className="mt-1 text-muted-foreground">
                            {new Date(popover.booking.checkIn).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                            {' – '}
                            {new Date(popover.booking.checkOut).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                        </p>
                        <div className="mt-2 flex items-center gap-2">
                            <span className={[sourceColor(popover.booking), 'h-2 w-2 rounded-full'].join(' ')} />
                            <span className="text-muted-foreground">{popover.booking.source ?? 'Manual'}{popover.booking.status ? ` · ${popover.booking.status}` : ''}</span>
                        </div>
                    </div>
                </>
            )}
        </div>
    )
}

const CALENDAR_MIN_HEIGHT = 340
const CALENDAR_MAX_HEIGHT = 1400
const COLUMN_MIN_WIDTH = 22
const COLUMN_MAX_WIDTH = 160
// Wide enough for a day to read as a day: the date header sits comfortably on
// two lines and a booking bar shows a usable amount of the guest's name. The
// month deliberately overflows and scrolls horizontally at this size rather
// than being squeezed to fit - fitting all 31 columns on screen at once makes
// every column too narrow to read, and still leaves dead space on the right
// of a wide monitor. Both are only starting points; the grip on the grid's
// right edge resizes columns between COLUMN_MIN_WIDTH and COLUMN_MAX_WIDTH.
const DAY_COLUMN_WIDTH = 70
const DAY_COLUMN_WIDTH_NARROW = 26

/**
 * A drag-to-resize grip on the grid's right edge - lets the user widen/narrow
 * every date column at once (wider = more detail per day, narrower = more
 * days visible at a glance), the horizontal counterpart of ResizeHandle
 * below. Fixed to the visible viewport edge (not the scrolled content) so
 * it's reachable no matter how far the grid is scrolled horizontally.
 */
function ColumnResizeHandle({ onDrag }: { onDrag: (deltaX: number) => void }) {
    const draggingRef = useRef(false)
    const lastXRef = useRef(0)

    useEffect(() => {
        const handleMove = (clientX: number) => {
            if (!draggingRef.current) return
            onDrag(clientX - lastXRef.current)
            lastXRef.current = clientX
        }
        const handleMouseMove = (e: MouseEvent) => handleMove(e.clientX)
        // preventDefault so dragging the handle doesn't also scroll the page
        // vertically on a touchscreen - passive: false is required for that.
        const handleTouchMove = (e: TouchEvent) => {
            if (!draggingRef.current) return
            e.preventDefault()
            const touch = e.touches[0]
            if (touch) handleMove(touch.clientX)
        }
        const stopDragging = () => {
            draggingRef.current = false
            document.body.style.cursor = ''
            document.body.style.userSelect = ''
        }
        window.addEventListener('mousemove', handleMouseMove)
        window.addEventListener('mouseup', stopDragging)
        window.addEventListener('touchmove', handleTouchMove, { passive: false })
        window.addEventListener('touchend', stopDragging)
        window.addEventListener('touchcancel', stopDragging)
        return () => {
            window.removeEventListener('mousemove', handleMouseMove)
            window.removeEventListener('mouseup', stopDragging)
            window.removeEventListener('touchmove', handleTouchMove)
            window.removeEventListener('touchend', stopDragging)
            window.removeEventListener('touchcancel', stopDragging)
        }
    }, [onDrag])

    const startDragging = (e: React.MouseEvent) => {
        draggingRef.current = true
        lastXRef.current = e.clientX
        document.body.style.cursor = 'col-resize'
        document.body.style.userSelect = 'none'
    }

    const startTouchDragging = (e: React.TouchEvent) => {
        const touch = e.touches[0]
        if (!touch) return
        draggingRef.current = true
        lastXRef.current = touch.clientX
    }

    return (
        <div
            onMouseDown={startDragging}
            onTouchStart={startTouchDragging}
            role="separator"
            aria-orientation="vertical"
            aria-label="Drag to resize date columns"
            // Positioned relative to RoomsGrid's outer (non-scrolling)
            // wrapper, not the horizontally-scrolling grid content - so it
            // stays pinned to the visible right edge no matter how far the
            // grid is scrolled, instead of scrolling away with the content.
            className="group absolute right-0 z-30 flex w-6 cursor-col-resize touch-none items-center justify-center sm:w-4"
            style={{ top: LEGEND_HEIGHT, bottom: 0 }}
        >
            <div className="h-12 w-1 rounded-full bg-border transition group-hover:bg-primary" />
        </div>
    )
}

/**
 * A drag-to-resize grip below the calendar area - lets the user grow/shrink
 * how much vertical space the calendar takes up instead of it being fixed.
 * Tracks the drag on window listeners (not just the handle itself) so a fast
 * drag that outruns the cursor's exact pixel doesn't drop the gesture.
 */
function ResizeHandle({ onDrag }: { onDrag: (deltaY: number) => void }) {
    const draggingRef = useRef(false)
    const lastYRef = useRef(0)

    useEffect(() => {
        const handleMove = (clientY: number) => {
            if (!draggingRef.current) return
            onDrag(clientY - lastYRef.current)
            lastYRef.current = clientY
        }
        const handleMouseMove = (e: MouseEvent) => handleMove(e.clientY)
        // preventDefault so dragging the handle doesn't also scroll the page
        // on a touchscreen - passive: false is required for that.
        const handleTouchMove = (e: TouchEvent) => {
            if (!draggingRef.current) return
            e.preventDefault()
            const touch = e.touches[0]
            if (touch) handleMove(touch.clientY)
        }
        const stopDragging = () => {
            draggingRef.current = false
            document.body.style.cursor = ''
            document.body.style.userSelect = ''
        }
        window.addEventListener('mousemove', handleMouseMove)
        window.addEventListener('mouseup', stopDragging)
        window.addEventListener('touchmove', handleTouchMove, { passive: false })
        window.addEventListener('touchend', stopDragging)
        window.addEventListener('touchcancel', stopDragging)
        return () => {
            window.removeEventListener('mousemove', handleMouseMove)
            window.removeEventListener('mouseup', stopDragging)
            window.removeEventListener('touchmove', handleTouchMove)
            window.removeEventListener('touchend', stopDragging)
            window.removeEventListener('touchcancel', stopDragging)
        }
    }, [onDrag])

    const startDragging = (e: React.MouseEvent) => {
        draggingRef.current = true
        lastYRef.current = e.clientY
        document.body.style.cursor = 'row-resize'
        document.body.style.userSelect = 'none'
    }

    const startTouchDragging = (e: React.TouchEvent) => {
        const touch = e.touches[0]
        if (!touch) return
        draggingRef.current = true
        lastYRef.current = touch.clientY
    }

    return (
        <div
            onMouseDown={startDragging}
            onTouchStart={startTouchDragging}
            role="separator"
            aria-orientation="horizontal"
            aria-label="Drag to resize the calendar"
            className="group flex h-6 w-full shrink-0 cursor-row-resize touch-none items-center justify-center sm:h-4"
        >
            <div className="h-1 w-12 rounded-full bg-border transition group-hover:bg-primary" />
        </div>
    )
}

const localizer = dateFnsLocalizer({
    format,
    parse,
    startOfWeek,
    getDay,
    locales: {}
})

// Below this, phones don't have enough width for the desktop defaults - a
// narrower room-label column and day columns let a useful few days show up
// without the user having to manually drag-resize before the grid is usable.
const NARROW_VIEWPORT_QUERY = '(max-width: 639px)'
const isNarrowViewport = () => typeof window !== 'undefined' && window.matchMedia(NARROW_VIEWPORT_QUERY).matches

function CalendarPage() {
    const { id } = useParams()
    const [bookings, setBookings] = useState<BookingRecord[]>([])
    const [units, setUnits] = useState<Unit[]>([])
    const [selectedTab, setSelectedTab] = useState('all')
    const [propertyPrice, setPropertyPrice] = useState<number | null>(null)
    const [selectedEvent, setSelectedEvent] = useState<BookingRecord | null>(null)
    const [currentDate, setCurrentDate] = useState(() => new Date())
    const [calendarHeight, setCalendarHeight] = useState(() => (isNarrowViewport() ? 420 : 560))
    const [columnWidth, setColumnWidth] = useState(() => (isNarrowViewport() ? DAY_COLUMN_WIDTH_NARROW : DAY_COLUMN_WIDTH))
    // Not user-draggable (unlike columnWidth/calendarHeight above), so this
    // stays reactive to viewport changes (e.g. rotating the phone) instead of
    // only being read once at mount.
    const [roomColumnWidth, setRoomColumnWidth] = useState(() => (isNarrowViewport() ? ROOM_COLUMN_WIDTH_NARROW : ROOM_COLUMN_WIDTH))
    // Highlights today's column in the All Rooms grid right after "Today" is
    // clicked; cleared by the click-anywhere-else handler on the page wrapper.
    const [highlightToday, setHighlightToday] = useState(false)

    useEffect(() => {
        const mql = window.matchMedia(NARROW_VIEWPORT_QUERY)
        const handleChange = (e: MediaQueryList | MediaQueryListEvent) => {
            setRoomColumnWidth(e.matches ? ROOM_COLUMN_WIDTH_NARROW : ROOM_COLUMN_WIDTH)
        }
        handleChange(mql)
        mql.addEventListener('change', handleChange)
        return () => mql.removeEventListener('change', handleChange)
    }, [])

    const handleResize = (deltaY: number) => {
        setCalendarHeight((h) => Math.min(CALENDAR_MAX_HEIGHT, Math.max(CALENDAR_MIN_HEIGHT, h + deltaY)))
    }

    const handleColumnResize = (deltaX: number) => {
        setColumnWidth((w) => Math.min(COLUMN_MAX_WIDTH, Math.max(COLUMN_MIN_WIDTH, w + deltaX)))
    }

    const unitNameById = useMemo(() => {
        const map: Record<string, string> = {}
        units.forEach((unit) => { map[unit._id] = unit.name })
        return map
    }, [units])

    const handleNavigate = (action: 'PREV' | 'NEXT' | 'TODAY' | 'DATE', newDate?: Date) => {
        if (action === 'PREV') {
            setHighlightToday(false)
            setCurrentDate((date) => subMonths(date, 1))
            return
        }

        if (action === 'NEXT') {
            setHighlightToday(false)
            setCurrentDate((date) => addMonths(date, 1))
            return
        }

        if (action === 'TODAY') {
            setCurrentDate(new Date())
            setHighlightToday(true)
            return
        }

        if (newDate) {
            setHighlightToday(false)
            setCurrentDate(newDate)
        }
    }

    const showRoomsGrid = units.length > 1 && selectedTab === 'all'

    const events = useMemo(
        () =>
            bookings
                .filter((booking) => selectedTab === 'all' || booking.unitId === selectedTab)
                .map((booking) => {
                    // checkOut is always an exclusive boundary (the guest leaves that
                    // morning, doesn't occupy that night) regardless of source -
                    // Booking.com's own iCal DTEND uses the same convention, so this
                    // shift back to the last occupied night applies uniformly.
                    const endDate = new Date(booking.checkOut)
                    endDate.setDate(endDate.getDate() - 1)
                    const unitName = booking.unitId ? unitNameById[booking.unitId] : undefined
                    return {
                        title: unitName ? `${unitName} - ${booking.guestName}` : booking.guestName,
                        start: new Date(booking.checkIn),
                        end: endDate,
                        resource: booking
                    }
                }) as CalendarEvent[],
        [bookings, selectedTab, unitNameById]
    )

    const formatDate = (value: string | Date) =>
        new Intl.DateTimeFormat('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric'
        }).format(new Date(value))

    useEffect(() => {
        const fetchBookings = async () => {
            if (!id) return

            const [bookingData, propertyData, unitData] = await Promise.all([
                getBookings(id),
                getProperties(),
                getUnits(id)
            ])

            setBookings(bookingData as BookingRecord[])
            setUnits(unitData)
            setSelectedTab('all')

            const property = (propertyData as PropertyRecord[]).find((item) => item._id === id)
            setPropertyPrice(property?.price ?? null)
        }

        fetchBookings()
    }, [id])

    return (
        <div
            onClick={() => setHighlightToday(false)}
            className={[
                'flex w-full flex-col gap-4 px-4 pb-4 text-foreground',
                showRoomsGrid ? '' : 'mx-auto max-w-[1700px] xl:h-full xl:min-h-0 xl:flex-row',
            ].join(' ')}
        >
            <div className="flex min-w-0 flex-col bg-card p-4 sm:p-3 xl:flex-1 xl:min-h-0">
                <div className="flex min-h-[400px] flex-col xl:flex-1">
                    <CustomToolbar
                        date={currentDate}
                        onNavigate={handleNavigate}
                        units={units}
                        selectedTab={selectedTab}
                        onTabChange={setSelectedTab}
                    />
                    {showRoomsGrid ? (
                        <>
                            <div style={{ height: calendarHeight }} className="overflow-y-auto">
                                <RoomsGrid
                                    date={currentDate}
                                    units={units}
                                    bookings={bookings}
                                    height={calendarHeight}
                                    columnWidth={columnWidth}
                                    onColumnResize={handleColumnResize}
                                    highlightToday={highlightToday}
                                    roomColumnWidth={roomColumnWidth}
                                />
                            </div>
                            <ResizeHandle onDrag={handleResize} />
                        </>
                    ) : (
                        <div className="h-[420px] xl:h-auto xl:flex-1 xl:min-h-0">
                            <Calendar
                                localizer={localizer}
                                events={events}
                                startAccessor="start"
                                endAccessor="end"
                                defaultView="month"
                                views={[Views.MONTH]}
                                toolbar={false}
                                date={currentDate}
                                onSelectEvent={(event) => setSelectedEvent(event.resource)}
                                style={{ height: '100%' }}
                            />
                        </div>
                    )}
                </div>
            </div>

            {!showRoomsGrid && (
            <aside className="w-full space-y-4 bg-card p-4 sm:p-5 xl:sticky xl:top-4 xl:w-[520px]">
                <div className=" border border-border bg-muted p-4">
                    <label className="mb-2 block text-sm font-medium text-foreground">
                        Guest name
                    </label>
                    <div className="rounded-lg border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
                        {selectedEvent?.guestName ?? 'No booking selected'}
                    </div>

                    {units.length > 0 && (
                        <>
                            <label className="mb-2 mt-4 block text-sm font-medium text-foreground">
                                Unit
                            </label>
                            <div className="rounded-lg border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
                                {selectedEvent?.unitId ? (unitNameById[selectedEvent.unitId] ?? 'Unassigned') : selectedEvent ? 'Unassigned' : 'Select a booking'}
                            </div>
                        </>
                    )}

                    <div className="mt-4 grid gap-3">
                        <div>
                            <label className="mb-2 block text-sm font-medium text-foreground">
                                Check in
                            </label>
                            <div className="rounded-lg border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
                                {selectedEvent ? formatDate(selectedEvent.checkIn) : 'Select a booking'}
                            </div>
                        </div>
                        <div>
                            <label className="mb-2 block text-sm font-medium text-foreground">
                                Check out
                            </label>
                            <div className="rounded-lg border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
                                {selectedEvent ? formatDate(selectedEvent.checkOut) : 'Select a booking'}
                            </div>
                        </div>
                        <div>
                            <label className="mb-2 block text-sm font-medium text-foreground">
                                Price
                            </label>
                            <div className="rounded-lg border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground">
                                {(() => {
                                    // Prefer the booking's own recorded price (what it was
                                    // actually sold for) over the property's legacy fallback
                                    // price, which is only ever a placeholder for bookings
                                    // that never got their own totalPrice/pricePerNight (e.g.
                                    // synced-but-priceless Booking.com events).
                                    const bookingAmount = selectedEvent?.totalPrice ?? selectedEvent?.pricePerNight
                                    if (bookingAmount !== undefined) {
                                        return `${selectedEvent?.currency ?? 'LKR'} ${bookingAmount.toLocaleString()}`
                                    }
                                    return propertyPrice !== null ? `$${propertyPrice}` : 'N/A'
                                })()}
                            </div>
                        </div>
                    </div>
                </div>

                <div className=" border border-border p-4 space-y-4 text-sm text-foreground">
                    <div>
                        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            Open or close for bookings
                        </p>
                        <div className="flex items-center gap-4">
                            <label className="flex items-center gap-2">
                                <input type="radio" name="availability" defaultChecked />
                                <span>Open</span>
                            </label>
                            <label className="flex items-center gap-2">
                                <input type="radio" name="availability" />
                                <span>Closed</span>
                            </label>
                        </div>
                    </div>

                    <div>
                        <label className="mb-2 block text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            Minimum length of stay
                        </label>
                        <div className="rounded-lg border border-border bg-muted px-3 py-2 text-muted-foreground">
                            1 night
                        </div>
                    </div>

                    <div>
                        <label className="mb-2 block text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            Minimum advance reservation
                        </label>
                        <div className="rounded-lg border border-border bg-muted px-3 py-2 text-muted-foreground">
                            None
                        </div>
                    </div>
                </div>
            </aside>
            )}
        </div>
    )
}

export default CalendarPage
