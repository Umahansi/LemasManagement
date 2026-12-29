import cron from 'node-cron'
import ical from 'node-ical'
import type { Types } from 'mongoose'
import Property from './property'
import Unit from './Unit'
import Booking from '../bookings/Booking'
import { findAvailableUnit } from './availability'
import { notifySyncChanges } from '../channels/syncNotifications'
import { recordChannelStatus } from '../channels/ChannelConnection'
import { DAY_MS, roundToDay, todayUtc } from '../channels/calendarDays'
import { onSyncedBookingChanged, onSyncedBookingRemoved } from '../nestiz/nestizBookingHooks'
import { isChannelManagedByNestiz } from '../nestiz/nestizChannels'
import { systemActor } from '../audit/audit'
import { auditBookingCancelled, auditBookingCreated, auditBookingUpdated } from '../audit/bookingAudit'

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

// Booking.com's calendar only runs ~18 months ahead, and it exports the far
// edge of that window as a "CLOSED - Not available" VEVENT with a fresh UID
// every single day. To this sync that edge day looked like a brand new
// reservation (new UID -> create), while yesterday's edge day vanished from
// the feed and was pruned by the cleanup pass - so the same phantom stay was
// created, notified and deleted once a day, forever.
//
// Those blocks can't be filtered by SUMMARY: Booking.com marks genuine
// reservations "CLOSED - Not available" as well (it never discloses guest
// names), which is why everything synced from it is named "Booking.com
// Guest". The horizon is the usable signal instead - measured against the
// live feed the phantom blocks sit ~18 months out, so a year leaves roughly
// six months of margin beneath them while still covering anything realistically
// booked. Raise it if this ever takes reservations further ahead than that:
// an event past the horizon is ignored outright, so a real booking beyond it
// would not be synced and those dates would still look free here.
const SYNC_HORIZON_MS = 365 * 24 * 60 * 60 * 1000

const isBeyondHorizon = (checkIn: Date) => checkIn.getTime() - Date.now() > SYNC_HORIZON_MS

/**
 * Longer than this and it is a closed run, not somebody's holiday.
 *
 * Booking.com marks genuine reservations "CLOSED - Not available" exactly as
 * it marks blocked dates, so the summary cannot tell them apart. The length
 * can: a guest does not book a bungalow for three months, and Nestiz itself
 * refuses a booking over 90 nights, so anything longer could never be
 * mirrored anyway.
 *
 * This is what let a 31-night "CLOSED" block through on 2 December 2026 and
 * put the Bungalow's whole December into Lemas as a reservation.
 */
const MAX_PLAUSIBLE_STAY_NIGHTS = 90

const nightsBetween = (checkIn: Date, checkOut: Date) =>
    Math.round((checkOut.getTime() - checkIn.getTime()) / DAY_MS)

export const isImplausiblyLongStay = (checkIn: Date, checkOut: Date) =>
    nightsBetween(checkIn, checkOut) > MAX_PLAUSIBLE_STAY_NIGHTS

/**
 * True when every night of this Booking.com event is already booked in Lemas
 * from another source - i.e. it's a date Booking.com closed because of another
 * calendar (our own export, or an Airbnb/Expedia calendar it imports), not a
 * Booking.com reservation. Checked night by night: Booking.com often closes
 * only part of another stay (e.g. the first night of a 1-3 Jan Airbnb stay),
 * which a whole-stay date comparison misses. A real Booking.com reservation
 * can't sit entirely on nights already booked elsewhere without being a
 * double booking, so skipping in that case never hides a genuine new stay.
 */
async function isLikelySelfReflectedBooking(
    propertyId: Types.ObjectId,
    unitId: Types.ObjectId | null,
    checkIn: Date,
    checkOut: Date
): Promise<boolean> {
    const others = await Booking.find({
        propertyId,
        source: { $ne: 'booking.com' },
        status: { $not: /^cancelled$/i },
        checkIn: { $lt: checkOut },
        checkOut: { $gt: checkIn },
        // A room's own feed is only covered by that room's bookings (or ones
        // with no room assigned); the legacy property-wide feed by any.
        ...(unitId ? { $or: [{ unitId }, { unitId: null }, { unitId: { $exists: false } }] } : {}),
    }).select('checkIn checkOut').lean()
    if (others.length === 0) return false

    // On a feed that belongs to ONE room, a genuine new reservation cannot
    // overlap a stay that room already has - that would be a double booking,
    // which Booking.com does not make. So any overlap at all means this event
    // is a closed date rather than a reservation.
    //
    // The whole-stay rule below is kept for the legacy property-level feed,
    // where an overlap is perfectly normal: a different room was sold.
    //
    // Without this, a 31-night "CLOSED" block straddling two real stays was
    // imported as the gaps around them, which is exactly what happened to the
    // Bungalow on 2 December 2026.
    if (unitId) return true

    for (let night = checkIn.getTime(); night < checkOut.getTime(); night += DAY_MS) {
        const covered = others.some(
            (b) => roundToDay(b.checkIn as Date).getTime() <= night && roundToDay(b.checkOut as Date).getTime() > night
        )
        if (!covered) return false
    }
    return true
}

