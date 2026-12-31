// Shared types/helpers for the calendar's stay-overview grid.

export type StayBooking = {
    _id: string
    unitId?: string
    guestName: string
    guestPhone?: string
    guests?: number
    checkIn: string | Date
    checkOut: string | Date
    source?: string
    status?: string
    totalPrice?: number
    fnbSale?: number | null
    currency?: string
}

export const MS_PER_DAY = 86_400_000

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
export const dayIndex = (start: Date, d: Date) => Math.round((startOfDay(d).getTime() - start.getTime()) / MS_PER_DAY)

export const isPending = (b: StayBooking) => (b.status ?? '').toLowerCase() === 'pending'
