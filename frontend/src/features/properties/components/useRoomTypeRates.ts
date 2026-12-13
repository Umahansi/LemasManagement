import { useEffect, useState } from 'react'
import { getRoomTypeRates, type RoomTypeRates } from '../services/nestizService'
import { addDays, iso, startOfDay } from './ratesListDays'

/**
 * Every room type's rates, keyed by room type id.
 *
 * Loaded once here rather than inside each view, because all three views want
 * the same figures and a view switch should not re-fetch them.
 */
const NONE: Record<string, RoomTypeRates> = {}

export function useRoomTypeRates(roomTypeIds: string[]) {
    const key = roomTypeIds.join(',')
    const [loaded, setLoaded] = useState<{ key: string; rates: Record<string, RoomTypeRates> } | null>(null)
    // Bumped to re-read after a save, so the grid shows what the server kept
    // rather than what was typed at it.
    const [nonce, setNonce] = useState(0)

    useEffect(() => {
        if (key === '') return
        const ids = key.split(',')
        let cancelled = false
        Promise.all(ids.map((id) => getRoomTypeRates(id).catch(() => null)))
            .then((results) => {
                if (cancelled) return
                const next: Record<string, RoomTypeRates> = {}
                results.forEach((r, i) => { const id = ids[i]; if (r && id) next[id] = r })
                setLoaded({ key, rates: next })
            })
        return () => { cancelled = true }
    }, [key, nonce])

    // Derived rather than stored, so a change of room types never serves the
    // previous set's figures while the new ones are in flight.
    const fresh = loaded?.key === key
    return {
        rates: fresh ? loaded.rates : NONE,
        loading: key !== '' && !fresh,
        reload: () => setNonce((n) => n + 1),
    }
}

/** The price and minimum stay for one night, dated prices overriding the standard. */
export function nightlyOf(rates: RoomTypeRates | undefined, day: Date): {
    rate: number | null; minStay: number | null
} {
    if (!rates) return { rate: null, minStay: null }
    const want = iso(day)
    for (const r of rates.rateRanges) {
        if (want >= r.from && want <= r.to) return { rate: r.rateUSD, minStay: r.minStay ?? null }
    }
    return { rate: rates.otaRateUSD ?? null, minStay: rates.otaMinStay ?? null }
}

/** Every night a set of ranges covers, for callers that want a lookup. */
export function nightlyMap(rates: RoomTypeRates | undefined): Map<string, number> {
    const out = new Map<string, number>()
    for (const r of rates?.rateRanges ?? []) {
        for (let d = startOfDay(new Date(r.from)); iso(d) <= r.to; d = addDays(d, 1)) {
            out.set(iso(d), r.rateUSD)
        }
    }
    return out
}
