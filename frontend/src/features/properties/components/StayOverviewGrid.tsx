import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Ban, ChevronDown, ChevronRight } from 'lucide-react'
import type { Unit } from '../services/unitService'
import { addDays, dayIndex, startOfDay, type StayBooking } from './stayOverview'
import BookingBar from './BookingBar'
import { roomTypeSlug } from './ratesListDays'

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
    // A drag that also runs down several rooms passes every free one of them
    // as unitIds (unitId is then the first), so they become one group booking.
    onEmptyClick: (unitId: string | undefined, checkIn: Date, checkOut: Date, unitIds?: string[]) => void
    /** Nights closed from Rates & availability, by the room type's slug. */
    closedByType?: Map<string, { from: Date; to: Date }[]>
}

// Natural sort so "Room 2" comes before "Room 10".
const naturalCompare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

type Row = { key: string; label: string; unitId?: string; inactive?: boolean; bookings: StayBooking[]; closed: { from: Date; to: Date }[] }
type Group = { key: string; label: string; rows: Row[]; capacity: number; occupiedPerDay: number[] }

// A drag in progress. Rows are counted in the order they are drawn (rows of
// collapsed groups are not drawn, so they are not counted and can't be picked).
type Drag = { anchorRow: number; currentRow: number; anchorDay: number; currentDay: number }
type SelectedRow = { index: number; row: Row; busy: boolean }

const nightsLabel = (n: number) => `${n} night${n === 1 ? '' : 's'}`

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

