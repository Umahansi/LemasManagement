import cron from 'node-cron'
import ical from 'node-ical'
import type { Types } from 'mongoose'
import Property from '../models/property'
import Booking from '../models/Booking'
import { findAvailableUnit } from '../utils/availability'

// Guards against overlapping runs (e.g. the immediate startup sync in index.ts
// racing a cron tick) - without this, two concurrent runs could each fetch the
// same feed and both try to create bookings for the same events.
let isSyncRunning = false

// If we export our own (non-booking.com) bookings to Booking.com's calendar
// sync (see utils/icalExport.ts) so it blocks those dates, Booking.com will
// very likely reflect that block back into its own exported feed - which we
// pull from right here. Without this guard, that would come back around as a
// brand new "Booking.com Guest" booking duplicating an existing manual one.
// Booking.com assigns its own UID to the reflected block, so we can't match
// by UID - matching by date range is the only signal available. A day of
// slack absorbs timezone-of-day differences between how we store a date and
// how Booking.com re-encodes an imported all-day block.
const DATE_MATCH_TOLERANCE_MS = 24 * 60 * 60 * 1000

async function isLikelySelfReflectedBooking(propertyId: Types.ObjectId, checkIn: Date, checkOut: Date): Promise<boolean> {
    const existing = await Booking.findOne({
        propertyId,
        source: { $ne: 'booking.com' },
        checkIn: {
            $gte: new Date(checkIn.getTime() - DATE_MATCH_TOLERANCE_MS),
            $lte: new Date(checkIn.getTime() + DATE_MATCH_TOLERANCE_MS),
        },
        checkOut: {
            $gte: new Date(checkOut.getTime() - DATE_MATCH_TOLERANCE_MS),
            $lte: new Date(checkOut.getTime() + DATE_MATCH_TOLERANCE_MS),
        },
    })
    return !!existing
}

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
                        const checkIn = event.start as Date
                        const checkOut = event.end as Date

                        if (await isLikelySelfReflectedBooking(property._id, checkIn, checkOut)) {
                            console.log(`Skipping event ${event.uid} - matches an existing non-booking.com booking for these dates, likely our own export reflected back`)
                            continue
                        }

                        // Upsert per UID instead of delete-all-then-recreate, so a
                        // still-current reservation is updated in place rather than
                        // deleted and reinserted (and never duplicated).
                        const existingBooking = await Booking.findOne({
                            propertyId: property._id,
                            source: 'booking.com',
                            icalUid: event.uid,
                        })

                        if (existingBooking) {
                            // Already assigned a unit when first synced - leave it as
                            // is, only refresh the dates in case the feed changed them.
                            existingBooking.checkIn = checkIn
                            existingBooking.checkOut = checkOut
                            await existingBooking.save()
                        } else {
                            // Booking.com's feed never tells us which physical unit it
                            // sold - assign whichever unit is actually free for these
                            // dates. If none is free (an oversell edge case), still
                            // create the booking without a unit; Booking.com already
                            // sold it, so reality wins over our own bookkeeping.
                            const unit = await findAvailableUnit(property._id, checkIn, checkOut)
                            await Booking.create({
                                propertyId: property._id,
                                unitId: unit?._id ?? null,
                                guestName: 'Booking.com Guest',
                                checkIn,
                                checkOut,
                                source: 'booking.com',
                                status: 'confirmed',
                                icalUid: event.uid,
                            })
                        }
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
