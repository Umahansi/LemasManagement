import { useEffect, useMemo, useRef, useState } from 'react'
import { Ban, ChevronDown, ChevronRight } from 'lucide-react'
import type { Unit } from '../services/unitService'
import { addDays, dayIndex, startOfDay, type StayBooking } from './stayOverview'
import BookingBar from './BookingBar'

const ROW_HEIGHT = 44
const GROUP_ROW_HEIGHT = 34
const HEADER_HEIGHT = 50
const FOOTER_ROW_HEIGHT = 28

/**
 * Room-availability timeline ("stay overview"): one row per unit, grouped by
 * room type, one column per day. Built to stay fast for 30+ room properties:
 * day stripes (weekends / today) are drawn once as a single background layer
 * for the whole body instead of one element per cell, and each row only
 * renders its own booking bars plus one hover marker.
 */

type Props = {
    units: Unit[]
    bookings: StayBooking[]
    startDate: Date
    dayCount: number
    dayWidth: number
    roomColumnWidth: number
    onBookingClick: (booking: StayBooking, rect: DOMRect) => void
    // Click (one night) or drag across days (several nights) on empty cells.
    onEmptyClick: (unitId: string | undefined, checkIn: Date, checkOut: Date) => void
}

// Natural sort so "Room 2" comes before "Room 10".
const naturalCompare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

type Row = { key: string; label: string; unitId?: string; inactive?: boolean; bookings: StayBooking[] }
type Group = { key: string; label: string; rows: Row[]; capacity: number; occupiedPerDay: number[] }

// Greedy lane packing for bookings with no unit: each lane holds bookings
// that don't overlap, so nothing is drawn on top of anything else.
function packLanes(bookings: StayBooking[]): StayBooking[][] {
    const sorted = [...bookings].sort((a, b) => new Date(a.checkIn).getTime() - new Date(b.checkIn).getTime())
    const lanes: { end: number; items: StayBooking[] }[] = []
    for (const b of sorted) {
        const start = startOfDay(new Date(b.checkIn)).getTime()
        const lane = lanes.find((l) => l.end <= start)
        const end = startOfDay(new Date(b.checkOut)).getTime()
        if (lane) {
            lane.items.push(b)
            lane.end = end
        } else {
            lanes.push({ end, items: [b] })
        }
    }
    return lanes.map((l) => l.items)
}

// How many of the rows are occupied on each day of the range.
function occupancy(rows: Row[], start: Date, dayCount: number): number[] {
    const counts: number[] = new Array(dayCount).fill(0)
    rows.forEach((row) => {
        const occupied = new Array(dayCount).fill(false)
        row.bookings.forEach((b) => {
            const from = Math.max(0, dayIndex(start, new Date(b.checkIn)))
            const to = Math.min(dayCount, dayIndex(start, new Date(b.checkOut)))
            for (let i = from; i < to; i++) occupied[i] = true
        })
        occupied.forEach((o, i) => { if (o) counts[i]++ })
    })
    return counts
}

const occupancyColor = (pct: number) => {
    if (pct === 0) return 'text-muted-foreground'
    if (pct < 25) return 'bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-300'
    if (pct < 50) return 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300'
    if (pct < 75) return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-500/20 dark:text-yellow-300'
    return 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-300'
}