function StayOverviewGrid({ units, bookings, startDate, dayCount, dayWidth, roomColumnWidth, onBookingClick, onEmptyClick, closedByType }: Props) {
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
                const closed = closedByType?.get(roomTypeSlug(type)) ?? []
                const rows: Row[] = [...list]
                    .sort((a, b) => naturalCompare(a.name, b.name))
                    .map((u) => ({
                        key: u._id,
                        label: u.name,
                        unitId: u._id,
                        inactive: u.status !== 'Active',
                        bookings: byUnit.get(u._id) ?? [],
                        // Closing is set per room type, on every date it covers,
                        // so every unit of that type carries the same bands.
                        closed,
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
            // No units to key a room type by (a single villa/bungalow). With
            // exactly one room type on the property, its closed nights are
            // unambiguous; with several there is no way to tell from here
            // which one a property-level booking belongs to, so none are shown
            // rather than guessing.
            const onlyClosed = units.length === 0 && closedByType?.size === 1
                ? [...closedByType.values()][0]! : []
            const lanes = packLanes(unassigned)
            const rows: Row[] = (lanes.length ? lanes : [[]]).map((items, i) => ({
                key: `lane:${i}`,
                label: units.length === 0 ? (i === 0 ? 'Whole property' : '') : i === 0 ? 'Not assigned' : '',
                bookings: items,
                closed: i === 0 ? onlyClosed : [],
            }))
            result.push({
                key: 'unassigned',
                label: units.length === 0 ? 'Property' : 'Room not assigned',
                rows,
                capacity: units.length === 0 ? 1 : 0,
                occupiedPerDay: units.length === 0 ? occupancy([{ key: 'all', label: '', bookings: unassigned, closed: [] }], start, dayCount).map((n) => Math.min(1, n)) : occupancy(rows, start, dayCount),
            })
        }
        return result
    }, [units, bookings, start, dayCount, closedByType])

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

    // ---- drag-to-select, across days and down rooms -----------------------
    //
    // Held by the grid rather than each row so one drag can span rows. Painted
    // straight onto each row's marker element so dragging doesn't re-render
    // the grid.
    const containerRef = useRef<HTMLDivElement>(null)
    const dragRef = useRef<Drag | null>(null)
    const markersRef = useRef(new Map<number, HTMLDivElement>())
    // The rows as drawn this render, indexed the same way as data-row-index.
    const drawnRows: Row[] = []
    groups.forEach((g) => { if (!collapsed.has(g.key)) drawnRows.push(...g.rows) })
    const drawnRowsRef = useRef(drawnRows)
    const latest = useRef({ start, dayCount, dayWidth, onEmptyClick })
    // Kept current for the window listeners below, which are set up once.
    useLayoutEffect(() => {
        drawnRowsRef.current = drawnRows
        latest.current = { start, dayCount, dayWidth, onEmptyClick }
    })

    const registerMarker = (index: number, el: HTMLDivElement | null) => {
        if (el) markersRef.current.set(index, el)
        else markersRef.current.delete(index)
    }

    // Only real, active rooms can join a drag that runs down rows. A
    // "not assigned" lane or the whole-property row stays a one-row drag.
    const selectionOf = (drag: Drag) => {
        const { start: s } = latest.current
        const rows = drawnRowsRef.current
        const a = Math.min(drag.anchorDay, drag.currentDay)
        const z = Math.max(drag.anchorDay, drag.currentDay)
        const anchor = rows[drag.anchorRow]
        const spans = Boolean(anchor?.unitId)
        const r0 = spans ? Math.min(drag.anchorRow, drag.currentRow) : drag.anchorRow
        const r1 = spans ? Math.max(drag.anchorRow, drag.currentRow) : drag.anchorRow
        const selected: SelectedRow[] = []
        for (let i = r0; i <= r1; i++) {
            const row = rows[i]
            if (!row || row.inactive || (i !== drag.anchorRow && !row.unitId)) continue
            const busy = row.bookings.some(
                (b) => dayIndex(s, new Date(b.checkIn)) < z + 1 && dayIndex(s, new Date(b.checkOut)) > a
            )
            selected.push({ index: i, row, busy })
        }
        return { a, z, selected }
    }

    const hideMarkers = () => markersRef.current.forEach((el) => { el.style.opacity = '0'; el.dataset.busy = 'false' })

    const paintSelection = (drag: Drag) => {
        const { dayWidth: w } = latest.current
        const { a, z, selected } = selectionOf(drag)
        const multi = selected.length > 1
        const free = selected.filter((s) => !s.busy)
        const nights = z - a + 1
        const chosen = new Set(selected.map((s) => s.index))
        markersRef.current.forEach((el, index) => {
            if (!chosen.has(index)) { el.style.opacity = '0'; el.dataset.busy = 'false' }
        })
        selected.forEach((s) => {
            const el = markersRef.current.get(s.index)
            if (!el) return
            // A booked room is only flagged (and left out) in a multi-room
            // drag; a one-room drag behaves exactly as it always has.
            const busy = multi && s.busy
            el.dataset.busy = String(busy)
            el.style.opacity = '1'
            el.style.transform = `translateX(${a * w}px)`
            el.style.width = `${nights * w}px`
            el.textContent = busy
                ? 'Booked'
                : multi && s === free[0]
                  ? `${free.length} room${free.length === 1 ? '' : 's'} · ${nightsLabel(nights)}`
                  : nights > 1 ? nightsLabel(nights) : '+'
        })
    }

    const startDrag = (rowIndex: number, day: number) => {
        dragRef.current = { anchorRow: rowIndex, currentRow: rowIndex, anchorDay: day, currentDay: day }
        document.body.style.userSelect = 'none'
        paintSelection(dragRef.current)
    }

    useEffect(() => {
        const dayAt = (clientX: number, drag: Drag) => {
            const { dayCount: n, dayWidth: w } = latest.current
            const track = markersRef.current.get(drag.anchorRow)?.parentElement
            if (!track) return drag.currentDay
            const left = track.getBoundingClientRect().left
            return Math.min(n - 1, Math.max(0, Math.floor((clientX - left) / w)))
        }
        // The row under the pointer. Over a room-type header (or anywhere
        // else) the drag simply keeps the row it was on.
        const rowAt = (clientX: number, clientY: number, drag: Drag) => {
            const el = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('[data-row-index]')
            if (!el || !containerRef.current?.contains(el)) return drag.currentRow
            return Number(el.dataset.rowIndex)
        }
        const end = () => {
            dragRef.current = null
            document.body.style.userSelect = ''
            hideMarkers()
        }
        const finish = () => {
            const drag = dragRef.current
            if (!drag) return
            const { a, z, selected } = selectionOf(drag)
            end()
            const { start: s, onEmptyClick: open } = latest.current
            const checkIn = addDays(s, a)
            const checkOut = addDays(s, z + 1)
            if (selected.length === 1) {
                open(selected[0]!.row.unitId, checkIn, checkOut)
                return
            }
            const free = selected.filter((x) => !x.busy).map((x) => x.row.unitId!)
            if (free.length === 0) return
            open(free[0], checkIn, checkOut, free.length > 1 ? free : undefined)
        }
        const move = (e: MouseEvent) => {
            const drag = dragRef.current
            if (!drag) return
            drag.currentDay = dayAt(e.clientX, drag)
            drag.currentRow = rowAt(e.clientX, e.clientY, drag)
            paintSelection(drag)
        }
        const key = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && dragRef.current) end()
        }
        window.addEventListener('mouseup', finish)
        window.addEventListener('mousemove', move)
        window.addEventListener('keydown', key)
        return () => {
            window.removeEventListener('mouseup', finish)
            window.removeEventListener('mousemove', move)
            window.removeEventListener('keydown', key)
        }
        // Everything it reads is kept current in refs.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const totalWidth = roomColumnWidth + dayCount * dayWidth
    let drawnIndex = 0
    const rangeLabel = `${days[0].toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – ${days[days.length - 1].toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`

    return (
        <div ref={containerRef} className="relative" style={{ width: totalWidth }}>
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
                                group.rows.map((row) => {
                                    const rowIndex = drawnIndex++
                                    return (
                                        <UnitRow
                                            key={row.key}
                                            row={row}
                                            rowIndex={rowIndex}
                                            start={start}
                                            dayCount={dayCount}
                                            dayWidth={dayWidth}
                                            roomColumnWidth={roomColumnWidth}
                                            onBookingClick={onBookingClick}
                                            onDragStart={startDrag}
                                            isDragging={() => dragRef.current !== null}
                                            markerRef={(el) => registerMarker(rowIndex, el)}
                                        />
                                    )
                                })}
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
    rowIndex: number
    start: Date
    dayCount: number
    dayWidth: number
    roomColumnWidth: number
    onBookingClick: Props['onBookingClick']
    onDragStart: (rowIndex: number, day: number) => void
    isDragging: () => boolean
    markerRef: (el: HTMLDivElement | null) => void
}

