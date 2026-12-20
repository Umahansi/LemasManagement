import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Loader2, Users } from 'lucide-react'
import type { NestizRoomTypeStatus, RoomTypeRates } from '../services/nestizService'
import type { Unit } from '../services/unitService'
import {
    bookedPerNight, daysBetweenIso, iso, monthSpans, roomTypeSlug,
    statusRuns, WEEKDAYS_SHORT, type DayStatus, type StayLike,
} from './ratesListDays'
import type { Night } from './nestizRateDays'
import RatesEditPopover, { POPOVER_WIDTH } from './RatesEditPopover'

// Rates and availability as the extranets lay it out: dates across the top,
// one row per thing you can change, the whole lot scrolling sideways under a
// pinned column of labels.
//
// The grid is one CSS grid per row rather than a <table>, because the left
// column has to stay put while the dates scroll and a sticky table cell does
// not hold its background in every browser.

const COL = 68          // px per day column
const LABELS = 260      // px for the pinned label column

export type Selection = { roomTypeId: string; anchor: string; current: string }

/** The listing-level figures editable from the room heading. */
export type RoomTypeMeta = { otaRateUSD?: number | null; maxGuestsOverride?: number | null }

type Props = {
    roomTypes: NestizRoomTypeStatus[]
    units: Unit[]
    bookings: StayLike[]
    days: Date[]
    onShift: (by: number) => void
    perGuest: boolean
    restrictions: boolean
    rates: Record<string, RoomTypeRates>
    /** The edited night map per room type, dated prices included. */
    nightsOf: (roomTypeId: string) => Map<string, Night>
    selection: Selection | null
    onSelect: (s: Selection | null) => void
    onEditLadder: (roomTypeId: string) => void
    /** Figures that belong to the listing, saved one at a time as they are committed. */
    onMeta: (roomTypeId: string, patch: RoomTypeMeta) => void
    /** The room type currently being saved, so its fields hold still. */
    metaBusy: string | null
    /** Everything the popover over the picked nights needs. */
    edit: {
        current: number | null
        currentClosed: boolean | null
        busy: boolean
        dirty: boolean
        onApply: (rate: number, nights: string[]) => void
        onAvailability: (closed: boolean, nights: string[]) => void
        onReset: (nights: string[]) => void
        onSave: () => void
    }
}

/**
 * A small number that belongs to the room type rather than to a date.
 *
 * Committed on blur or Enter rather than on every keystroke: each commit is a
 * round trip that re-sends the calendar, and one per character would be both
 * slow and a lot of pushes nobody asked for.
 *
 * Keyed by its saved value at the call site, so a value changed by the server
 * replaces the field instead of being fought over by an effect.
 */
function MetaField({ label, prefix, value, placeholder, busy, onCommit }: {
    label: string
    prefix?: string
    value: number | null
    placeholder: string
    busy: boolean
    onCommit: (next: number | null) => void
}) {
    const [draft, setDraft] = useState(value == null ? '' : String(value))

    const commit = () => {
        const trimmed = draft.trim()
        if (trimmed === '') {
            if (value != null) onCommit(null)
            return
        }
        const n = Number(trimmed)
        if (!Number.isFinite(n) || n === value) return
        onCommit(n)
    }

    return (
        <label className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
            <span className="w-[66px] shrink-0">{label}</span>
            {prefix && <span className="shrink-0">{prefix}</span>}
            <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() }
                    if (e.key === 'Escape') { setDraft(value == null ? '' : String(value)) }
                }}
                disabled={busy}
                inputMode="decimal"
                placeholder={placeholder}
                aria-label={label}
                className="h-6 w-16 rounded border border-input bg-card px-1 text-[11px] text-foreground disabled:opacity-50"
            />
        </label>
    )
}

