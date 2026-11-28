import { useEffect, useMemo, useState } from 'react'
import type { Unit } from '../services/unitService'
import BookingBar from './BookingBar'
import { addDays, dayIndex, startOfDay, type StayBooking } from './stayOverview'

/**
 * Full month calendar (7 columns x weeks) for properties with only a few
 * rooms, where the timeline is just a couple of thin rows. Each room keeps
 * the same lane in every week, so a room's bookings always line up on the
 * same horizontal track.
 */

type Props = {
    units: Unit[]
    bookings: StayBooking[]
    month: Date
    onBookingClick: (booking: StayBooking, rect: DOMRect) => void
    // Click (one night) or drag across days (several nights).
    onEmptyClick: (unitId: string | undefined, checkIn: Date, checkOut: Date) => void
    // Phone layout: fits the screen width instead of scrolling sideways.
    dense?: boolean
}

type Lane = { key: string; unitId?: string; label?: string; bookings: StayBooking[] }

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
// Normal / phone ("dense") sizes.
const SIZES = {
    normal: { dayHeader: 30, lane: 28, minWeek: 112 },
    dense: { dayHeader: 24, lane: 22, minWeek: 72 },
}

const naturalCompare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

function packLanes(bookings: StayBooking[]): StayBooking[][] {
    const sorted = [...bookings].sort((a, b) => new Date(a.checkIn).getTime() - new Date(b.checkIn).getTime())
    const lanes: { end: number; items: StayBooking[] }[] = []
    for (const b of sorted) {
        const start = startOfDay(new Date(b.checkIn)).getTime()
        const end = startOfDay(new Date(b.checkOut)).getTime()
        const lane = lanes.find((l) => l.end <= start)
        if (lane) {
            lane.items.push(b)
            lane.end = end
        } else lanes.push({ end, items: [b] })
    }
    return lanes.map((l) => l.items)
}

