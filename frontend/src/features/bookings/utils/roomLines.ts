import type { RateCard } from '../../properties/rateCard.js'
import { MEAL_TYPES, type MealType } from './mealPlan.js'

// The rooms of a booking and what they cost. A line is one or more rooms of
// the same type sold on the same terms. Kept free of React so the arithmetic
// can be tested on its own (roomLines.test.ts).

export type MealPlanWithFood = Exclude<MealType, 'RO'>
// The parts of a Unit this needs.
export type Room = { _id: string; name: string; type?: string; status: string; pricePerNight?: number; rateCard?: RateCard }
type ByPlan = Partial<Record<MealType, string>>

export type RoomLine = {
    id: string
    type: string
    // One per room. '' = a property without rooms, or a booking with no room yet.
    unitIds: string[]
    // Unset = the property's usual plan.
    plan?: MealType
    // One per night when meals differ; null = `plan` throughout.
    nightPlans: MealType[] | null
    // Amounts are raw input text. A missing key means "use the standard rate";
    // '' means deliberately blank.
    rates: ByPlan
    extraPersons: number
    extraBed?: string
    extraOther?: string
    extraMeals: ByPlan
}

export type SavedExtraPerson = {
    count?: number
    bedRate?: number
    otherRate?: number
    mealRates?: Partial<Record<MealPlanWithFood, number>>
}

export type SavedRoom = {
    unitId?: string | null
    checkIn: string
    checkOut: string
    pricePerNight?: number | null
    totalPrice?: number | null
    fnbSale?: number | null
    mealType?: MealType
    mealSupplementPerNight?: number | null
    mealNights?: { mealType: MealType; supplement?: number | null }[]
    extraPerson?: SavedExtraPerson | null
}

const naturalCompare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
export const sortRooms = <T extends Room>(units: T[]): T[] => [...units].sort((a, b) => naturalCompare(a.name, b.name))
export const typeOf = (unit?: Room) => unit?.type?.trim() || 'Rooms'
const num = (v: string | undefined) => Number(v) || 0
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

let nextId = 0
export const newLine = (type: string, unitIds: string[]): RoomLine => ({
    id: `line-${nextId++}`,
    type,
    unitIds,
    nightPlans: null,
    rates: {},
    extraPersons: 0,
    extraMeals: {},
})

/** New lines for the given rooms, one line per room type. */
export function linesForUnits(units: Room[]): RoomLine[] {
    const byType = new Map<string, string[]>()
    sortRooms(units).forEach((u) => byType.set(typeOf(u), [...(byType.get(typeOf(u)) ?? []), u._id]))
    return [...byType.entries()].map(([type, ids]) => newLine(type, ids))
}

/** The meal plan of each night, in stay order. Added nights repeat the last one. */
export function plansFor(line: RoomLine, nights: number, defaultPlan: MealType): MealType[] {
    const own = line.nightPlans
    const plan = line.plan ?? defaultPlan
    return Array.from({ length: Math.max(0, nights) }, (_, i) => (own?.length ? own[i] ?? own[own.length - 1]! : plan))
}

export const plansUsed = (line: RoomLine, nights: number, defaultPlan: MealType): MealType[] => {
    const used = new Set(plansFor(line, Math.max(1, nights), defaultPlan))
    return MEAL_TYPES.filter((p) => used.has(p))
}

export type StandardRates = {
    rates: ByPlan
    extraBed: string
    extraMeals: ByPlan
    // The room's single price is standing in for BB, HB and FB.
    onePriceForAll: boolean
}

/**
 * A room type's standard rates in one currency. Never converts: a rate that
 * isn't set in that currency stays blank instead of reusing the other
 * currency's number. Before a rate card is filled in, the room's single LKR
 * price stands in for every plan.
 */
export function standardRates(roomsOfType: Room[], currency: string, propertyPrice?: number): StandardRates {
    const card = roomsOfType.map((u) => u.rateCard?.[currency as 'LKR' | 'USD']).find((c) => c && Object.keys(c).length > 0)
    const text = (n?: number | null) => (n === undefined || n === null ? '' : String(n))
    const base = currency === 'LKR' ? text(roomsOfType.find((u) => u.pricePerNight != null)?.pricePerNight ?? propertyPrice) : ''
    const hasPlans = Boolean(card && (card.BB != null || card.HB != null || card.FB != null))
    const rates: ByPlan = {}
    MEAL_TYPES.forEach((p) => {
        rates[p] = text(card?.[p]) || (p === 'RO' || !hasPlans ? base : '')
    })
    return {
        rates,
        onePriceForAll: !hasPlans && rates.RO !== '',
        extraBed: text(card?.extraBed),
        extraMeals: { BB: text(card?.extraBB), HB: text(card?.extraHB), FB: text(card?.extraFB) },
    }
}

/** What each amount box shows: what was typed, else the standard rate. */
export function shownRates(line: RoomLine, standard: StandardRates) {
    return {
        rate: (p: MealType) => line.rates[p] ?? standard.rates[p] ?? '',
        extraBed: line.extraBed ?? standard.extraBed,
        extraOther: line.extraOther ?? '',
        extraMeal: (p: MealType) => (p === 'RO' ? '' : line.extraMeals[p] ?? standard.extraMeals[p] ?? ''),
    }
}

/** Extra persons per room: spread evenly, earlier rooms first. */
export function spreadPersons(total: number, rooms: number): number[] {
    return Array.from({ length: rooms }, (_, i) => Math.floor(total / rooms) + (i < total % rooms ? 1 : 0))
}

export type PricedLine = {
    line: RoomLine
    // One room for the whole stay, without extra persons.
    perRoom: number
    // One extra person for the whole stay.
    perPerson: number
    roomsTotal: number
    extrasTotal: number
    total: number
    missingRate: boolean
}

