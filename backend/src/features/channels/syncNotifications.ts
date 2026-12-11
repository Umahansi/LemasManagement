import { sendPushToAllUsers, sendPushToPropertyOwners } from '../notifications/pushService'
import { ownerSyncChanged } from '../notifications/ownerNotifications'

type NewStay = { bookingId: unknown; checkIn: Date; checkOut: Date }

const fmt = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/**
 * One push per site per sync run, instead of one per booking:
 *   "Expedia: 2 new bookings (8 Dec – 10 Dec, 23 Dec – 25 Dec) · 1 cancelled"
 * Nothing is sent when the run changed nothing. Fire-and-forget.
 */
export function notifySyncChanges(opts: {
    propertyId: unknown
    propertyTitle: string
    siteLabel: string
    created: NewStay[]
    cancelled: number
}): void {
    const { propertyId, propertyTitle, siteLabel, created, cancelled } = opts
    if (created.length === 0 && cancelled === 0) return

    const parts: string[] = []
    if (created.length > 0) {
        const shown = created
            .slice(0, 3)
            .map((s) => `${fmt(s.checkIn)} – ${fmt(s.checkOut)}`)
            .join(', ')
        const more = created.length > 3 ? ` +${created.length - 3} more` : ''
        parts.push(`${created.length} new ${created.length === 1 ? 'booking' : 'bookings'} (${shown}${more})`)
    }
    if (cancelled > 0) parts.push(`${cancelled} cancelled`)

    // A single new stay opens that booking; anything else opens the calendar.
    const only = created.length === 1 && cancelled === 0 ? created[0] : undefined
    const url = only
        ? `/properties/${propertyId}/bookings/${only.bookingId}/edit`
        : `/properties/${propertyId}/calendar`

    sendPushToAllUsers({ title: propertyTitle, body: `${siteLabel}: ${parts.join(' · ')}`, url }).catch((err) =>
        console.error('[push] send failed', err)
    )

    // The owners hear the same news without the plumbing: how their calendar
    // moved, not which channel carried it.
    sendPushToPropertyOwners(propertyId, (modules) => ownerSyncChanged({
        propertyId: String(propertyId),
        propertyTitle,
        created: created.length,
        cancelled,
    }, modules)).catch((err) => console.error('[push] send failed', err))
}
