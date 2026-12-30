// The arithmetic behind the rates list view, kept apart from the screen.
//
// Dates are built from local parts throughout. Going via Date.parse on a bare
// date string reads it as UTC and shifts the whole calendar by a day for
// anyone east of Greenwich, Sri Lanka included.

export type StayLike = {
    _id: string
    unitId?: string
    checkIn: string | Date
    checkOut: string | Date
    status?: string
}

export const MS_PER_DAY = 86_400_000

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

export const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** Matches the backend's roomTypeSlug, so a unit lands in the right room type. */
export const roomTypeSlug = (raw: unknown): string =>
    String(raw ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

/** `count` consecutive days from `start`. */
export function windowDays(start: Date, count: number): Date[] {
    return Array.from({ length: count }, (_, i) => addDays(start, i))
}

/**
 * Every day from `from` to `to` inclusive, either way round.
 *
 * Capped, because every day is a column and a careless year-long pick would
 * lay out 365 of them across four rows per room type.
 */
export const RANGE_CAP = 120

export function rangeDays(from: Date, to: Date, cap = RANGE_CAP): Date[] {
    let a = startOfDay(from)
    let z = startOfDay(to)
    if (z < a) { const swap = a; a = z; z = swap }
    const out: Date[] = []
    for (let d = a; d <= z && out.length < cap; d = addDays(d, 1)) out.push(d)
    return out.length > 0 ? out : [a]
}

/** The first of the month `d` falls in. */
export const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1)

/** Days in the month `d` falls in. */
export const daysInMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()

export const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December']

/** "Dec 13, 2026 - Jan 12, 2027" */
export function rangeLabel(days: Date[]): string {
    const a = days[0]
    const z = days[days.length - 1]
    if (!a || !z) return ''
    const one = (d: Date) => `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`
    return `${one(a)} – ${one(z)}`
}

/** The month headings above the day columns, each with how many days it spans. */
export function monthSpans(days: Date[]): { key: string; label: string; span: number }[] {
    const out: { key: string; label: string; span: number }[] = []
    for (const d of days) {
        const key = `${d.getFullYear()}-${d.getMonth()}`
        const last = out[out.length - 1]
        if (last && last.key === key) last.span += 1
        else out.push({ key, label: `${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`, span: 1 })
    }
    return out
}

/**
 * How many of `unitIds` are taken each night.
 *
 * A booking occupies every night from check-in up to but NOT including
 * check-out: the departure morning is sellable again. Cancelled bookings hold
 * nothing.
 */
export function bookedPerNight(
    bookings: StayLike[],
    unitIds: Set<string>,
    days: Date[]
): number[] {
    const counts = new Array<number>(days.length).fill(0)
    const first = days[0]
    if (!first) return counts
    const startMs = startOfDay(first).getTime()

    for (const b of bookings) {
        if ((b.status ?? '').toLowerCase() === 'cancelled') continue
        // A booking with no unit still occupies the property's only room type.
        if (b.unitId && unitIds.size > 0 && !unitIds.has(String(b.unitId))) continue
        const from = startOfDay(new Date(b.checkIn)).getTime()
        const to = startOfDay(new Date(b.checkOut)).getTime()
        if (!Number.isFinite(from) || !Number.isFinite(to)) continue
        const firstIdx = Math.round((from - startMs) / MS_PER_DAY)
        const lastIdx = Math.round((to - startMs) / MS_PER_DAY) - 1
        for (let i = Math.max(0, firstIdx); i <= Math.min(days.length - 1, lastIdx); i += 1) {
            counts[i] = (counts[i] ?? 0) + 1
        }
    }
    return counts
}

/**
 * What a night is, for the status bar.
 *
 * `closed` is a decision someone made; `soldout` is what the bookings did. A
 * night can be both, and when it is, the decision is the thing worth showing:
 * reopening it is a button away, un-booking it is not.
 */
export type DayStatus = 'closed' | 'soldout' | 'open'

/** Consecutive runs of the same status, for the bar that spans them. */
export function statusRuns(status: DayStatus[]): { from: number; to: number; status: DayStatus }[] {
    const runs: { from: number; to: number; status: DayStatus }[] = []
    for (let i = 0; i < status.length; i += 1) {
        const value = status[i] ?? 'open'
        const last = runs[runs.length - 1]
        if (last && last.status === value) last.to = i
        else runs.push({ from: i, to: i, status: value })
    }
    return runs
}

/** Monday-first cells for one month: leading blanks, then every day. */
export function monthCells(year: number, month: number): (Date | null)[] {
    const first = new Date(year, month, 1)
    const blanks = (first.getDay() + 6) % 7
    const length = daysInMonth(first)
    return [
        ...Array.from({ length: blanks }, () => null),
        ...Array.from({ length }, (_, i) => new Date(year, month, i + 1)),
    ]
}

/** `count` months starting at `from`, as {year, month} pairs. */
export function monthsFrom(from: Date, count: number): { year: number; month: number }[] {
    return Array.from({ length: count }, (_, i) => {
        const d = new Date(from.getFullYear(), from.getMonth() + i, 1)
        return { year: d.getFullYear(), month: d.getMonth() }
    })
}

/** Every ISO day from a to z inclusive, either way round. */
export function daysBetweenIso(a: string, z: string): string[] {
    const from = a <= z ? a : z
    const to = a <= z ? z : a
    const out: string[] = []
    for (let d = startOfDay(new Date(`${from}T00:00:00`)); iso(d) <= to; d = addDays(d, 1)) {
        out.push(iso(d))
    }
    return out
}

/**
 * What the platforms have left to sell each night, from the rooms booked.
 *
 * A room type sold whole (a villa of several bedrooms sold as one) is one
 * unit on the platforms: any room taken leaves nothing to sell.
 */
export function platformRoomsToSell(booked: number[], total: number, soldWhole?: boolean): number[] {
    if (soldWhole) return booked.map((n) => (n > 0 ? 0 : 1))
    return booked.map((n) => Math.max(0, total - n))
}