export function priceLine(line: RoomLine, standard: StandardRates, nights: number, defaultPlan: MealType): PricedLine {
    const shown = shownRates(line, standard)
    const plans = plansFor(line, nights, defaultPlan)
    const perRoom = round2(plans.reduce((sum, p) => sum + num(shown.rate(p)), 0))
    const perPerson = round2(plans.reduce((sum, p) => sum + num(shown.extraBed) + num(shown.extraOther) + num(shown.extraMeal(p)), 0))
    const roomsTotal = round2(perRoom * line.unitIds.length)
    const extrasTotal = round2(perPerson * line.extraPersons)
    return {
        line, perRoom, perPerson, roomsTotal, extrasTotal,
        total: round2(roomsTotal + extrasTotal),
        missingRate: plansUsed(line, nights, defaultPlan).some((p) => shown.rate(p) === ''),
    }
}

/** What to save for each room of a line. */
export function roomsPayload(priced: PricedLine, standard: StandardRates, nights: number, defaultPlan: MealType) {
    const { line } = priced
    const shown = shownRates(line, standard)
    const plans = plansFor(line, nights, defaultPlan)
    const nightly = plans.map((p) => num(shown.rate(p)))
    // Rates include meals. When they differ by night, the lowest is the base
    // and each night's difference goes in its supplement.
    const base = nightly.length ? Math.min(...nightly) : 0
    const varies = new Set(plans).size > 1
    const blank = plans.every((p) => shown.rate(p) === '')
    return line.unitIds.map((unitId, i) => {
        const count = spreadPersons(line.extraPersons, line.unitIds.length)[i]!
        return {
            unitId: unitId || undefined,
            pricePerNight: blank ? undefined : base,
            totalPrice: blank && priced.extrasTotal === 0 ? undefined : round2(priced.perRoom + count * priced.perPerson),
            mealType: plans[0],
            mealSupplementPerNight: 0,
            mealNights: varies ? plans.map((mealType, n) => ({ mealType, supplement: round2(nightly[n]! - base) })) : undefined,
            extraPerson: {
                count,
                bedRate: count ? num(shown.extraBed) : 0,
                otherRate: count ? num(shown.extraOther) : 0,
                mealRates: {
                    BB: count ? num(shown.extraMeal('BB')) : 0,
                    HB: count ? num(shown.extraMeal('HB')) : 0,
                    FB: count ? num(shown.extraMeal('FB')) : 0,
                },
            },
        }
    })
}

/** Saved rooms back into lines, putting rooms on identical terms together. */
export function linesFromSaved(rooms: SavedRoom[], units: Room[], nights: number): RoomLine[] {
    const lines: { key: string; extraKey: string | null; line: RoomLine }[] = []
    for (const room of rooms) {
        const type = room.unitId ? typeOf(units.find((u) => u._id === room.unitId)) : ''
        const varied = room.mealNights?.length ? room.mealNights : null
        const extra = room.extraPerson?.count ? room.extraPerson : null
        // A price recorded only as a total still has to show up as a rate.
        const price = room.pricePerNight ?? (room.totalPrice && nights > 0 && !extra ? round2(room.totalPrice / nights) : null)
        const rates: ByPlan = {}
        if (varied) {
            // Older bookings could charge the same plan differently by night;
            // the average keeps the total the same.
            for (const plan of new Set(varied.map((n) => n.mealType))) {
                const same = varied.filter((n) => n.mealType === plan)
                rates[plan] = price == null ? '' : String(round2(same.reduce((s, n) => s + price + (n.supplement ?? 0), 0) / same.length))
            }
        } else {
            rates[room.mealType ?? 'RO'] = price == null ? '' : String(round2(price + (room.mealSupplementPerNight ?? 0)))
        }
        const plan = room.mealType ?? 'RO'
        const nightPlans = varied ? varied.map((n) => n.mealType) : null
        const key = JSON.stringify([type, plan, nightPlans, rates])
        const extraKey = extra ? JSON.stringify([extra.bedRate, extra.otherRate, extra.mealRates]) : null

        let entry = lines.find((l) => type !== '' && l.key === key && (!extraKey || !l.extraKey || l.extraKey === extraKey))
        if (!entry) {
            entry = { key, extraKey: null, line: { ...newLine(type, []), plan, nightPlans, rates } }
            lines.push(entry)
        }
        entry.line.unitIds.push(room.unitId ?? '')
        if (extra) {
            entry.extraKey = extraKey
            entry.line.extraPersons += extra.count ?? 0
            entry.line.extraBed = String(extra.bedRate ?? 0)
            entry.line.extraOther = extra.otherRate ? String(extra.otherRate) : ''
            entry.line.extraMeals = { BB: String(extra.mealRates?.BB ?? 0), HB: String(extra.mealRates?.HB ?? 0), FB: String(extra.mealRates?.FB ?? 0) }
        }
    }
    return lines.map((l) => l.line)
}

/** Swaps rooms that are taken on the new dates for free ones of the same type, where there are any. */
export function moveToFreeRooms(lines: RoomLine[], units: Room[], booked: Set<string>): RoomLine[] {
    const used = new Set(lines.flatMap((l) => l.unitIds))
    let changed = false
    const next = lines.map((line) => ({
        ...line,
        unitIds: line.unitIds.map((id) => {
            if (!id || !booked.has(id)) return id
            const free = sortRooms(units).find((u) => u.status === 'Active' && typeOf(u) === line.type && !booked.has(u._id) && !used.has(u._id))
            if (!free) return id
            changed = true
            used.add(free._id)
            return free._id
        }),
    }))
    return changed ? next : lines
}