function UnitRow({ row, rowIndex, start, dayCount, dayWidth, roomColumnWidth, onBookingClick, onDragStart, isDragging, markerRef }: UnitRowProps) {
    // One marker per row, moved directly via the DOM so hovering doesn't
    // re-render the whole grid. It shows the hovered day here; while a drag
    // is on, the grid paints it instead (see paintSelection).
    const hoverRef = useRef<HTMLDivElement | null>(null)
    const trackRef = useRef<HTMLDivElement>(null)
    const canCreate = !row.inactive

    const dayAt = (clientX: number) => {
        const rect = trackRef.current!.getBoundingClientRect()
        return Math.min(dayCount - 1, Math.max(0, Math.floor((clientX - rect.left) / dayWidth)))
    }

    const paintHover = (day: number) => {
        const el = hoverRef.current
        if (!el) return
        el.dataset.busy = 'false'
        el.style.opacity = '1'
        el.style.transform = `translateX(${day * dayWidth}px)`
        el.style.width = `${dayWidth}px`
        el.textContent = '+'
    }

    return (
        <div className="group/row flex border-b border-border/70" style={{ height: ROW_HEIGHT }} data-row-index={rowIndex}>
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
                    onDragStart(rowIndex, dayAt(e.clientX))
                }}
                onMouseMove={(e) => {
                    if (!canCreate || !hoverRef.current || isDragging()) return
                    if ((e.target as HTMLElement).closest('[data-booking]')) {
                        hoverRef.current.style.opacity = '0'
                        return
                    }
                    paintHover(dayAt(e.clientX))
                }}
                onMouseLeave={() => {
                    if (hoverRef.current && !isDragging()) hoverRef.current.style.opacity = '0'
                }}
            >
                {canCreate && (
                    <div
                        ref={(el) => { hoverRef.current = el; markerRef(el) }}
                        data-busy="false"
                        className="pointer-events-none absolute inset-y-2 left-0 z-[5] flex items-center justify-center overflow-hidden whitespace-nowrap rounded-md border-2 border-dashed border-gold bg-gold-soft text-xs font-semibold text-gold opacity-0 transition-opacity data-[busy=true]:border-red-400 data-[busy=true]:bg-red-50 data-[busy=true]:text-red-600 dark:data-[busy=true]:bg-red-500/15 dark:data-[busy=true]:text-red-300"
                        style={{ width: dayWidth }}
                        aria-hidden
                    >
                        +
                    </div>
                )}
                {/* Closed from Rates & availability. Shown, not yet blocked from
                    here - a booking can still be dragged onto it from this
                    screen, same as before this band existed. */}
                {row.closed.map((range, i) => {
                    const from = dayIndex(start, range.from)
                    const to = dayIndex(start, range.to) + 1
                    const left = Math.max(0, from) * dayWidth
                    const right = Math.min(dayCount, to) * dayWidth
                    if (right <= left) return null
                    return (
                        <div
                            key={i}
                            className="pointer-events-none absolute inset-y-0 z-[1] flex items-center justify-center overflow-hidden bg-[repeating-linear-gradient(135deg,transparent_0_6px,var(--color-border)_6px_7px)] text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
                            style={{ left, width: right - left }}
                            title="Closed"
                            aria-label="Closed"
                        >
                            {right - left > 50 && 'Closed'}
                        </div>
                    )
                })}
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
