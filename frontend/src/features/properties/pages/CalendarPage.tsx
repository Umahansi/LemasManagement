import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { BedDouble, CalendarDays, CalendarRange, ChevronLeft, ChevronRight, ExternalLink, GanttChart, Phone, Plus, Users, X } from 'lucide-react'
import { getBookings } from '../../bookings/services/bookingService'
import { useAuth } from '../../auth/AuthContext'
import { getUnits, type Unit } from '../services/unitService'
import StayOverviewGrid from '../components/StayOverviewGrid'
import { getClosedNights } from '../services/nestizService'
import BookingFormPage from '../../bookings/pages/BookingFormPage'

// What the booking pop-up opens on: dates/room picked on the grid, or an existing booking.
type BookingDraft = { unitId?: string; unitIds?: string[]; checkIn?: Date; checkOut?: Date; bookingId?: string }
import MonthCalendarView from '../components/MonthCalendarView'
import ChannelMark from '../components/ChannelMark'
import { CHANNELS, channelFor } from '../components/channels'
import { addDays, isPending, startOfDay, type StayBooking } from '../components/stayOverview'
import { bookingTotal } from '../../bookings/utils/bookingTotal'

type ViewMode = 'timeline' | 'calendar'
const VIEW_STORAGE_KEY = 'calendarViewMode'
// Few rooms -> the month calendar reads better; many rooms -> the timeline.
const CALENDAR_VIEW_MAX_UNITS = 4

const VIEWS = [
    { label: 'Week', days: 7 },
    { label: '2 weeks', days: 14 },
    { label: 'Month', days: 31 },
] as const

const toInputDate = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const fromInputDate = (value: string) => {
    const [y, m, d] = value.split('-').map(Number)
    return new Date(y, m - 1, d)
}

const formatDay = (value: string | Date) =>
    new Date(value).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })

const NARROW_QUERY = '(max-width: 639px)'