function MonthCalendarView({ units, bookings, month, onBookingClick, onEmptyClick, dense = false }: Props) {
    const { dayHeader: DAY_HEADER, lane: LANE_HEIGHT, minWeek: MIN_WEEK_HEIGHT } = dense ? SIZES.dense : SIZES.normal
    const year = month.getFullYear()
    const monthIdx = month.getMonth()
    const today = startOfDay(new Date()).getTime()

    const weeks = useMemo(() => {
        const first = new Date(year, monthIdx, 1)
        const last = new Date(year, monthIdx + 1, 0)
        const gridStart = addDays(first, -((first.getDay() + 6) % 7)) // back to Monday
        const result: Date[] = []
        for (let ws = gridStart; ws <= last; ws = addDays(ws, 7)) result.push(ws)
        return result
    }, [year, monthIdx])

    const lanes = useMemo<Lane[]>(() => {
        const unitIds = new Set(units.map((u) => u._id))
        const unitLanes: Lane[] = [...units]
            .sort((a, b) => naturalCompare(a.name, b.name))
            .map((u) => ({ key: u._id, unitId: u._id, label: u.name, bookings: bookings.filter((b) => b.unitId === u._id) }))
        const loose = bookings.filter((b) => !b.unitId || !unitIds.has(b.unitId))
        const looseLanes: Lane[] = packLanes(loose).map((items, i) => ({
            key: `loose:${i}`,
            label: units.length > 0 ? 'No room' : undefined,
            bookings: items,
        }))
        const all = [...unitLanes, ...looseLanes]
        return all.length ? all : [{ key: 'empty', bookings: [] }]
    }, [units, bookings])

    // Drag-to-select across day cells (can span weeks).
    const [drag, setDrag] = useState<{ anchor: number; current: number } | null>(null)
    const selMin = drag ? Math.min(drag.anchor, drag.current) : null
    const selMax = drag ? Math.max(drag.anchor, drag.current) : null

    const activeUnits = units.filter((u) => u.status === 'Active')
    const singleUnitId = activeUnits.length === 1 ? activeUnits[0]._id : undefined
    const showRoomPrefix = units.length > 1 && !dense
    const weekHeight = Math.max(MIN_WEEK_HEIGHT, DAY_HEADER + lanes.length * LANE_HEIGHT + 10)

    useEffect(() => {
        if (!drag) return
        const finish = () => {
            const a = new Date(Math.min(drag.anchor, drag.current))
            const z = new Date(Math.max(drag.anchor, drag.current))
            setDrag(null)
            document.body.style.userSelect = ''
            onEmptyClick(singleUnitId, a, addDays(z, 1))
        }
        window.addEventListener('mouseup', finish)
        return () => window.removeEventListener('mouseup', finish)
    }, [drag, onEmptyClick, singleUnitId])

    // Rooms still free each night (multi-room properties only).
    const freeOn = (day: Date) => {
        const t = day.getTime()
        const busy = new Set(
            bookings
                .filter((b) => b.unitId && startOfDay(new Date(b.checkIn)).getTime() <= t && startOfDay(new Date(b.checkOut)).getTime() > t)
                .map((b) => b.unitId)
        )
        return activeUnits.filter((u) => !busy.has(u._id)).length
    }

    return (
        <div className={`flex flex-col ${dense ? '' : 'min-w-[640px]'}`}>
            <div className="sticky top-0 z-20 grid grid-cols-7 border-b border-border bg-card">
                {WEEKDAYS.map((d, i) => (
                    <div
                        key={d}
                        className={`py-2 text-center text-xs font-semibold uppercase tracking-wide ${i >= 5 ? 'text-orange-600' : 'text-muted-foreground'}`}
                    >
                        {dense ? d.charAt(0) : d}
                    </div>
                ))}
            </div>

            {weeks.map((ws) => (
                <div key={ws.getTime()} className="relative border-b border-border" style={{ height: weekHeight }}>
                    {/* Day cells (click to add a booking) */}
                    <div className="absolute inset-0 grid grid-cols-7">
                        {Array.from({ length: 7 }, (_, i) => {
                            const day = addDays(ws, i)
                            const t = day.getTime()
                            const inMonth = day.getMonth() === monthIdx
                            const isToday = t === today
                            const past = t < today
                            const free = activeUnits.length > 1 ? freeOn(day) : null
                            return (
                                <button
                                    key={t}
                                    type="button"
                                    onMouseDown={(e) => {
                                        if (e.button !== 0) return
                                        e.preventDefault()
                                        document.body.style.userSelect = 'none'
                                        setDrag({ anchor: t, current: t })
                                    }}
                                    onMouseEnter={() => drag && drag.current !== t && setDrag({ ...drag, current: t })}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault()
                                            onEmptyClick(singleUnitId, day, addDays(day, 1))
                                        }
                                    }}
                                    aria-label={`Add booking on ${day.toDateString()}`}
                                    className={`group/cell flex flex-col items-stretch border-r border-border text-left last:border-r-0 ${
                                        selMin !== null && t >= selMin && t <= (selMax as number)
                                            ? 'bg-gold-soft ring-2 ring-inset ring-gold/60'
                                            : `hover:bg-accent/50 ${!inMonth ? 'bg-muted/60' : past ? 'bg-muted/25' : i >= 5 ? 'bg-orange-50/40 dark:bg-orange-500/5' : ''}`
                                    }`}
                                >
                                    <div className={`flex items-center justify-between ${dense ? 'px-0.5' : 'px-2'}`} style={{ height: DAY_HEADER }}>
                                        <span
                                            className={`flex items-center justify-center rounded-full font-semibold tabular-nums ${dense ? 'h-5 min-w-5 px-0.5 text-[11px]' : 'h-6 min-w-6 px-1 text-sm'} ${
                                                isToday ? 'bg-sky-600 text-white' : inMonth ? 'text-foreground' : 'text-muted-foreground/60'
                                            }`}
                                        >
                                            {day.getDate()}
                                        </span>
                                        {free !== null && inMonth && (
                                            <span
                                                className={`rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${
                                                    free === 0 ? 'bg-red-600 text-white' : 'text-muted-foreground'
                                                }`}
                                                title={`${free} of ${activeUnits.length} rooms free`}
                                            >
                                                {dense ? free : free === 0 ? 'Full' : `${free} free`}
                                            </span>
                                        )}
                                    </div>
                                    <span className={`mt-auto pb-1 text-center text-lg font-semibold text-gold ${drag ? "hidden" : "hidden group-hover/cell:block"}`}>+</span>
                                </button>
                            )
                        })}
                    </div>

                    {/* Booking lanes */}
                    {lanes.map((lane, laneIdx) => (
                        <div key={lane.key} className="pointer-events-none absolute inset-x-0" style={{ top: DAY_HEADER + laneIdx * LANE_HEIGHT, height: LANE_HEIGHT }}>
                            {lane.bookings.map((b) => {
                                // Nights only: [checkIn, checkOut) clipped to this week.
                                const from = dayIndex(ws, new Date(b.checkIn))
                                const to = dayIndex(ws, new Date(b.checkOut))
                                const a = Math.max(0, from)
                                const z = Math.min(7, to)
                                if (z <= a) return null
                                const continuesLeft = from < 0
                                const continuesRight = to > 7
                                return (
                                    <div key={b._id} className="pointer-events-auto">
                                        <BookingBar
                                            booking={b}
                                            compact
                                            dense={dense}
                                            continuesLeft={continuesLeft}
                                            continuesRight={continuesRight}
                                            prefix={showRoomPrefix ? lane.label : undefined}
                                            onClick={onBookingClick}
                                            style={{
                                                left: `calc(${(a / 7) * 100}% + ${continuesLeft ? 0 : 3}px)`,
                                                width: `calc(${((z - a) / 7) * 100}% - ${(continuesLeft ? 0 : 3) + (continuesRight ? 0 : 3)}px)`,
                                                top: 2,
                                                bottom: 2,
                                            }}
                                        />
                                    </div>
                                )
                            })}
                        </div>
                    ))}
                </div>
            ))}
        </div>
    )
}

export default MonthCalendarView
