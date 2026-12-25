import type { BookingsListState, DisplayBooking } from '../hooks/useBookingsList'

export const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

export const formatDate = (value: string, withYear: boolean) =>
    new Date(value).toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        ...(withYear ? { year: 'numeric' } : {}),
    })

export function stayInfo(checkIn: string, checkOut: string, status?: string) {
    const inDay = dayStart(new Date(checkIn))
    const outDay = dayStart(new Date(checkOut))
    const today = dayStart(new Date())
    const nights = Math.max(0, Math.round((outDay - inDay) / 86_400_000))

    let label: string | null = null
    let tone = 'text-muted-foreground'
    if (status === 'Cancelled') {
        // No "Arrives today" / "In house" for a stay that isn't happening.
    } else if (inDay === today) {
        label = 'Arrives today'
        tone = 'text-sky-700 dark:text-sky-400'
    } else if (outDay === today) {
        label = 'Leaves today'
        tone = 'text-violet-700 dark:text-violet-400'
    } else if (inDay < today && outDay > today) {
        label = 'In house'
        tone = 'text-emerald-700 dark:text-emerald-400'
    } else if (inDay > today && inDay - today <= 7 * 86_400_000) {
        const days = Math.round((inDay - today) / 86_400_000)
        label = days === 1 ? 'Tomorrow' : `In ${days} days`
    }

    const sameYear = new Date(checkIn).getFullYear() === new Date(checkOut).getFullYear()
    const range = `${formatDate(checkIn, !sameYear)} – ${formatDate(checkOut, true)}`
    return { nights, label, tone, range }
}

export const formatMoney = (amount?: number, currency?: string) => {
    if (amount == null) return null
    return `${currency ?? ''} ${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}`.trim()
}

// createdBy is a staff email, e.g. "neluketiyage.aruna@..." -> "Neluketiyage Aruna".

export const nameFromEmail = (email: string) =>
    email
        .split('@')[0]
        .split(/[._-]+/)
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
        .join(' ')

export const initialsOf = (name: string) => {
    const parts = name.split(' ').filter(Boolean)
    if (parts.length === 0) return '?'
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

// Stable per-person colour so the same staff member is recognisable at a glance.

export const AVATAR_COLORS = [
    'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300',
    'bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-300',
    'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300',
    'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
    'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300',
    'bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-300',
]

export const avatarColor = (key: string) => {
    let hash = 0
    for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) | 0
    return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length]
}

export function confirmAndDelete(booking: DisplayBooking, onDelete: BookingsListState['handleDelete']) {
    const units = booking.groupBookingIds?.length ?? 1
    const message =
        units > 1
            ? `Cancel ${booking.guestName}'s booking? It covers ${units} units - all will be cancelled and leave the calendar. It stays in Bookings, marked Cancelled.`
            : `Cancel ${booking.guestName}'s booking? It leaves the calendar but stays in Bookings, marked Cancelled.`
    if (!window.confirm(message)) return
    onDelete(booking.groupBookingIds ?? booking._id)
}