function StayOverviewGrid({ units, bookings, startDate, dayCount, dayWidth, roomColumnWidth, onBookingClick, onEmptyClick }: Props) {
    const startMs = startOfDay(startDate).getTime()
    const start = useMemo(() => new Date(startMs), [startMs])
    const today = startOfDay(new Date())
    const days = Array.from({ length: dayCount }, (_, i) => addDays(start, i))
    const todayIdx = dayIndex(start, today)
    const [collapsed, setCollapsed] = useState<Set<string>>(new Set())

    const groups = useMemo<Group[]>(() => {
        const rangeEnd = addDays(start, dayCount).getTime()
        const visible = bookings.filter(
            (b) => new Date(b.checkIn).getTime() < rangeEnd && startOfDay(new Date(b.checkOut)).getTime() > start.getTime()
        )
        const unitIds = new Set(units.map((u) => u._id))
        const byUnit = new Map<string, StayBooking[]>()
        const unassigned: StayBooking[] = []
        visible.forEach((b) => {
            if (b.unitId && unitIds.has(b.unitId)) {
                const list = byUnit.get(b.unitId) ?? []
                list.push(b)
                byUnit.set(b.unitId, list)
            } else {
                unassigned.push(b)
            }
        })

        const typeMap = new Map<string, Unit[]>()
        units.forEach((u) => {
            const type = u.type?.trim() || 'Rooms'
            typeMap.set(type, [...(typeMap.get(type) ?? []), u])
        })

        const result: Group[] = [...typeMap.entries()]
            .sort(([a], [b]) => naturalCompare(a, b))
            .map(([type, list]) => {
                const rows: Row[] = [...list]
                    .sort((a, b) => naturalCompare(a.name, b.name))
                    .map((u) => ({
                        key: u._id,
                        label: u.name,
                        unitId: u._id,
                        inactive: u.status !== 'Active',
                        bookings: byUnit.get(u._id) ?? [],
                    }))
                return {
                    key: `type:${type}`,
                    label: type,
                    rows,
                    capacity: rows.filter((r) => !r.inactive).length,
                    occupiedPerDay: occupancy(rows, start, dayCount),
                }
            })

        // Properties without units (a single villa/bungalow) treat the whole
        // property as one bookable item; with units, these are bookings that
        // still need a room assigned.
        if (unassigned.length > 0 || units.length === 0) {
            const lanes = packLanes(unassigned)
            const rows: Row[] = (lanes.length ? lanes : [[]]).map((items, i) => ({
                key: `lane:${i}`,
                label: units.length === 0 ? (i === 0 ? 'Whole property' : '') : i === 0 ? 'Not assigned' : '',
                bookings: items,
            }))
            result.push({
                key: 'unassigned',
                label: units.length === 0 ? 'Property' : 'Room not assigned',
                rows,
                capacity: units.length === 0 ? 1 : 0,
                occupiedPerDay: units.length === 0 ? occupancy([{ key: 'all', label: '', bookings: unassigned }], start, dayCount).map((n) => Math.min(1, n)) : occupancy(rows, start, dayCount),
            })
        }
        return result
    }, [units, bookings, start, dayCount])

    // Whole-property totals per day. Same rules as the monthly figure in the
    // toolbar: inactive rooms don't count, bookings still without a room do,
    // and a day never goes above 100%.
    const totalRooms = Math.max(1, groups.reduce((sum, g) => sum + g.capacity, 0))
    const occupiedPerDay = useMemo(
        () =>
            occupancy(groups.flatMap((g) => g.rows).filter((r) => !r.inactive), start, dayCount).map((n) =>
                Math.min(totalRooms, n)
            ),
        [groups, start, dayCount, totalRooms]
    )

    const toggleGroup = (key: string) =>
        setCollapsed((prev) => {
            const next = new Set(prev)
            if (next.has(key)) next.delete(key)
            else next.add(key)
            return next
        })

    const totalWidth = roomColumnWidth + dayCount * dayWidth
    const rangeLabel = `${days[0].toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – ${days[days.length - 1].toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`

    return (
        <div className="relative" style={{ width: totalWidth }}>
            {/* Date header */}
            <div className="sticky top-0 z-30 flex border-b border-border bg-card" style={{ height: HEADER_HEIGHT }}>
                <div
                    className="sticky left-0 z-40 flex items-center border-r border-border bg-foreground px-3 text-xs font-semibold uppercase tracking-wide text-background"
                    style={{ width: roomColumnWidth, minWidth: roomColumnWidth }}
                >
                    {rangeLabel}
                </div>
                {days.map((d, i) => {
                    const isToday = i === todayIdx
                    const weekend = d.getDay() === 0 || d.getDay() === 6
                    return (
                        <div
                            key={d.getTime()}
                            className={`flex flex-col items-center justify-center border-r border-border leading-tight ${isToday ? 'bg-sky-50 dark:bg-sky-500/10' : weekend ? 'bg-muted/60' : ''}`}
                            style={{ width: dayWidth, minWidth: dayWidth }}
                        >
                            <span
                                className={`flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold tabular-nums ${
                                    isToday ? 'bg-sky-600 text-white' : 'text-foreground'
                                }`}
                            >
                                {String(d.getDate()).padStart(2, '0')}
                            </span>
                            {dayWidth >= 36 && (
                                <span className={`text-[10px] font-semibold uppercase ${weekend ? 'text-orange-600 dark:text-orange-400' : 'text-muted-foreground'}`}>
                                    {d.toLocaleDateString(undefined, { weekday: 'short' })}
                                </span>
                            )}
                        </div>
                    )
                })}
            </div>

            <div className="relative">
                {/* Day stripes - drawn once for the whole body */}
                <div className="pointer-events-none absolute inset-y-0 flex" style={{ left: roomColumnWidth }} aria-hidden>
                    {days.map((d, i) => {
                        const weekend = d.getDay() === 0 || d.getDay() === 6
                        return (
                            <div
                                key={d.getTime()}
                                className={`h-full border-r border-border/70 ${
                                    i === todayIdx ? 'bg-sky-50/80 dark:bg-sky-500/10' : i < todayIdx ? 'bg-muted/40' : weekend ? 'bg-muted/50' : ''
                                }`}
                                style={{ width: dayWidth }}
                            />
                        )
                    })}
                </div>

                {groups.map((group) => {
                    const isCollapsed = collapsed.has(group.key)
                    return (
                        <div key={group.key}>
                            <div className="relative flex border-b border-border bg-muted" style={{ height: GROUP_ROW_HEIGHT }}>
                                <button
                                    type="button"
                                    onClick={() => toggleGroup(group.key)}
                                    aria-expanded={!isCollapsed}
                                    className="sticky left-0 z-20 flex items-center gap-1.5 border-r border-border bg-muted px-2 text-left text-xs font-bold uppercase tracking-wide text-foreground hover:bg-accent"
                                    style={{ width: roomColumnWidth, minWidth: roomColumnWidth }}
                                >
                                    {isCollapsed ? <ChevronRight className="h-3.5 w-3.5 shrink-0" /> : <ChevronDown className="h-3.5 w-3.5 shrink-0" />}
                                    <span className="truncate" title={group.label}>{group.label}</span>
                                    {group.capacity > 0 && <span className="ml-auto font-medium text-muted-foreground">{group.capacity}</span>}
                                </button>
                                {days.map((d, i) => {
                                    // Rooms-type groups show rooms still free that night;
                                    // the unassigned group shows how many need a room.
                                    const value = group.capacity > 0 ? group.capacity - group.occupiedPerDay[i] : group.occupiedPerDay[i]
                                    const soldOut = group.capacity > 0 && value <= 0
                                    return (
                                        <div key={d.getTime()} className="flex items-center justify-center border-r border-border/70" style={{ width: dayWidth, minWidth: dayWidth }}>
                                            {dayWidth >= 30 && (
                                                <span
                                                    className={`min-w-6 rounded-full px-1.5 text-center text-xs font-semibold tabular-nums ${
                                                        group.capacity === 0
                                                            ? value > 0 ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300' : 'text-muted-foreground/50'
                                                            : soldOut
                                                              ? 'bg-red-600 text-white'
                                                              : 'bg-card text-foreground ring-1 ring-border'
                                                    }`}
                                                    title={group.capacity > 0 ? `${value} of ${group.capacity} free` : `${value} without a room`}
                                                >
                                                    {group.capacity === 0 && value === 0 ? '·' : value}
                                                </span>
                                            )}
                                        </div>
                                    )
                                })}
                            </div>

                            {!isCollapsed &&
                                group.rows.map((row) => (
                                    <UnitRow
                                        key={row.key}
                                        row={row}
                                        start={start}
                                        dayCount={dayCount}
                                        dayWidth={dayWidth}
                                        roomColumnWidth={roomColumnWidth}
                                        onBookingClick={onBookingClick}
                                        onEmptyClick={onEmptyClick}
                                    />
                                ))}
                        </div>
                    )
                })}
            </div>

            {/* Daily totals - stay in view at the bottom while the rooms scroll */}
            <div className="sticky bottom-0 z-30 border-t-2 border-indigo-200 bg-indigo-50 dark:border-indigo-800 dark:bg-indigo-950">
                {(['occupied', 'percent'] as const).map((kind) => (
                    <div key={kind} className="flex border-b border-border last:border-b-0" style={{ height: FOOTER_ROW_HEIGHT }}>
                        <div
                            className="sticky left-0 z-10 flex items-center border-r border-border bg-indigo-100 px-2 text-[10px] dark:bg-indigo-900 font-bold uppercase tracking-wide text-foreground sm:px-3 sm:text-xs"
                            style={{ width: roomColumnWidth, minWidth: roomColumnWidth }}
                        >
                            {kind === 'occupied' ? 'Total occupied' : 'Occupancy %'}
                        </div>
                        {days.map((d, i) => {
                            const pct = (occupiedPerDay[i] / totalRooms) * 100
                            return (
                                <div
                                    key={d.getTime()}
                                    className={`flex items-center justify-center border-r border-border/70 text-xs font-bold tabular-nums ${i === todayIdx ? 'bg-indigo-100 dark:bg-indigo-900' : ''}`}
                                    style={{ width: dayWidth, minWidth: dayWidth }}
                                    title={`${occupiedPerDay[i]} of ${totalRooms} occupied (${pct.toFixed(2)}%)`}
                                >
                                    {kind === 'occupied' ? (
                                        occupiedPerDay[i]
                                    ) : (
                                        <span className={`rounded px-0.5 text-[11px] ${occupancyColor(pct)}`}>
                                            {/* Two decimals only where the column is wide enough */}
                                            {dayWidth >= 56 ? pct.toFixed(2) : Math.round(pct)}%
                                        </span>
                                    )}
                                </div>
                            )
                        })}
                    </div>
                ))}
            </div>
        </div>
    )
}

