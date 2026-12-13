import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import { getRoomTypeRates, type RoomTypeRates } from '../services/nestizService'
import type { NestizRoomTypeStatus } from '../services/nestizService'
import type { Unit } from '../services/unitService'
import {
    addDays, bookedPerNight, iso, monthSpans, roomTypeSlug, startOfDay,
    statusRuns, WEEKDAYS_SHORT, type StayLike,
} from './ratesListDays'

// Rates and availability as the extranets lay it out: dates across the top,
// one row per thing you can change, the whole lot scrolling sideways under a
// pinned column of labels.
//
// The grid is one CSS grid per row rather than a <table>, because the left
// column has to stay put while the dates scroll and a sticky table cell does
// not hold its background in every browser.

const COL = 68          // px per day column
const LABELS = 220      // px for the pinned label column

type Props = {
    roomTypes: NestizRoomTypeStatus[]
    units: Unit[]
    bookings: StayLike[]
    days: Date[]
    onShift: (by: number) => void
    perGuest: boolean
    restrictions: boolean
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
function RoomTypeRows({ roomType, units, bookings, days, perGuest, restrictions }: {
    roomType: NestizRoomTypeStatus
    units: Unit[]
    bookings: StayLike[]
    days: Date[]
    perGuest: boolean
    restrictions: boolean
}) {
    const [rates, setRates] = useState<RoomTypeRates | null>(null)
    const [loading, setLoading] = useState(true)

    useEffect(() => {
        let cancelled = false
        getRoomTypeRates(roomType.id)
            .then((r) => { if (!cancelled) setRates(r) })
            .catch(() => { if (!cancelled) setRates(null) })
            .finally(() => { if (!cancelled) setLoading(false) })
        return () => { cancelled = true }
    }, [roomType.id])

    // Which units belong to this room type, so a booking can be counted
    // against the right one. A property with a single room type owns them all.
    const unitIds = useMemo(() => {
        const mine = units.filter((u) => roomTypeSlug(u.type) === roomType.slug)
        return new Set((mine.length > 0 ? mine : units).map((u) => u._id))
    }, [units, roomType.slug])

    const total = roomType.liveUnitCount || unitIds.size || 1
    const booked = useMemo(() => bookedPerNight(bookings, unitIds, days), [bookings, unitIds, days])
    const toSell = booked.map((n) => Math.max(0, total - n))
    const soldOut = toSell.map((n) => n === 0)
    const runs = statusRuns(soldOut)

    // Every night's price, the dated ones overriding the standard rate.
    const nightly = useMemo(() => {
        const byDay = new Map<string, { rate: number; minStay?: number | null }>()
        for (const r of rates?.rateRanges ?? []) {
            for (let d = startOfDay(new Date(r.from)); iso(d) <= r.to; d = addDays(d, 1)) {
                byDay.set(iso(d), { rate: r.rateUSD, minStay: r.minStay ?? null })
            }
        }
        return days.map((d) => byDay.get(iso(d)) ?? {
            rate: rates?.otaRateUSD ?? null, minStay: rates?.otaMinStay ?? null,
        })
    }, [rates, days])

    const width = days.length * COL

    if (loading) {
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
                                run.soldOut
                                    ? 'border border-red-400 bg-red-200/70 text-red-800 dark:border-red-500/50 dark:bg-red-500/25 dark:text-red-200'
                                    : 'bg-emerald-100/70 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                            }`}
                            style={{ left: run.from * COL + 2, width: (run.to - run.from + 1) * COL - 4 }}
                        >
                            {run.soldOut ? 'Sold out' : 'Bookable'}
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
                sub={<>&#9823; &times; {rates?.maxGuests ?? '-'}</>}
                width={width}
            >
                <Cells days={days} soldOut={soldOut} render={(i) => {
                    const rate = nightly[i]?.rate
                    return rate == null ? <span className="text-muted-foreground">--</span> : (
                        <span className="leading-tight">
                            <span className="block text-[10px] text-muted-foreground">US$</span>
                            <span className="font-medium text-foreground">{rate}</span>
                        </span>
                    )
                }} />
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
}: Props) {
    const months = useMemo(() => monthSpans(days), [days])
    const width = days.length * COL

    return (
        <div className="overflow-x-auto">
            <div style={{ minWidth: LABELS + width }}>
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
                    />
                ))}
            </div>
        </div>
    )
}