type FeedScope = {
    url: string
    propertyId: Types.ObjectId
    propertyTitle: string
    // A specific unit's own Booking.com feed already tells us which unit sold
    // the reservation - no guessing needed. Null means the legacy
    // property-wide feed, which never identifies a unit up front (falls back
    // to findAvailableUnit, same as before per-unit feeds existed).
    unitId: Types.ObjectId | null
    label: string
}

type FeedSyncResult = {
    unitId: Types.ObjectId | null
    propertyId: Types.ObjectId
    seenUids: string[]
    // Every uid in the feed, including events skipped as not a real stay.
    allUids: string[]
    // Whether the feed returned any VEVENT at all, as opposed to seenUids,
    // which only counts the ones worth keeping as bookings. The cleanup pass
    // needs to tell "the feed is genuinely empty / all junk" (safe to prune)
    // apart from "the fetch or parse came back with nothing" (never prune, or
    // a transient failure would wipe every live booking.com booking).
    hadEvents: boolean
    created: number
    updated: number
}

/**
 * Syncs one iCal feed's events into Bookings, but does NOT delete stale ones -
 * that happens in a second pass across all of a property's feeds (see
 * syncIcalBookings) so one unit's cleanup can never race another unit's (or
 * the legacy property-level feed's) create/update step within the same run.
 */
