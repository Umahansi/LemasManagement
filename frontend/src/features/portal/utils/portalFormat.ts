import type { OwnerBooking } from '../services/ownerService'

const DAY = 86_400_000

export const startOfDayMs = (d: Date | string) => {
    const x = new Date(d)
    x.setHours(0, 0, 0, 0)
    return x.getTime()
}

export const nightsOf = (b: OwnerBooking) => Math.max(1, Math.round((startOfDayMs(b.checkOut) - startOfDayMs(b.checkIn)) / DAY))

export const isCancelled = (b: OwnerBooking) => (b.status ?? '').toLowerCase() === 'cancelled'

/** Amount in LKR / USD: the recorded figure, else the booking total in its own currency. */
export const amountLKR = (b: OwnerBooking) =>
    b.amountLKR ?? ((b.currency ?? 'LKR') === 'LKR' && b.amountUSD == null ? (b.totalPrice ?? 0) : 0)
export const amountUSD = (b: OwnerBooking) => b.amountUSD ?? (b.currency === 'USD' && b.amountLKR == null ? (b.totalPrice ?? 0) : 0)

export const money = (value: number, currency: 'LKR' | 'USD') =>
    `${currency === 'LKR' ? 'Rs' : 'USD'} ${Math.round(value).toLocaleString()}`

export const shortDate = (d: string | Date) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
export const longDate = (d: string | Date) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

export const sourceLabel = (source?: string) => {
    const s = (source ?? '').toLowerCase()
    if (s.includes('booking')) return 'Booking.com'
    if (s.includes('airbnb')) return 'Airbnb'
    if (s.includes('expedia')) return 'Expedia'
    if (s.includes('agoda')) return 'Agoda'
    return 'Direct'
}