/** One labelled row: pinned label on the left, day columns on the right. */
function Row({ label, sub, width, children }: {
    label: React.ReactNode
    sub?: React.ReactNode
    width: number
    children: React.ReactNode
}) {
    return (
        <div className="flex border-b border-border">
            <div
                className="sticky left-0 z-10 shrink-0 border-r border-border bg-card px-3 py-2"
                style={{ width: LABELS }}
            >
                <div className="truncate text-xs font-medium text-foreground">{label}</div>
                {sub && <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{sub}</div>}
            </div>
            <div className="relative" style={{ width }}>{children}</div>
        </div>
    )
}

/** A value per day, on the same column grid as the header. */
function Cells({ days, soldOut, render }: {
    days: Date[]
    soldOut: boolean[]
    render: (i: number) => React.ReactNode
}) {
    return (
        <div className="grid h-full" style={{ gridTemplateColumns: `repeat(${days.length}, ${COL}px)` }}>
            {days.map((d, i) => (
                <div
                    key={iso(d)}
                    className={`flex items-center justify-center border-r border-border px-1 py-2 text-center text-xs tabular-nums ${
                        soldOut[i] ? 'bg-red-50 dark:bg-red-500/10' : ''
                    }`}
                >
                    {render(i)}
                </div>
            ))}
        </div>
    )
}