function CalendarPage() {
    const { id } = useParams()
    const [units, setUnits] = useState<Unit[]>([])
    const [bookings, setBookings] = useState<StayBooking[]>([])
    const [closedByType, setClosedByType] = useState<Map<string, { from: Date; to: Date }[]>>(new Map())
    const [loading, setLoading] = useState(true)
    // Start one day before today, so yesterday's check-outs are still in view.
    const [startDate, setStartDate] = useState(() => addDays(startOfDay(new Date()), -1))
    // A week fits a phone screen without sideways scrolling; 2 weeks elsewhere.
    const [dayCount, setDayCount] = useState<number>(() => (window.matchMedia('(max-width: 639px)').matches ? 7 : 14))
    const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
    const [savedView, setSavedView] = useState<ViewMode | null>(() => {
        const v = localStorage.getItem(VIEW_STORAGE_KEY)
        return v === 'timeline' || v === 'calendar' ? v : null
    })
    const [draft, setDraft] = useState<BookingDraft | null>(null)
    // Bumped after the pop-up saves or deletes, so the grid reloads its bookings.
    const [reloadKey, setReloadKey] = useState(0)
    const [selected, setSelected] = useState<{ booking: StayBooking; top: number; left: number } | null>(null)
    const [isNarrow, setIsNarrow] = useState(() => window.matchMedia(NARROW_QUERY).matches)
    const [containerWidth, setContainerWidth] = useState(0)
    const scrollerRef = useRef<HTMLDivElement>(null)
    const [loadedFor, setLoadedFor] = useState(id)
    if (loadedFor !== id) {
        setLoadedFor(id)
        setLoading(true)
        setSelected(null)
    }

    useEffect(() => {
        if (!id) return
        let cancelled = false
        Promise.all([getBookings(id), getUnits(id)])
            .then(([bookingData, unitData]) => {
                if (cancelled) return
                setBookings(
                    (bookingData as StayBooking[]).filter((b) => (b.status ?? '').toLowerCase() !== 'cancelled')
                )
                setUnits(unitData)
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [id, reloadKey])

    useEffect(() => {
        if (!id) return
        let cancelled = false
        getClosedNights(id, 365)
            .then((result) => {
                if (cancelled) return
                const map = new Map<string, { from: Date; to: Date }[]>()
                result.roomTypes.forEach((rt) => {
                    if (rt.closed.length === 0) return
                    map.set(rt.unitTypeSlug, rt.closed.map((r) => ({
                        from: fromInputDate(r.from), to: fromInputDate(r.to),
                    })))
                })
                setClosedByType(map)
            })
            .catch(() => { /* the grid still works without this overlay */ })
        return () => { cancelled = true }
    }, [id, reloadKey])

    useEffect(() => {
        const mql = window.matchMedia(NARROW_QUERY)
        const onChange = (e: MediaQueryListEvent) => setIsNarrow(e.matches)
        mql.addEventListener('change', onChange)
        return () => mql.removeEventListener('change', onChange)
    }, [])

    // Fit the chosen range to the available width; it only scrolls
    // sideways once days would get narrower than readable.
    useLayoutEffect(() => {
        const el = scrollerRef.current
        if (!el) return
        const observer = new ResizeObserver(([entry]) => setContainerWidth(entry.contentRect.width))
        observer.observe(el)
        return () => observer.disconnect()
    }, [loading])

    const roomColumnWidth = isNarrow ? 96 : 144
    const minDayWidth = isNarrow ? 36 : 46
    const dayWidth = Math.max(minDayWidth, Math.floor((containerWidth - roomColumnWidth) / dayCount) || minDayWidth)

    const viewMode: ViewMode = savedView ?? (units.length <= CALENDAR_VIEW_MAX_UNITS ? 'calendar' : 'timeline')
    const chooseView = (v: ViewMode) => {
        setSavedView(v)
        localStorage.setItem(VIEW_STORAGE_KEY, v)
    }
    // Monthly occupancy: booked room-nights out of (rooms x days in the month).
    // Always the whole month (the one shown in Calendar view, the current month
    // otherwise) - the timeline's 2-week / month range doesn't change it.
    // Calendar view: the month on screen. Timeline: the month of the focus day
    // (the timeline starts one lead-in day earlier), so moving the dates with
    // the arrows or the date picker moves the occupancy to that month too.
    const occupancyMonth = useMemo(() => {
        if (viewMode === 'calendar') return month
        const focus = addDays(startDate, 1)
        return new Date(focus.getFullYear(), focus.getMonth(), 1)
    }, [viewMode, month, startDate])
    const periodStart = occupancyMonth
    const periodDays = new Date(occupancyMonth.getFullYear(), occupancyMonth.getMonth() + 1, 0).getDate()
    const periodStartMs = periodStart.getTime()
    const occupancy = useMemo(() => {
        const startMs = periodStartMs
        const endMs = addDays(new Date(startMs), periodDays).getTime()
        const activeUnits = units.filter((u) => u.status === 'Active')
        const rooms = Math.max(1, activeUnits.length)
        const inactiveIds = new Set(units.filter((u) => u.status !== 'Active').map((u) => u._id))
        let bookedNights = 0
        bookings.forEach((b) => {
            if (b.unitId && inactiveIds.has(b.unitId)) return
            const from = Math.max(startMs, startOfDay(new Date(b.checkIn)).getTime())
            const to = Math.min(endMs, startOfDay(new Date(b.checkOut)).getTime())
            if (to > from) bookedNights += Math.round((to - from) / 86_400_000)
        })
        const totalNights = rooms * periodDays
        bookedNights = Math.min(bookedNights, totalNights)
        return { rooms, bookedNights, totalNights, pct: Math.round((bookedNights / totalNights) * 100) }
    }, [bookings, units, periodStartMs, periodDays])
    const periodLabel = occupancyMonth.toLocaleDateString(undefined, {
        month: 'long',
        ...(occupancyMonth.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}),
    })

    const shiftMonth = (n: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1))
    const goToday = () => {
        setStartDate(addDays(startOfDay(new Date()), -1))
        setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))
    }
    const showPopover = (booking: StayBooking, rect: DOMRect) => {
        const width = 288
        const left = Math.min(window.innerWidth - width - 12, Math.max(12, rect.left))
        const top = rect.bottom + 260 > window.innerHeight ? Math.max(12, rect.top - 250) : rect.bottom + 6
        setSelected((cur) => (cur?.booking._id === booking._id ? null : { booking, top, left }))
    }

    const unitName = (unitId?: string) => units.find((u) => u._id === unitId)?.name

    const shift = (days: number) => setStartDate((d) => addDays(d, days))

    // Clicking or dragging across days opens the quick reservation popup.
    // Clients see the calendar read-only: no creating or opening bookings.
    const { isClient } = useAuth()
    // unitIds: every room a drag covered, when it spanned more than one.
    const openNewBooking = (unitId?: string, checkIn?: Date, checkOut?: Date, unitIds?: string[]) => {
        if (isClient) return
        const from = checkIn ?? startOfDay(new Date())
        setSelected(null)
        setDraft({ unitId, unitIds, checkIn: from, checkOut: checkOut ?? addDays(from, 1) })
    }


    return (
        <div className="flex h-full flex-col bg-card text-foreground">
            {/* Toolbar */}
            <div className="flex shrink-0 flex-wrap items-center gap-2 px-3 pb-3 pt-3 sm:gap-3 sm:px-6 sm:pb-4 sm:pt-6">
                <div role="tablist" aria-label="View" className="flex rounded-md bg-muted p-1">
                    {([
                        { v: 'calendar', label: 'Calendar', Icon: CalendarRange },
                        { v: 'timeline', label: 'Timeline', Icon: GanttChart },
                    ] as const).map(({ v, label, Icon }) => (
                        <button
                            key={v}
                            type="button"
                            role="tab"
                            aria-selected={viewMode === v}
                            onClick={() => chooseView(v)}
                            className={`inline-flex h-7 items-center gap-1.5 rounded px-3 text-sm font-medium transition-colors ${
                                viewMode === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            <Icon className="h-4 w-4" />
                            <span className="hidden sm:inline">{label}</span>
                        </button>
                    ))}
                </div>

                {viewMode === 'calendar' ? (
                    <>
                        <div className="flex items-center rounded-md border border-border bg-card shadow-sm">
                            <button
                                type="button"
                                onClick={() => shiftMonth(-1)}
                                aria-label="Previous month"
                                className="flex h-9 w-9 items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                                <ChevronLeft className="h-4 w-4" />
                            </button>
                            <span className="flex h-9 min-w-36 items-center justify-center border-x border-border px-3 text-sm font-semibold">
                                {month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
                            </span>
                            <button
                                type="button"
                                onClick={() => shiftMonth(1)}
                                aria-label="Next month"
                                className="flex h-9 w-9 items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                                <ChevronRight className="h-4 w-4" />
                            </button>
                        </div>
                        <button
                            type="button"
                            onClick={goToday}
                            className="h-9 rounded-md border border-border bg-card px-3 text-sm font-medium shadow-sm hover:bg-muted"
                        >
                            Today
                        </button>
                    </>
                ) : (
                    <>
                    <div className="flex items-center rounded-md border border-border bg-card shadow-sm">
                        <button
                            type="button"
                            onClick={() => shift(-7)}
                            aria-label="Previous week"
                            className="flex h-9 w-9 items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                            <ChevronLeft className="h-4 w-4" />
                        </button>
                        <label className="relative flex h-9 items-center gap-2 border-x border-border px-2 text-sm font-medium">
                            <CalendarDays className="hidden h-4 w-4 text-muted-foreground sm:block" />
                            <input
                                type="date"
                                value={toInputDate(startDate)}
                                onChange={(e) => e.target.value && setStartDate(fromInputDate(e.target.value))}
                                aria-label="Start date"
                                className="w-[7.5rem] bg-transparent text-sm outline-none sm:w-auto"
                            />
                        </label>
                        <button
                            type="button"
                            onClick={() => shift(7)}
                            aria-label="Next week"
                            className="flex h-9 w-9 items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                            <ChevronRight className="h-4 w-4" />
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={goToday}
                        className="h-9 rounded-md border border-border bg-card px-3 text-sm font-medium shadow-sm hover:bg-muted"
                    >
                        Today
                    </button>

                    <div role="tablist" aria-label="Range" className="flex rounded-md bg-muted p-1">
                        {VIEWS.map((v) => (
                            <button
                                key={v.days}
                                type="button"
                                role="tab"
                                aria-selected={dayCount === v.days}
                                onClick={() => setDayCount(v.days)}
                                className={`h-7 rounded px-3 text-sm font-medium transition-colors ${
                                    dayCount === v.days ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                                }`}
                            >
                                {v.label}
                            </button>
                        ))}
                    </div>
                    </>
                )}

                <span
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border border-sky-200 bg-sky-50 px-2.5 text-sm font-semibold text-sky-900 sm:px-3 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200"
                    title={`${occupancy.bookedNights} of ${occupancy.totalNights} room-nights booked (${occupancy.rooms} ${occupancy.rooms === 1 ? 'room' : 'rooms'} × ${periodDays} days)`}
                >
                    <BedDouble className="h-4 w-4" />
                    {/* Short on phones ("Nov 10%"), full from sm up */}
                    <span className="sm:hidden">
                        {periodLabel.slice(0, 3)} {occupancy.pct}%
                    </span>
                    <span className="hidden sm:inline">
                        {periodLabel} occupancy {occupancy.pct}% · {occupancy.bookedNights}/{occupancy.totalNights} room-nights
                    </span>
                </span>

                {!isClient && <button
                    type="button"
                    onClick={() => openNewBooking()}
                    title="New booking - or click / drag across days on the calendar (drag down several rooms for a group)"
                    aria-label="New booking"
                    className="ml-auto inline-flex h-9 w-9 items-center justify-center gap-2 rounded-md bg-primary text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 sm:w-auto sm:px-4"
                >
                    <Plus className="h-4 w-4" />
                    <span className="hidden sm:inline">New booking</span>
                </button>}
            </div>

            {/* Legend */}
            <div className="hidden shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-y border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground sm:flex sm:px-6">
                {CHANNELS.map((c) => (
                    <span key={c.key} className="inline-flex items-center gap-1.5 font-medium text-foreground">
                        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded px-1" style={{ background: c.bg }}>
                            <ChannelMark channel={c} size={14} />
                        </span>
                        {c.label}
                    </span>
                ))}
                <span className="inline-flex items-center gap-1.5">
                    <span className="h-3 w-4 rounded-sm bg-muted outline-2 -outline-offset-2 outline-dashed outline-amber-400" />
                    Pending
                </span>
                {viewMode === 'timeline' && (
                    <span className="hidden sm:inline">· Numbers in each room-type row = rooms still free that night</span>
                )}
                {!isClient && <span className="ml-auto hidden md:inline">Click or drag across empty days to add a booking</span>}
            </div>

            {/* Grid */}
            <div className="min-h-0 flex-1 px-2 pb-2 pt-1 sm:px-6 sm:pb-6 sm:pt-4">
            <div ref={scrollerRef} className="relative h-full overflow-auto rounded-xl border border-border bg-card">
                {loading ? (
                    <div className="space-y-2 p-5" aria-busy="true">
                        {Array.from({ length: 8 }).map((_, i) => (
                            <div key={i} className="h-9 animate-pulse rounded bg-muted" />
                        ))}
                    </div>
                ) : (
                    viewMode === 'calendar' ? (
                        <MonthCalendarView
                            dense={isNarrow}
                            units={units}
                            bookings={bookings}
                            month={month}
                            onBookingClick={showPopover}
                            onEmptyClick={openNewBooking}
                        />
                    ) : (
                        <StayOverviewGrid
                            units={units}
                            bookings={bookings}
                            startDate={startDate}
                            dayCount={dayCount}
                            dayWidth={dayWidth}
                            roomColumnWidth={roomColumnWidth}
                            onBookingClick={showPopover}
                            onEmptyClick={openNewBooking}
                            closedByType={closedByType}
                        />
                    )
                )}
            </div>
            </div>

            {draft && id && (
                <BookingFormPage
                    variant="modal"
                    propertyId={id}
                    bookingId={draft.bookingId}
                    prefill={
                        draft.bookingId
                            ? undefined
                            : {
                                  checkIn: draft.checkIn ? toInputDate(draft.checkIn) : undefined,
                                  checkOut: draft.checkOut ? toInputDate(draft.checkOut) : undefined,
                                  unitId: draft.unitId,
                                  unitIds: draft.unitIds,
                              }
                    }
                    onClose={() => setDraft(null)}
                    onChanged={() => setReloadKey((k) => k + 1)}
                />
            )}

            {selected && (
                <BookingPopover
                    booking={selected.booking}
                    unitName={unitName(selected.booking.unitId)}
                    top={selected.top}
                    left={selected.left}
                    onClose={() => setSelected(null)}
                    onOpen={
                        isClient
                            ? undefined
                            : () => {
                                  setDraft({ bookingId: selected.booking._id })
                                  setSelected(null)
                              }
                    }
                />
            )}
        </div>
    )
}

type PopoverProps = {
    booking: StayBooking
    unitName?: string
    top: number
    left: number
    onClose: () => void
    // Omitted for clients (read-only) - hides the "Open booking" button.
    onOpen?: () => void
}

function BookingPopover({ booking, unitName, top, left, onClose, onOpen }: PopoverProps) {
    // On phones the details open as a bottom sheet instead of a box next to the bar.
    const isSheet = window.matchMedia('(max-width: 639px)').matches
    const nights = Math.max(
        1,
        Math.round((startOfDay(new Date(booking.checkOut)).getTime() - startOfDay(new Date(booking.checkIn)).getTime()) / 86_400_000)
    )
    const channel = channelFor(booking.source)

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [onClose])

    return (
        <>
            <div className={`fixed inset-0 z-40 ${isSheet ? 'bg-black/40' : ''}`} onClick={onClose} />
            <div
                role="dialog"
                aria-label={`Booking for ${booking.guestName}`}
                // Phones: a sheet sliding up from the bottom; larger screens: next to the booking.
                className="fixed inset-x-0 bottom-0 z-50 rounded-t-2xl border border-border bg-popover p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-sm text-popover-foreground shadow-2xl sm:inset-x-auto sm:bottom-auto sm:w-72 sm:rounded-lg sm:p-4"
                style={isSheet ? undefined : { top, left }}
            >
                <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                        <p className="truncate text-base font-semibold">{booking.guestName}</p>
                        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded px-0.5" style={{ background: channel.bg }}>
                                <ChannelMark channel={channel} size={12} />
                            </span>
                            {channel.label} · {booking.status || 'Confirmed'}
                            {isPending(booking) && <span className="font-semibold text-amber-600"> (awaiting confirmation)</span>}
                        </p>
                    </div>
                    <button type="button" onClick={onClose} aria-label="Close" className="text-muted-foreground hover:text-foreground">
                        <X className="h-4 w-4" />
                    </button>
                </div>

                <dl className="mt-3 space-y-1.5 text-sm">
                    <div className="flex justify-between gap-3">
                        <dt className="text-muted-foreground">Check-in</dt>
                        <dd className="font-medium">{formatDay(booking.checkIn)}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                        <dt className="text-muted-foreground">Check-out</dt>
                        <dd className="font-medium">{formatDay(booking.checkOut)}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                        <dt className="text-muted-foreground">Room</dt>
                        <dd className="font-medium">{unitName ?? 'Not assigned'}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                        <dt className="text-muted-foreground">Nights</dt>
                        <dd className="font-medium">{nights}</dd>
                    </div>
                    {bookingTotal(booking) != null && (
                        <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">Total</dt>
                            <dd className="font-medium tabular-nums">
                                {booking.currency ?? ''} {bookingTotal(booking)!.toLocaleString()}
                            </dd>
                        </div>
                    )}
                </dl>

                {(booking.guests || booking.guestPhone) && (
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
                        {booking.guests ? (
                            <span className="inline-flex items-center gap-1">
                                <Users className="h-3.5 w-3.5" /> {booking.guests} guests
                            </span>
                        ) : null}
                        {booking.guestPhone && (
                            <a href={`tel:${booking.guestPhone}`} className="inline-flex items-center gap-1 hover:text-foreground">
                                <Phone className="h-3.5 w-3.5" /> {booking.guestPhone}
                            </a>
                        )}
                    </div>
                )}

                {onOpen && <button
                    type="button"
                    onClick={onOpen}
                    className="mt-4 inline-flex h-9 w-full items-center justify-center gap-2 rounded-md bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                >
                    Open booking <ExternalLink className="h-3.5 w-3.5" />
                </button>}
            </div>
        </>
    )
}

export default CalendarPage