type UnitRowProps = {
    row: Row
    start: Date
    dayCount: number
    dayWidth: number
    roomColumnWidth: number
    onBookingClick: Props['onBookingClick']
    onEmptyClick: Props['onEmptyClick']
}

function UnitRow({ row, start, dayCount, dayWidth, roomColumnWidth, onBookingClick, onEmptyClick }: UnitRowProps) {
    // One hover marker per row, moved directly via the DOM so hovering
    // doesn't re-render the whole grid.
    const hoverRef = useRef<HTMLDivElement>(null)
    const trackRef = useRef<HTMLDivElement>(null)
    // Drag-to-select: the day the mouse went down on and the day it's over now.
    const dragRef = useRef<{ anchor: number; current: number } | null>(null)
    const canCreate = !row.inactive

    const dayAt = (clientX: number) => {
        const rect = trackRef.current!.getBoundingClientRect()
        return Math.min(dayCount - 1, Math.max(0, Math.floor((clientX - rect.left) / dayWidth)))
    }

    // The same marker shows the hovered day, or the selected range while dragging.
    const paintMarker = (from: number, to: number) => {
        const el = hoverRef.current
        if (!el) return
        const a = Math.min(from, to)
        const z = Math.max(from, to)
        el.style.opacity = '1'
        el.style.transform = `translateX(${a * dayWidth}px)`
        el.style.width = `${(z - a + 1) * dayWidth}px`
        el.textContent = z > a ? `${z - a + 1} nights` : '+'
    }

    useEffect(() => {
        const finish = () => {
            const drag = dragRef.current
            if (!drag) return
            dragRef.current = null
            document.body.style.userSelect = ''
            const a = Math.min(drag.anchor, drag.current)
            const z = Math.max(drag.anchor, drag.current)
            if (hoverRef.current) hoverRef.current.style.opacity = '0'
            onEmptyClick(row.unitId, addDays(start, a), addDays(start, z + 1))
        }
        const move = (e: MouseEvent) => {
            if (!dragRef.current || !trackRef.current) return
            dragRef.current.current = dayAt(e.clientX)
            paintMarker(dragRef.current.anchor, dragRef.current.current)
        }
        window.addEventListener('mouseup', finish)
        window.addEventListener('mousemove', move)
        return () => {
            window.removeEventListener('mouseup', finish)
            window.removeEventListener('mousemove', move)
        }
    })

    return (
        <div className="group/row flex border-b border-border/70" style={{ height: ROW_HEIGHT }}>
            <div
                className="sticky left-0 z-20 flex items-center gap-2 border-r border-border bg-card px-2 text-sm font-semibold text-foreground group-hover/row:bg-muted sm:px-3"
                style={{ width: roomColumnWidth, minWidth: roomColumnWidth }}
            >
                <span className="line-clamp-2 break-words text-xs leading-tight sm:text-sm">{row.label}</span>
                {row.inactive && <Ban className="ml-auto h-3.5 w-3.5 shrink-0 text-red-500" aria-label="Inactive" />}
            </div>
            <div
                className={`relative ${row.inactive ? 'bg-[repeating-linear-gradient(135deg,transparent_0_6px,var(--color-border)_6px_7px)]' : ''} ${canCreate ? 'cursor-pointer' : ''}`}
                ref={trackRef}
                style={{ width: dayCount * dayWidth }}
                onMouseDown={(e) => {
                    if (e.button !== 0 || !canCreate || (e.target as HTMLElement).closest('[data-booking]')) return
                    e.preventDefault()
                    const day = dayAt(e.clientX)
                    dragRef.current = { anchor: day, current: day }
                    document.body.style.userSelect = 'none'
                    paintMarker(day, day)
                }}
                onMouseMove={(e) => {
                    if (!canCreate || !hoverRef.current || dragRef.current) return
                    if ((e.target as HTMLElement).closest('[data-booking]')) {
                        hoverRef.current.style.opacity = '0'
                        return
                    }
                    const day = dayAt(e.clientX)
                    paintMarker(day, day)
                }}
                onMouseLeave={() => {
                    if (hoverRef.current && !dragRef.current) hoverRef.current.style.opacity = '0'
                }}
            >
                {canCreate && (
                    <div
                        ref={hoverRef}
                        className="pointer-events-none absolute inset-y-2 left-0 z-[5] flex items-center justify-center rounded-md border-2 border-dashed border-gold bg-gold-soft text-xs font-semibold text-gold opacity-0 transition-opacity"
                        style={{ width: dayWidth }}
                        aria-hidden
                    >
                        +
                    </div>
                )}
                {row.bookings.map((b) => {
                    // A bar covers only the nights stayed: check-in 23, check-out 25
                    // colours the 23rd and 24th. The small gap at each end keeps
                    // back-to-back stays visibly separate.
                    const from = dayIndex(start, new Date(b.checkIn))
                    const to = dayIndex(start, new Date(b.checkOut))
                    const continuesLeft = from < 0
                    const continuesRight = to > dayCount
                    const left = continuesLeft ? 0 : from * dayWidth + 2
                    const right = continuesRight ? dayCount * dayWidth : to * dayWidth - 2
                    if (right - left < 4) return null
                    return (
                        <BookingBar
                            key={b._id}
                            booking={b}
                            dense={dayWidth < 48}
                            continuesLeft={continuesLeft}
                            continuesRight={continuesRight}
                            onClick={onBookingClick}
                            style={{ left, width: right - left, top: 6, bottom: 6 }}
                        />
                    )
                })}
            </div>
        </div>
    )
}

export default StayOverviewGrid
