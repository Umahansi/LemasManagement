import { CalendarX2, Pencil, Plus, RefreshCw, Trash2, Users } from 'lucide-react'
import type { BookingsListState, DisplayBooking } from '../hooks/useBookingsList'
import { avatarColor, confirmAndDelete, initialsOf, nameFromEmail } from '../utils/bookingFormat'

const STATUS_STYLES: Record<string, string> = {
    Confirmed: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400',
    Pending: 'bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400',
    Cancelled: 'bg-red-600 text-white ring-red-600',
}

export function StatusBadge({ status }: { status: string }) {
    const style = STATUS_STYLES[status] ?? 'bg-muted text-muted-foreground ring-border'
    return (
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${style}`}>
            <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
            {status || 'Unknown'}
        </span>
    )
}

export function AddedByAvatar({ booking }: { booking: DisplayBooking }) {
    const synced = !booking.createdBy && booking.source && booking.source !== 'Manual'
    if (!booking.createdBy && !synced) {
        return <span className="text-sm text-muted-foreground">-</span>
    }
    const label = booking.createdBy ? nameFromEmail(booking.createdBy) : `Synced from ${booking.source}`
    return (
        <span className="group relative inline-flex" aria-label={`Added by ${label}`}>
            <span
                className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold ${
                    booking.createdBy ? avatarColor(booking.createdBy) : 'bg-muted text-muted-foreground'
                }`}
            >
                {booking.createdBy ? initialsOf(label) : <RefreshCw className="h-3.5 w-3.5" />}
            </span>
            <span
                role="tooltip"
                className="pointer-events-none absolute right-0 top-full z-20 mt-1.5 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-xs font-medium text-background opacity-0 shadow-md transition-opacity group-hover:opacity-100"
            >
                {label}
            </span>
        </span>
    )
}

export function CreatedAt({ ms }: { ms: number }) {
    if (!ms) return <span className="text-sm text-muted-foreground">-</span>
    const d = new Date(ms)
    return (
        <>
            <div className="text-sm text-foreground">
                {d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
            </div>
            <div className="text-xs text-muted-foreground">
                {d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
            </div>
        </>
    )
}

export function RowActions({ booking, onEdit, onDelete }: { booking: DisplayBooking; onEdit: (booking: DisplayBooking) => void; onDelete: BookingsListState['handleDelete'] }) {
    return (
        <div className="flex items-center justify-end gap-1">
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation()
                    onEdit(booking)
                }}
                aria-label={`Edit booking for ${booking.guestName}`}
                title="Edit"
                className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
                <Pencil className="h-4 w-4" />
            </button>
            {/* Already-cancelled bookings stay on record, so there's nothing left to remove. */}
            {booking.status !== 'Cancelled' && <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation()
                    void confirmAndDelete(booking, onDelete)
                }}
                aria-label={`Cancel booking for ${booking.guestName}`}
                title="Cancel booking"
                className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
            >
                <Trash2 className="h-4 w-4" />
            </button>}
        </div>
    )
}

export function GuestMeta({ booking }: { booking: DisplayBooking }) {
    const units = booking.groupBookingIds?.length ?? 1
    const parts: string[] = []
    if (booking.guests) parts.push(`${booking.guests} ${booking.guests === 1 ? 'guest' : 'guests'}`)
    if (units > 1) parts.push(`${units} units`)
    if (booking.guestPhone) parts.push(booking.guestPhone)
    if (parts.length === 0) return null
    return (
        <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
            <Users className="h-3 w-3 shrink-0" />
            <span className="truncate">{parts.join(' · ')}</span>
        </div>
    )
}

export function SkeletonRows() {
    return (
        <div className="divide-y divide-border" aria-busy="true" aria-label="Loading bookings">
            {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex items-center gap-6 px-5 py-4">
                    <div className="h-4 w-40 animate-pulse rounded bg-muted" />
                    <div className="h-4 w-32 animate-pulse rounded bg-muted" />
                    <div className="hidden h-4 w-20 animate-pulse rounded bg-muted sm:block" />
                    <div className="ml-auto h-5 w-20 animate-pulse rounded-full bg-muted" />
                </div>
            ))}
        </div>
    )
}

// Without onNewBooking (read-only client view) the "Add first booking" button is hidden.
export function EmptyState({ filtered, onClear, onNewBooking }: { filtered: boolean; onClear: () => void; onNewBooking?: () => void }) {
    return (
        <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                <CalendarX2 className="h-6 w-6 text-muted-foreground" />
            </div>
            <h2 className="text-base font-semibold text-foreground">
                {filtered ? 'No bookings match your filters' : 'No bookings yet'}
            </h2>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                {filtered
                    ? 'Try a different search term, status or source.'
                    : 'Bookings you add, or that sync in from Booking.com and Airbnb, will appear here.'}
            </p>
            {(filtered || onNewBooking) && <button
                type="button"
                onClick={filtered ? onClear : onNewBooking}
                className={`mt-5 inline-flex h-10 items-center gap-2 rounded-md px-4 text-sm font-semibold transition-colors ${
                    filtered
                        ? 'border border-border bg-card text-foreground hover:bg-muted'
                        : 'bg-primary text-primary-foreground hover:bg-primary/90'
                }`}
            >
                {filtered ? 'Clear filters' : (<><Plus className="h-4 w-4" /> Add first booking</>)}
            </button>}
        </div>
    )
}
