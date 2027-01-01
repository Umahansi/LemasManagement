import { bookingTotal } from '../../bookings/utils/bookingTotal'
// Guest directory derived from bookings - shared by the Guest Details page,
// the booking form's name suggestions and the calendar's quick-booking popup.

export type GuestSourceBooking = {
    _id: string
    propertyId: string
    guestName: string
    guestEmail?: string
    guestPhone?: string
    guestCountry?: string
    checkIn: string
    checkOut: string
    source?: string
    status?: string
    totalPrice?: number
    fnbSale?: number | null
    currency?: string
    groupId?: string
}

export type GuestRow = {
    key: string
    name: string
    phone?: string
    email?: string
    country?: string
    // Separate stays = reservations starting on different dates. Several
    // rooms booked for the same dates are one stay, not a repeat visit.
    stays: number
    nights: number
    lastCheckIn: Date
    lastCheckOut: Date
    nextCheckIn?: Date
    source?: string
    spent: Record<string, number>
    latestBookingId: string
    latestPropertyId: string
}

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
const nightsOf = (b: GuestSourceBooking) =>
    Math.max(0, Math.round((dayStart(new Date(b.checkOut)) - dayStart(new Date(b.checkIn))) / 86_400_000))

// OTA placeholders ("Booking.com Guest") carry no real identity - never merge them.
export const isPlaceholderName = (name: string) =>
    /^(booking\.com|airbnb|expedia|agoda)\b.*guest$|^guest$|^reserved$/i.test(name.trim())

// "Mr. Dimuth " / "dimuth" -> "dimuth": titles, dots, case and spacing ignored.
export const normalizeName = (name: string) =>
    name
        .toLowerCase()
        .replace(/\./g, ' ')
        .replace(/\b(mr|mrs|ms|miss|dr|prof|rev)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()

const digitsOf = (phone?: string) => (phone ?? '').replace(/\D/g, '')

/**
 * One row per guest. Bookings belong to the same guest when the names match
 * and their phone / email don't contradict each other - a shared phone number
 * alone (e.g. a travel agent's) never merges two different people. Cancelled
 * bookings are ignored.
 */
export function guestsFromBookings(bookings: GuestSourceBooking[]): GuestRow[] {
    const today = dayStart(new Date())
    type Entry = GuestRow & { stayDays: Map<number, number>; phones: Set<string>; emails: Set<string> }
    const byName = new Map<string, Entry[]>()
    const all: Entry[] = []

    const sorted = [...bookings]
        .filter((b) => (b.status ?? '').toLowerCase() !== 'cancelled')
        .sort((a, b) => new Date(b.checkIn).getTime() - new Date(a.checkIn).getTime())

    for (const b of sorted) {
        const name = (b.guestName ?? '').trim()
        const norm = isPlaceholderName(name) ? `#${b._id}` : normalizeName(name) || `#${b._id}`
        const phone = digitsOf(b.guestPhone)
        const email = b.guestEmail?.trim().toLowerCase() ?? ''
        const checkIn = new Date(b.checkIn)
        const checkOut = new Date(b.checkOut)
        const inDay = dayStart(checkIn)
        const amount = bookingTotal(b) ?? 0
        const currency = b.currency ?? 'LKR'

        // Same name, and no conflicting contact details -> same guest.
        const candidates = byName.get(norm) ?? []
        let g = candidates.find(
            (c) =>
                (!phone || c.phones.size === 0 || c.phones.has(phone)) &&
                (!email || c.emails.size === 0 || c.emails.has(email))
        )
        if (!g) {
            g = {
                key: `${norm}|${phone || email || all.length}`,
                name,
                phone: b.guestPhone || undefined,
                email: b.guestEmail || undefined,
                country: b.guestCountry || undefined,
                stays: 0,
                nights: 0,
                lastCheckIn: checkIn,
                lastCheckOut: checkOut,
                source: b.source,
                spent: {},
                latestBookingId: b._id,
                latestPropertyId: b.propertyId,
                stayDays: new Map(),
                phones: new Set(),
                emails: new Set(),
            }
            candidates.push(g)
            byName.set(norm, candidates)
            all.push(g)
        } else {
            g.phone ??= b.guestPhone || undefined
            g.email ??= b.guestEmail || undefined
            g.country ??= b.guestCountry || undefined
        }

        if (phone) g.phones.add(phone)
        if (email) g.emails.add(email)

        // Same check-in date = same stay (e.g. two rooms at once).
        g.stayDays.set(inDay, Math.max(g.stayDays.get(inDay) ?? 0, nightsOf(b)))
        if (inDay >= today && (!g.nextCheckIn || checkIn < g.nextCheckIn)) g.nextCheckIn = checkIn
        if (amount) g.spent[currency] = (g.spent[currency] ?? 0) + amount
    }

    return all.map((e) => ({
        key: e.key,
        name: e.name,
        phone: e.phone,
        email: e.email,
        country: e.country,
        lastCheckIn: e.lastCheckIn,
        lastCheckOut: e.lastCheckOut,
        nextCheckIn: e.nextCheckIn,
        source: e.source,
        spent: e.spent,
        latestBookingId: e.latestBookingId,
        latestPropertyId: e.latestPropertyId,
        stays: e.stayDays.size,
        nights: [...e.stayDays.values()].reduce((a, n) => a + n, 0),
    }))
}

/** Previous guests whose name, phone or email matches what's being typed. */
export function findGuests(guests: GuestRow[], query: string, limit = 6): GuestRow[] {
    const q = query.trim().toLowerCase()
    if (q.length < 2) return []
    const digits = q.replace(/\D/g, '')
    return guests
        .filter((g) => !isPlaceholderName(g.name))
        .map((g) => {
            const name = g.name.toLowerCase()
            let score = 0
            if (name.startsWith(q)) score = 3
            else if (name.split(/\s+/).some((part) => part.startsWith(q))) score = 2
            else if (name.includes(q)) score = 1
            else if (digits.length >= 4 && (g.phone ?? '').replace(/\D/g, '').includes(digits)) score = 1
            else if (g.email?.toLowerCase().includes(q)) score = 1
            return { g, score }
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || b.g.stays - a.g.stays || b.g.lastCheckIn.getTime() - a.g.lastCheckIn.getTime())
        .slice(0, limit)
        .map((x) => x.g)
}
