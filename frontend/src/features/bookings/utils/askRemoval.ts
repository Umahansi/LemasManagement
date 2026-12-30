import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import RemovePlatformBookingDialog from '../components/RemovePlatformBookingDialog'
import BulkCancelDialog, { type BulkAnswer } from '../components/BulkCancelDialog'
import { cancelQuestion, isTypedPlatformBooking } from './bookingSource'

/**
 * cancelled: an ordinary booking, cancelled here.
 * platform-cancelled: typed in by staff, and really cancelled on the platform.
 * entry-removed: typed in by staff, removed here only. Not a cancellation.
 */
export type RemovalReason = 'cancelled' | 'platform-cancelled' | 'entry-removed'

/** Confirms removing a booking. Null means keep it. */
export function askRemoval(
    what: string,
    rooms: number,
    booking: { source: string; createdBy?: string; icalUid?: string }
): Promise<RemovalReason | null> {
    if (!isTypedPlatformBooking(booking)) {
        return Promise.resolve(window.confirm(cancelQuestion(what, rooms)) ? 'cancelled' : null)
    }
    return new Promise((resolve) => {
        const host = document.body.appendChild(document.createElement('div'))
        const root = createRoot(host)
        const onAnswer = (reason: RemovalReason | null) => {
            root.unmount()
            host.remove()
            resolve(reason)
        }
        root.render(createElement(RemovePlatformBookingDialog, { what, rooms, source: booking.source, onAnswer }))
    })
}

/** Confirms cancelling several bookings at once. Null means keep them all. */
export function askBulkRemoval(
    bookings: { _id: string; guestName: string; checkIn: string; source: string; createdBy?: string; icalUid?: string; groupBookingIds?: string[] }[]
): Promise<BulkAnswer | null> {
    const rows = bookings.map((b) => ({
        _id: b._id, guestName: b.guestName, checkIn: b.checkIn, source: b.source,
        rooms: b.groupBookingIds?.length ?? 1, typed: isTypedPlatformBooking(b),
    }))
    return new Promise((resolve) => {
        const host = document.body.appendChild(document.createElement('div'))
        const root = createRoot(host)
        const onAnswer = (answer: BulkAnswer | null) => {
            root.unmount()
            host.remove()
            resolve(answer)
        }
        root.render(createElement(BulkCancelDialog, { rows, onAnswer }))
    })
}
