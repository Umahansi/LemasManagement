import cron from 'node-cron'
import ical from 'node-ical'
import Property from '../models/property'
import Booking from '../models/Booking'

// Guards against overlapping runs (e.g. the immediate startup sync in index.ts
// racing a cron tick) - without this, two concurrent runs could each fetch the
// same feed and both try to create bookings for the same events.
let isSyncRunning = false

export const syncIcalBookings = async () => {
    if (isSyncRunning) {
        console.log('iCal sync already in progress, skipping this run')
        return
    }
    isSyncRunning = true

    try {
        console.log('Starting iCal sync...')
        const properties = await Property.find({ icalUrl: { $exists: true, $ne: '' } })
        console.log(`Found ${properties.length} properties with iCal URL`)

        for (const property of properties) {
            console.log(`Syncing property: ${property._id}`)
            try {
                const events = await ical.async.fromURL(property.icalUrl!)

                // Some feeds repeat the same reservation as more than one VEVENT
                // block - de-dupe by UID before touching the database.
                const eventsByUid = new Map<string, ical.VEvent>()
                for (const event of Object.values(events)) {
                    if (!event || event.type !== 'VEVENT' || !event.uid) continue
                    eventsByUid.set(event.uid, event as ical.VEvent)
                }

                const seenUids: string[] = []
                for (const event of eventsByUid.values()) {
                    seenUids.push(event.uid)
                    try {
                        // Upsert per UID instead of delete-all-then-recreate, so a
                        // still-current reservation is updated in place rather than
                        // deleted and reinserted (and never duplicated).
                        await Booking.findOneAndUpdate(
                            { propertyId: property._id, source: 'booking.com', icalUid: event.uid },
                            {
                                propertyId: property._id,
                                guestName: 'Booking.com Guest',
                                checkIn: event.start as Date,
                                checkOut: event.end as Date,
                                source: 'booking.com',
                                status: 'confirmed',
                                icalUid: event.uid,
                            },
                            { upsert: true }
                        )
                    } catch (upsertError: any) {
                        // Two processes syncing the same shared database at once (e.g.
                        // a local dev run and the deployed instance) can both try to
                        // insert the same new event - the unique index on
                        // (propertyId, icalUid) turns that race into a duplicate-key
                        // error instead of a duplicate row. The document already
                        // exists at that point, so it's safe to just move on.
                        if (upsertError?.code !== 11000) throw upsertError
                    }
                }

                // Remove local bookings whose event is no longer in the feed (e.g.
                // the guest cancelled) - but only ones that haven't checked out yet.
                // booking.com's feed is a rolling window of current/upcoming
                // reservations, not a full history, so a past stay disappearing from
                // the feed just means it aged out of that window, not that it was
                // cancelled. Deleting on absence alone would wipe completed stays
                // (and their invoice/guest history) on every sync.
                await Booking.deleteMany({
                    propertyId: property._id,
                    source: 'booking.com',
                    icalUid: { $nin: seenUids },
                    checkOut: { $gte: new Date() },
                })
            } catch (error) {
                console.error(`Failed to sync property ${property._id}:`, error)
            }
        }
    } finally {
        isSyncRunning = false
    }
}

export const startIcalSync = () => {
    cron.schedule('0 * * * *', () => {
        console.log('Running iCal sync...')
        syncIcalBookings()
    })
}
