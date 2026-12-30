import { useMemo } from 'react'
import type { NestizRoomTypeStatus } from '../services/nestizService'
import type { Unit } from '../services/unitService'
import {
    bookedPerNight, platformRoomsToSell, iso, monthCells, monthsFrom, MONTHS_LONG, roomTypeSlug, startOfDay,
    type StayLike,
} from './ratesListDays'

// A year at a glance: twelve months, a day tinted when it can still be sold.
//
// Property-wide rather than per room type, because that is the question this
// view answers - "which nights are gone" - and a night is gone only when
// every room is.

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export type YearFilter = 'all' | 'bookable' | 'soldout'

type Props = {
    roomTypes: NestizRoomTypeStatus[]
    units: Unit[]
    bookings: StayLike[]
    from: Date
    filter: YearFilter
}

export default function RatesYearView({ roomTypes, units, bookings, from, filter }: Props) {
    const months = useMemo(() => monthsFrom(from, 12), [from])

    // Every day of the twelve months, so availability is worked out once.
    const days = useMemo(() => {
        const out: Date[] = []
        for (const m of months) {
            for (const cell of monthCells(m.year, m.month)) if (cell) out.push(cell)
        }
        return out
    }, [months])

    /**
     * How many rooms the whole property still has each night.
     *
     * Counted per room type and summed, so a unit cannot be counted against
     * the wrong pool - a property with a Villa and a Bungalow is sold out
     * only when both are.
     */
    const openByDay = useMemo(() => {
        const open = new Map<string, number>()
        for (const d of days) open.set(iso(d), 0)

        for (const rt of roomTypes) {
            const mine = units.filter((u) => roomTypeSlug(u.type) === rt.slug)
            const pool = mine.length > 0 ? mine : units
            const ids = new Set(pool.map((u) => u._id))
            const total = rt.liveUnitCount || ids.size || 1
            const toSell = platformRoomsToSell(bookedPerNight(bookings, ids, days), total, rt.soldWhole)
            days.forEach((d, i) => {
                const key = iso(d)
                open.set(key, (open.get(key) ?? 0) + (toSell[i] ?? 0))
            })
        }
        return open
    }, [days, roomTypes, units, bookings])

    const today = startOfDay(new Date())

    return (
        <div className="grid gap-x-8 gap-y-7 p-4 sm:p-6 md:grid-cols-2 xl:grid-cols-4">
            {months.map(({ year, month }) => (
                <div key={`${year}-${month}`}>
                    <p className="mb-2 text-base text-sky-700 dark:text-sky-400">
                        {MONTHS_LONG[month]} {year}
                    </p>
                    <div className="grid grid-cols-7">
                        {WEEKDAYS.map((w) => (
                            <div key={w} className="pb-1 text-center text-[11px] text-muted-foreground">{w}</div>
                        ))}
                        {monthCells(year, month).map((day, i) => {
                            if (!day) return <div key={`b${i}`} className="h-7" />
                            const open = openByDay.get(iso(day)) ?? 0
                            const bookable = open > 0
                            // The filters highlight rather than hide, the way
                            // the extranet does it: the shape of the month has
                            // to stay readable.
                            const lit = filter === 'all'
                                ? bookable
                                : filter === 'bookable' ? bookable : !bookable
                            const past = day < today
                            return (
                                <div
                                    key={iso(day)}
                                    title={`${iso(day)} · ${open} room${open === 1 ? '' : 's'} to sell`}
                                    className={`flex h-7 items-center justify-center text-xs ${
                                        lit ? 'bg-emerald-100/70 dark:bg-emerald-500/15' : ''
                                    } ${
                                        past
                                            ? 'text-muted-foreground/50'
                                            : 'text-sky-800 dark:text-sky-300'
                                    }`}
                                >
                                    {day.getDate()}
                                </div>
                            )
                        })}
                    </div>
                </div>
            ))}
        </div>
    )
}
