import { useMemo } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { NestizRoomTypeStatus, RoomTypeRates } from '../services/nestizService'
import type { Unit } from '../services/unitService'
import {
    bookedPerNight, platformRoomsToSell, iso, monthCells, MONTHS_LONG, roomTypeSlug, startOfDay, type StayLike,
} from './ratesListDays'
import { nightlyOf } from './useRoomTypeRates'

// One month, big enough to read a price off. The list view answers "what is
// every night doing"; this one answers "what does this month look like".
//
// Booking.com has no month view - this follows its typography and the way
// Agoda lays a month out, which is where the shape comes from.

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

type Props = {
    roomTypes: NestizRoomTypeStatus[]
    units: Unit[]
    bookings: StayLike[]
    rates: Record<string, RoomTypeRates>
    month: Date
    onShiftMonth: (by: number) => void
}

function MonthBlock({ roomType, units, bookings, rates, month }: {
    roomType: NestizRoomTypeStatus
    units: Unit[]
    bookings: StayLike[]
    rates: RoomTypeRates | undefined
    month: Date
}) {
    const cells = useMemo(
        () => monthCells(month.getFullYear(), month.getMonth()),
        [month]
    )
    const days = useMemo(() => cells.filter((c): c is Date => c !== null), [cells])

    const unitIds = useMemo(() => {
        const mine = units.filter((u) => roomTypeSlug(u.type) === roomType.slug)
        return new Set((mine.length > 0 ? mine : units).map((u) => u._id))
    }, [units, roomType.slug])

    const total = roomType.liveUnitCount || unitIds.size || 1
    const booked = useMemo(() => bookedPerNight(bookings, unitIds, days), [bookings, unitIds, days])
    const openByDay = useMemo(() => {
        const map = new Map<string, number>()
        const toSell = platformRoomsToSell(booked, total, roomType.soldWhole)
        days.forEach((d, i) => map.set(iso(d), toSell[i] ?? 0))
        return map
    }, [days, booked, total, roomType.soldWhole])

    const today = startOfDay(new Date())

    return (
        <section>
            <p className="mb-2 text-sm font-bold text-foreground">
                {roomType.label}
                {roomType.nestizListingId && (
                    <span className="ml-1 text-[11px] font-normal text-muted-foreground">
                        (Room ID: {roomType.nestizListingId.slice(0, 8)})
                    </span>
                )}
            </p>
            <div className="grid grid-cols-7 overflow-hidden rounded-lg border border-border [&>*:nth-child(7n)]:border-r-0">
                {WEEKDAYS.map((w) => (
                    <div key={w} className="border-b border-r border-border bg-muted/40 py-1.5 text-center text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {w}
                    </div>
                ))}
                {cells.map((day, i) => {
                    if (!day) {
                        return <div key={`b${i}`} className="min-h-[5rem] border-b border-r border-border bg-muted/20" />
                    }
                    const open = openByDay.get(iso(day)) ?? 0
                    const past = day < today
                    const { rate, minStay, closed } = nightlyOf(rates, day)
                    // Shut first: a closed night has nothing to sell either,
                    // and only one of the two is anyone's decision.
                    const soldOut = !closed && open === 0
                    return (
                        <div
                            key={iso(day)}
                            className={`flex min-h-[5rem] flex-col justify-between border-b border-r border-border p-1.5 ${
                                closed
                                    ? 'bg-neutral-200/70 dark:bg-neutral-700/50'
                                    : soldOut
                                        ? 'bg-red-50 dark:bg-red-500/10'
                                        : past ? 'bg-muted/20' : 'bg-card'
                            }`}
                        >
                            <span className={`text-xs font-medium ${
                                past ? 'text-muted-foreground/60' : 'text-foreground'
                            }`}>
                                {day.getDate()}
                            </span>
                            <span className="self-end text-right leading-tight">
                                {closed ? (
                                    <span className="text-[11px] font-medium text-muted-foreground">Closed</span>
                                ) : soldOut ? (
                                    <span className="text-[11px] font-medium text-red-700 dark:text-red-300">Sold out</span>
                                ) : rate == null ? (
                                    <span className="text-[11px] text-muted-foreground">--</span>
                                ) : (
                                    <>
                                        <span className="text-[10px] text-muted-foreground">US$ </span>
                                        <span className="text-xs font-semibold tabular-nums text-foreground">{rate}</span>
                                    </>
                                )}
                                {!soldOut && !closed && minStay ? (
                                    <span className="block text-[9px] text-muted-foreground">{minStay}n min</span>
                                ) : null}
                            </span>
                        </div>
                    )
                })}
            </div>
        </section>
    )
}

export default function RatesMonthView({
    roomTypes, units, bookings, rates, month, onShiftMonth,
}: Props) {
    return (
        <div className="space-y-6 p-4 sm:p-6">
            <div className="flex items-center gap-2">
                <button
                    type="button" aria-label="Previous month" onClick={() => onShiftMonth(-1)}
                    className="rounded-md border border-input bg-card p-1.5 text-foreground hover:bg-muted"
                >
                    <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="min-w-[10rem] text-base font-semibold text-foreground">
                    {MONTHS_LONG[month.getMonth()]} {month.getFullYear()}
                </span>
                <button
                    type="button" aria-label="Next month" onClick={() => onShiftMonth(1)}
                    className="rounded-md border border-input bg-card p-1.5 text-foreground hover:bg-muted"
                >
                    <ChevronRight className="h-4 w-4" />
                </button>
            </div>

            {roomTypes.map((rt) => (
                <MonthBlock
                    key={rt.id} roomType={rt} units={units} bookings={bookings}
                    rates={rates[rt.id]} month={month}
                />
            ))}
        </div>
    )
}