async function syncOneFeed({ url, propertyId, propertyTitle, unitId, label }: FeedScope): Promise<FeedSyncResult> {
    console.log(`[iCal Sync] Fetching ${label}...`)
    let created = 0
    let updated = 0
    const seenUids: string[] = []
    const newStays: { bookingId: unknown; checkIn: Date; checkOut: Date }[] = []

    const events = await ical.async.fromURL(url)

    // Some feeds repeat the same reservation as more than one VEVENT block -
    // de-dupe by UID before touching the database.
    const eventsByUid = new Map<string, ical.VEvent>()
    for (const event of Object.values(events)) {
        if (!event || event.type !== 'VEVENT' || !event.uid) continue
        eventsByUid.set(event.uid, event as ical.VEvent)
    }

    // Booking.com closes everything past the end of its bookable window as one
    // long "CLOSED - Not available" event at the end of the feed - that's the
    // window edge, not a reservation (it was creating a months-long phantom
    // "Booking.com Guest", which then closed those months on other sites).
    const lastEnd = Math.max(0, ...[...eventsByUid.values()].map((e) => (e.end ? roundToDay(e.end as Date).getTime() : 0)))
    const isWindowEdge = (checkIn: Date, checkOut: Date) =>
        checkOut.getTime() === lastEnd &&
        (checkOut.getTime() - checkIn.getTime()) / DAY_MS >= 7 &&
        checkIn.getTime() - todayUtc() > 180 * DAY_MS

    for (const event of eventsByUid.values()) {
        try {
            // Calendar days (UTC midnight), whatever timezone this server runs in.
            const checkIn = roundToDay(event.start as Date)
            const checkOut = roundToDay(event.end as Date)
            if (checkOut <= checkIn) continue

            // Deliberately before seenUids.push: leaving these uids out means
            // the cleanup pass treats any already-stored phantom booking as
            // stale and removes it, so the ones synced before this guard
            // existed clear themselves out on the next run.
            if (isBeyondHorizon(checkIn)) {
                console.log(`[iCal Sync]   ${label}: ignoring event ${event.uid} - check-in ${checkIn.toDateString()} is past the sync horizon, treating it as a calendar-window block rather than a reservation`)
                continue
            }

            // Before seenUids.push, like the guards around it: leaving the
            // uid out means the cleanup pass removes any copy a previous
            // version of this sync already stored.
            if (isImplausiblyLongStay(checkIn, checkOut)) {
                console.log(`[iCal Sync]   ${label}: ignoring event ${event.uid} - ${nightsBetween(checkIn, checkOut)} nights is a closed run, not a reservation`)
                continue
            }

            if (isWindowEdge(checkIn, checkOut)) {
                console.log(`[iCal Sync]   ${label}: ignoring event ${event.uid} - closed run at the end of Booking.com's bookable window, not a reservation`)
                continue
            }

            // Before seenUids.push: a reflected event isn't Booking.com's own
            // stay, so any copy already stored by an older version of this
            // sync is left out of "seen" and removed by the cleanup pass.
            if (await isLikelySelfReflectedBooking(propertyId, unitId, checkIn, checkOut)) {
                console.log(`[iCal Sync]   ${label}: skipping event ${event.uid} - every night is already booked from another source, likely a reflected block`)
                continue
            }

            seenUids.push(event.uid)

            // Looked up by {propertyId, source, icalUid} only - NOT scoped by
            // unitId. The unique index backing this data is {propertyId,
            // icalUid}, not {propertyId, unitId, icalUid}: a booking synced
            // before this unit had its own feed (or synced via the legacy
            // property-level fallback with a guessed/unset unitId) still
            // needs to be found here so it's updated in place rather than
            // colliding with a duplicate-key error on create.
            const existingBooking = await Booking.findOne({
                propertyId,
                source: 'booking.com',
                icalUid: event.uid,
            })

            // Cancelled in Lemas while Booking.com still lists it: stays cancelled.
            if (existingBooking && /^cancelled$/i.test(existingBooking.status ?? '')) continue

            if (existingBooking) {
                const before = existingBooking.toObject()
                existingBooking.checkIn = checkIn
                existingBooking.checkOut = checkOut
                // Opportunistically attach the now-confident unit assignment
                // (a per-unit feed always knows the answer) if this booking
                // doesn't already belong to a different unit.
                if (unitId && (!existingBooking.unitId || String(existingBooking.unitId) === String(unitId))) {
                    existingBooking.unitId = unitId
                }
                await existingBooking.save()
                // Logs nothing when the feed only repeated what Lemas has.
                auditBookingUpdated(systemActor('Booking.com calendar feed'), before, existingBooking, 'changed in the Booking.com calendar feed')
                // Only reaches Nestiz while Booking.com is still on iCal for
                // this room type; once connected there, planOutbound declines.
                await onSyncedBookingChanged(existingBooking._id)
                updated++
            } else {
                // A per-unit feed already knows which unit sold it. Only the
                // legacy property-level feed (unitId === null) needs to guess
                // via findAvailableUnit, same as before per-unit feeds existed.
                const resolvedUnitId = unitId ?? (await findAvailableUnit(propertyId, checkIn, checkOut))?._id ?? null
                const newBooking = await Booking.create({
                    propertyId,
                    unitId: resolvedUnitId,
                    guestName: 'Booking.com Guest',
                    checkIn,
                    checkOut,
                    source: 'booking.com',
                    status: 'confirmed',
                    icalUid: event.uid,
                })
                created++
                auditBookingCreated(systemActor('Booking.com calendar feed'), [newBooking], { why: 'new stay in the Booking.com calendar feed' })
                await onSyncedBookingChanged(newBooking._id)
                // Collected and sent as one combined message per feed below.
                newStays.push({ bookingId: newBooking._id, checkIn, checkOut })
            }
        } catch (upsertError: any) {
            // Two processes syncing the same shared database at once (e.g. a
            // local dev run and the deployed instance) can both try to insert
            // the same new event - the unique index on (propertyId, icalUid)
            // turns that race into a duplicate-key error instead of a
            // duplicate row. The document already exists at that point, so
            // it's safe to just move on.
            if (upsertError?.code !== 11000) throw upsertError
        }
    }

    notifySyncChanges({ propertyId, propertyTitle, siteLabel: 'Booking.com', created: newStays, cancelled: 0 })

    // Status for the Sync calendars page only - doesn't affect the sync.
    await recordChannelStatus(propertyId, unitId, 'booking.com', { ok: true, eventCount: seenUids.length })

    return { unitId, propertyId, seenUids, allUids: [...eventsByUid.keys()], hadEvents: eventsByUid.size > 0, created, updated }
}