/** One room type's block of rows. */
function RoomTypeRows({
    roomType, units, bookings, days, perGuest, restrictions,
    rates, nights, selection, onSelect, onEditLadder, onMeta, metaBusy, edit,
}: {
    roomType: NestizRoomTypeStatus
    units: Unit[]
    bookings: StayLike[]
    days: Date[]
    perGuest: boolean
    restrictions: boolean
    rates: RoomTypeRates | undefined
    nights: Map<string, Night>
    selection: Selection | null
    onSelect: (s: Selection | null) => void
    onEditLadder: () => void
    onMeta: (patch: RoomTypeMeta) => void
    metaBusy: boolean
    edit: Props['edit']
}) {
    // A drag ends wherever the pointer is released, which is often outside the
    // grid, so the end is caught on the window rather than on a cell.
    const dragging = useRef(false)
    const pointerHandled = useRef(false)

    useEffect(() => {
        const stop = () => { dragging.current = false }
        window.addEventListener('pointerup', stop)
        return () => window.removeEventListener('pointerup', stop)
    }, [])

    const mine = selection?.roomTypeId === roomType.id ? selection : null
    const picked = useMemo(
        () => new Set(mine ? daysBetweenIso(mine.anchor, mine.current) : []),
        [mine]
    )

    const startAt = (day: string, extend: boolean) => {
        if (extend && mine) onSelect({ roomTypeId: roomType.id, anchor: mine.anchor, current: day })
        else onSelect({ roomTypeId: roomType.id, anchor: day, current: day })
    }

    // Which units belong to this room type, so a booking can be counted
    // against the right one. A property with a single room type owns them all.
    const unitIds = useMemo(() => {
        const mine = units.filter((u) => roomTypeSlug(u.type) === roomType.slug)
        return new Set((mine.length > 0 ? mine : units).map((u) => u._id))
    }, [units, roomType.slug])

    const total = roomType.liveUnitCount || unitIds.size || 1
    const booked = useMemo(() => bookedPerNight(bookings, unitIds, days), [bookings, unitIds, days])
    const toSell = booked.map((n) => Math.max(0, total - n))
    const shut = days.map((d) => nights.get(iso(d))?.closed === true)
    // Shut first: a closed night has nothing to sell either, and which of the
    // two it is decides whether anyone can do something about it.
    const status: DayStatus[] = toSell.map((n, i) => (shut[i] ? 'closed' : n === 0 ? 'soldout' : 'open'))
    const soldOut = status.map((s) => s !== 'open')
    const runs = statusRuns(status)

    // Every night's price, the dated ones overriding the standard rate. The
    // map is the edited one, so a change shows before it is saved.
    const nightly = useMemo(() => days.map((d) => {
        const over = nights.get(iso(d))
        return {
            rate: over?.rate ?? rates?.otaRateUSD ?? null,
            minStay: over?.minStay ?? rates?.otaMinStay ?? null,
            dated: over !== undefined,
            closed: over?.closed === true,
        }
    }), [nights, rates, days])

    const width = days.length * COL

    if (!rates) {
        return (
            <div className="flex items-center gap-2 border-b border-border px-3 py-4 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading {roomType.label}...
            </div>
        )
    }

    return (
        <div>
            {/* room heading */}
            <div className="flex border-b border-border bg-muted/20">
                <div className="sticky left-0 z-10 shrink-0 bg-muted/20 px-3 py-2.5" style={{ width: LABELS }}>
                    <p className="text-sm font-bold text-foreground">
                        {roomType.label}
                        {roomType.nestizListingId && (
                            <span className="ml-1 font-normal text-[11px] text-muted-foreground">
                                (Room ID: {roomType.nestizListingId.slice(0, 8)})
                            </span>
                        )}
                    </p>

                    {/* The two figures that live on the listing rather than on
                        a date. Without them here there was nowhere at all to
                        set a base price or a maximum, which is what stopped a
                        new property going live. */}
                    <MetaField
                        key={`base-${rates.otaRateUSD ?? 'none'}`}
                        label="Base price" prefix="US$"
                        value={rates.otaRateUSD} placeholder="none"
                        busy={metaBusy} onCommit={(n) => onMeta({ otaRateUSD: n })}
                    />
                    <MetaField
                        key={`max-${rates.maxGuests}`}
                        label="Max guests"
                        value={rates.maxGuests} placeholder="2"
                        busy={metaBusy} onCommit={(n) => onMeta({ maxGuestsOverride: n })}
                    />
                    {rates.otaRateUSD == null && (
                        <p className="mt-1 text-[11px] leading-tight text-amber-700 dark:text-amber-400">
                            No base price. Nights without a dated price are sent closed.
                        </p>
                    )}
                </div>
                <div style={{ width }} />
            </div>

            {/* Room status - one bar per run rather than per day, so "Sold out"
                reads as the stretch it is instead of 5 identical boxes. */}
            <Row label="Room status" width={width}>
                <div className="relative h-9">
                    {runs.map((run) => (
                        <div
                            key={`${run.from}-${run.to}`}
                            className={`absolute inset-y-1 flex items-center rounded px-2 text-[11px] font-medium ${
                                run.status === 'closed'
                                    ? 'border border-neutral-400 bg-neutral-300/70 text-neutral-800 dark:border-neutral-500 dark:bg-neutral-600/50 dark:text-neutral-100'
                                    : run.status === 'soldout'
                                        ? 'border border-red-400 bg-red-200/70 text-red-800 dark:border-red-500/50 dark:bg-red-500/25 dark:text-red-200'
                                        : 'bg-emerald-100/70 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                            }`}
                            style={{ left: run.from * COL + 2, width: (run.to - run.from + 1) * COL - 4 }}
                        >
                            {run.status === 'closed' ? 'Closed' : run.status === 'soldout' ? 'Sold out' : 'Bookable'}
                        </div>
                    ))}
                </div>
            </Row>

            <Row label="Rooms to Sell" width={width}>
                <Cells days={days} soldOut={soldOut} render={(i) => (soldOut[i] ? '' : toSell[i])} />
            </Row>

            <Row label="Net Booked" width={width}>
                <Cells days={days} soldOut={soldOut} render={(i) => (booked[i] ? (
                    <span className="rounded-full bg-neutral-600 px-2 py-0.5 text-[11px] font-semibold text-white">
                        {booked[i]}
                    </span>
                ) : '')} />
            </Row>

            <Row
                label={<span className="text-sky-700 dark:text-sky-400">Standard Rate</span>}
                sub={
                    <span className="flex items-center gap-1.5">
                        <Users className="h-3 w-3" /> &times; {rates.maxGuests}
                        <button
                            type="button" onClick={onEditLadder}
                            className="text-sky-700 underline hover:no-underline dark:text-sky-400"
                        >
                            Edit
                        </button>
                    </span>
                }
                width={width}
            >
                {/* The one row you can type into. Click a night, drag across
                    them, or click the first and shift-click the last. */}
                <div
                    className="grid h-full select-none"
                    style={{ gridTemplateColumns: `repeat(${days.length}, ${COL}px)` }}
                >
                    {days.map((d, i) => {
                        const day = iso(d)
                        const cell = nightly[i]
                        const on = picked.has(day)
                        return (
                            <button
                                key={day} type="button"
                                onPointerDown={(e) => {
                                    pointerHandled.current = true
                                    dragging.current = e.pointerType === 'mouse'
                                    startAt(day, e.shiftKey)
                                }}
                                onPointerEnter={() => {
                                    if (dragging.current && mine) {
                                        onSelect({ roomTypeId: roomType.id, anchor: mine.anchor, current: day })
                                    }
                                }}
                                onClick={() => {
                                    if (pointerHandled.current) { pointerHandled.current = false; return }
                                    startAt(day, false)
                                }}
                                className={[
                                    'flex flex-col items-center justify-center border-r border-border px-1 py-2 text-xs tabular-nums transition-colors',
                                    on
                                        ? 'bg-primary text-primary-foreground'
                                        : cell?.closed
                                            ? 'bg-neutral-200/80 text-muted-foreground line-through hover:bg-neutral-300/80 dark:bg-neutral-700/60'
                                            : soldOut[i]
                                                ? 'bg-red-50 hover:bg-red-100 dark:bg-red-500/10'
                                                : cell?.dated
                                                    ? 'bg-gold/10 hover:bg-gold/20'
                                                    : 'hover:bg-muted',
                                ].join(' ')}
                            >
                                {cell?.rate == null ? <span className="text-muted-foreground">--</span> : (
                                    <span className="leading-tight">
                                        <span className={`block text-[10px] ${on ? 'opacity-80' : 'text-muted-foreground'}`}>US$</span>
                                        <span className="font-medium">{cell.rate}</span>
                                    </span>
                                )}
                            </button>
                        )
                    })}
                </div>

                {/* Anchored to the first picked night, and held inside the row
                    so it scrolls with the dates. Clamped at both ends: against
                    the right edge it would otherwise hang off the grid. */}
                {mine && picked.size > 0 && (
                    <RatesEditPopover
                        nights={[...picked]}
                        current={edit.current}
                        currentClosed={edit.currentClosed}
                        busy={edit.busy}
                        dirty={edit.dirty}
                        left={Math.max(0, Math.min(
                            days.findIndex((d) => iso(d) === (mine.anchor <= mine.current ? mine.anchor : mine.current)) * COL,
                            days.length * COL - POPOVER_WIDTH,
                        ))}
                        min={iso(days[0]!)}
                        max={iso(days[days.length - 1]!)}
                        // Typing in the box, or nudging it with the arrow keys,
                        // can land years away. Held inside the window the grid
                        // is showing, so a stray keystroke cannot quietly pick
                        // a thousand nights that nobody can see.
                        onRange={(from, to) => {
                            const lo = iso(days[0]!)
                            const hi = iso(days[days.length - 1]!)
                            const hold = (d: string) => (d < lo ? lo : d > hi ? hi : d)
                            const a = hold(from)
                            const b = hold(to)
                            onSelect({
                                roomTypeId: roomType.id,
                                anchor: a <= b ? a : b,
                                current: a <= b ? b : a,
                            })
                        }}
                        onApply={edit.onApply}
                        onAvailability={edit.onAvailability}
                        onReset={edit.onReset}
                        onClose={() => onSelect(null)}
                        onSave={edit.onSave}
                    />
                )}
            </Row>

            {/* Off by default, exactly as the extranets have it: the ladder is
                one step repeated, so showing it every day is mostly noise. */}
            {perGuest && (rates?.ladder ?? []).slice().reverse().map(({ guests, price }) => (
                <Row key={guests} label={<span className="pl-3 text-muted-foreground">{guests} guests</span>} width={width}>
                    <Cells days={days} soldOut={soldOut} render={(i) => {
                        const rate = nightly[i]?.rate
                        const base = rates?.otaRateUSD ?? null
                        // A dated night shifts the whole ladder by the same amount.
                        const shown = rate == null || base == null ? price : price + (rate - base)
                        return <span className="text-foreground">{shown}</span>
                    }} />
                </Row>
            ))}

            {restrictions && (
                <Row label="Minimum length of stay" width={width}>
                    <Cells days={days} soldOut={soldOut} render={(i) => nightly[i]?.minStay ?? ''} />
                </Row>
            )}
        </div>
    )
}

