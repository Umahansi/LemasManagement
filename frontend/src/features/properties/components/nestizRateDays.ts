// The night arithmetic behind the rate calendar, kept apart from the screen so
// it can be reasoned about - and checked - on its own.
//
// The editor holds a map of night -> price rather than the list of ranges the
// server stores. Painting a price onto a drag selection is then one assignment
// per night; doing the same to a list of ranges means splitting and merging
// intervals by hand, which is where this kind of code goes wrong. `expand` and
// `collapse` are the two ends of that conversion, and they are inverses of each
// other up to coalescing.
//
// Dates are inclusive at both ends throughout. A night is a night the guest
// sleeps, never a checkout date.
//
// Every date here is built from local parts. Going via Date.parse on a bare
// date string would read it as UTC and shift the whole calendar by a day for
// anyone east or west of Greenwich, Sri Lanka included.

export type RateRangeLike = {
    from: string
    to: string
    rateUSD: number
    minStay?: number | null
    /** Shut for these nights. The price still rides along, so reopening
     *  restores what they were closed at rather than the standard rate. */
    closed?: boolean | null
    label?: string | null
}

export type Night = { rate: number; minStay?: number; closed?: boolean }

export const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export const fromIso = (s: string) => {
    const [y, m, d] = s.slice(0, 10).split('-').map(Number)
    return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1)
}

export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
export const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1)
export const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()) }

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December']

export const prettyDay = (s: string) => {
    const d = fromIso(s)
    return `${d.getDate()} ${MONTHS[d.getMonth()]?.slice(0, 3)}`
}

/** Every night from a to z inclusive, in order. Either way round. */
export function daysBetween(a: string, z: string): string[] {
    const out: string[] = []
    let from = fromIso(a)
    let to = fromIso(z)
    if (to < from) { const swap = from; from = to; to = swap }
    for (let d = from; d <= to; d = addDays(d, 1)) out.push(iso(d))
    return out
}

/** The server's rateRanges, as one entry per night. */
export function expand(ranges: RateRangeLike[]): Map<string, Night> {
    const map = new Map<string, Night>()
    for (const r of ranges) {
        if (!r.from || !r.to) continue
        for (const day of daysBetween(r.from, r.to)) {
            map.set(day, {
                rate: r.rateUSD,
                ...(r.minStay ? { minStay: r.minStay } : {}),
                ...(r.closed ? { closed: true } : {}),
            })
        }
    }
    return map
}

/**
 * The night map back into ranges: consecutive nights that agree become one.
 *
 * Nights matching the standard rate exactly are dropped. They are not
 * exceptions, and keeping them would eat into the 500 ranges Nestiz accepts in
 * one call for no gain - a year of "same as standard" would use up 1 of them
 * instead of 365, and after this, none.
 */
export function collapse(
    nights: Map<string, Night>,
    base: number | null,
    baseMinStay: number | undefined
): RateRangeLike[] {
    const keys = [...nights.keys()].sort()
    const out: RateRangeLike[] = []
    let open: { from: string; to: string; night: Night } | null = null

    const flush = () => {
        if (!open) return
        out.push({
            from: open.from, to: open.to, rateUSD: open.night.rate,
            minStay: open.night.minStay ?? null,
            closed: open.night.closed === true,
            label: null,
        })
        open = null
    }

    for (const day of keys) {
        const night = nights.get(day)
        if (!night) continue
        // A closed night is an exception whatever it costs, so it survives
        // the drop that open nights at the standard rate do not.
        if (base != null && night.rate === base && night.minStay === baseMinStay && night.closed !== true) {
            flush(); continue
        }
        if (open !== null
            && iso(addDays(fromIso(open.to), 1)) === day
            && open.night.rate === night.rate
            && open.night.minStay === night.minStay
            && open.night.closed === night.closed) {
            open.to = day
        } else {
            flush()
            open = { from: day, to: day, night }
        }
    }
    flush()
    return out
}