export const syncIcalBookings = async () => {
    if (isSyncRunning) {
        console.log('iCal sync already in progress, skipping this run')
        return
    }
    isSyncRunning = true

    try {
        console.log('Starting iCal sync...')
        const properties = await Property.find()

        for (const property of properties) {
            // Once Nestiz manages Booking.com for this property, its
            // reservations arrive through Nestiz and this feed must stand
            // down. Two importers would create the same stay twice, and two
            // writers on one calendar flap against each other.
            if (await isChannelManagedByNestiz(property._id, 'booking.com')) {
                console.log(`[iCal Sync] ${property.title}: skipped - Nestiz manages Booking.com for it`)
                continue
            }

            const unitsWithFeed = await Unit.find({ propertyId: property._id, icalUrl: { $exists: true, $ne: '' } })

            // Phase 1: sync every feed for this property (per-unit feeds if any
            // exist, else the legacy property-level feed as a fallback).
            const results: FeedSyncResult[] = []

            if (unitsWithFeed.length > 0) {
                for (const unit of unitsWithFeed) {
                    try {
                        const result = await syncOneFeed({
                            url: unit.icalUrl!,
                            propertyId: property._id,
                            propertyTitle: property.title,
                            unitId: unit._id,
                            label: `unit "${unit.name}" of property ${property._id}`,
                        })
                        results.push(result)
                    } catch (error) {
                        console.error(`Failed to sync unit "${unit.name}" (${unit._id}) of property ${property._id}:`, error)
                        await recordChannelStatus(property._id, unit._id, 'booking.com', { ok: false, error: (error as Error)?.message ?? 'Could not read this calendar link' })
                    }
                }
            } else if (property.icalUrl) {
                // Backward compatible: properties that haven't set up any
                // per-unit feeds keep syncing through their single
                // property-level feed exactly as before.
                try {
                    const result = await syncOneFeed({
                        url: property.icalUrl,
                        propertyId: property._id,
                        propertyTitle: property.title,
                        unitId: null,
                        label: `property ${property._id} (legacy property-level feed)`,
                    })
                    results.push(result)
                } catch (error) {
                    console.error(`Failed to sync property ${property._id}:`, error)
                    await recordChannelStatus(property._id, null, 'booking.com', { ok: false, error: (error as Error)?.message ?? 'Could not read this calendar link' })
                }
            } else {
                continue
            }

            // Phase 2: cleanup, only after every feed for this property has
            // synced - so one unit's cleanup can't delete a booking that a
            // later-processed unit or the legacy feed was about to claim.
            for (const result of results) {
                const label = result.unitId
                    ? `unit ${result.unitId} of property ${result.propertyId}`
                    : `property ${result.propertyId} (legacy property-level feed)`

                // node-ical resolves with zero events just as readily for a
                // blank or transient response as for a calendar that really
                // has nothing on it, and the filter below is `$nin: seenUids`
                // - against an empty feed that matches (and deletes) every
                // live booking.com booking in scope rather than none. A real
                // cancellation can safely wait for the next good fetch.
                if (!result.hadEvents) {
                    console.log(`[iCal Sync] ${label}: ${result.created} created, ${result.updated} updated, cleanup skipped (feed returned no events - treating as a failed fetch, not an empty calendar)`)
                    continue
                }

                const deleteQuery: Record<string, unknown> = {
                    propertyId: result.propertyId,
                    source: 'booking.com',
                    icalUid: { $type: 'string', $nin: result.seenUids },
                    // booking.com's feed is a rolling window of
                    // current/upcoming reservations, not a full history, so a
                    // past stay disappearing from the feed just means it aged
                    // out of that window, not that it was cancelled.
                    checkOut: { $gte: new Date() },
                }
                if (result.unitId) {
                    // Scoped to this exact unit - can only ever prune bookings
                    // this unit's own feed already owns.
                    deleteQuery.unitId = result.unitId
                }
                // Read first: once a row is deleted so is its nestizBookingId,
                // and the nights could never be released.
                const stale = await Booking.find(deleteQuery).lean()
                const inFeed = new Set(result.allUids)
                let removed = 0
                let cancelled = 0
                for (const b of stale) {
                    const wasCancelled = /^cancel/i.test(b.status ?? '')
                    if (!wasCancelled && inFeed.has(b.icalUid as string)) {
                        // Still in the feed but skipped above (a reflected block
                        // or the window edge): never a real Booking.com stay.
                        await Booking.deleteOne({ _id: b._id })
                        removed++
                        auditBookingCancelled(systemActor('Booking.com calendar feed'), b, { why: 'deleted - a blocked date, not a real stay' })
                    } else if (!inFeed.has(b.icalUid as string)) {
                        // Gone from the feed: cancelled on Booking.com. Kept as a
                        // Cancelled record, no longer tied to the feed.
                        await Booking.updateOne({ _id: b._id }, {
                            $set: wasCancelled ? { status: 'Cancelled' } : { status: 'Cancelled', cancelledAt: new Date() },
                            $unset: { icalUid: 1 },
                        })
                        if (!wasCancelled) {
                            cancelled++
                            auditBookingCancelled(systemActor('Booking.com calendar feed'), b, { why: 'no longer in the Booking.com calendar feed' })
                        }
                    }
                    if (!wasCancelled && b.nestizBookingId) await onSyncedBookingRemoved(b as any)
                }

                console.log(`[iCal Sync] ${label}: ${result.created} created, ${result.updated} updated, ${removed} removed, ${cancelled} cancelled`)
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