export default function RatesListView({
    roomTypes, units, bookings, days, onShift, perGuest, restrictions,
    rates, nightsOf, selection, onSelect, onEditLadder, onMeta, metaBusy, edit,
}: Props) {
    const months = useMemo(() => monthSpans(days), [days])
    const width = days.length * COL

    return (
        <div className="overflow-x-auto">
            {/* The popover hangs below the last row, and overflow-x on this
                container clips anything past the content box. Room is made for
                it rather than letting it be cut in half. */}
            <div style={{ minWidth: LABELS + width, paddingBottom: selection ? 300 : 0 }}>
                {/* month headings */}
                <div className="flex border-b border-border">
                    <div className="sticky left-0 z-20 shrink-0 bg-card" style={{ width: LABELS }} />
                    <div className="flex" style={{ width }}>
                        {months.map((m) => (
                            <div
                                key={m.key}
                                className="border-l border-border px-2 py-1 text-xs font-medium text-foreground"
                                style={{ width: m.span * COL }}
                            >
                                {m.label}
                            </div>
                        ))}
                    </div>
                </div>

                {/* day headings */}
                <div className="flex border-b border-border">
                    <div className="sticky left-0 z-20 flex shrink-0 items-center gap-1 border-r border-border bg-card px-2" style={{ width: LABELS }}>
                        <button
                            type="button" aria-label="Earlier dates" onClick={() => onShift(-7)}
                            className="rounded border border-input bg-card p-1 text-foreground hover:bg-muted"
                        >
                            <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                        <button
                            type="button" aria-label="Later dates" onClick={() => onShift(7)}
                            className="rounded border border-input bg-card p-1 text-foreground hover:bg-muted"
                        >
                            <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                    </div>
                    <div className="grid" style={{ width, gridTemplateColumns: `repeat(${days.length}, ${COL}px)` }}>
                        {days.map((d) => {
                            const weekend = d.getDay() === 0 || d.getDay() === 6
                            return (
                                <div
                                    key={iso(d)}
                                    className={`border-r border-border py-1.5 text-center text-xs ${
                                        weekend ? 'font-bold text-foreground' : 'text-muted-foreground'
                                    }`}
                                >
                                    <div className="text-[11px]">{WEEKDAYS_SHORT[d.getDay()]}</div>
                                    <div>{d.getDate()}</div>
                                </div>
                            )
                        })}
                    </div>
                </div>

                {roomTypes.map((rt) => (
                    <RoomTypeRows
                        key={rt.id} roomType={rt} units={units} bookings={bookings}
                        days={days} perGuest={perGuest} restrictions={restrictions}
                        rates={rates[rt.id]} nights={nightsOf(rt.id)}
                        selection={selection} onSelect={onSelect}
                        onEditLadder={() => onEditLadder(rt.id)}
                        onMeta={(patch) => onMeta(rt.id, patch)}
                        metaBusy={metaBusy === rt.id}
                        edit={edit}
                    />
                ))}
            </div>
        </div>
    )
}
