import cron from 'node-cron'
import ical from 'node-ical'
import type { Types } from 'mongoose'
import Property from '../properties/property'
import Booking from '../bookings/Booking'
import { findAvailableUnit } from '../properties/availability'
import { syncIcalBookings } from '../properties/icalSync'
import { notifySyncChanges } from './syncNotifications'
import { DAY_MS, roundToDay, todayUtc } from './calendarDays'
import ChannelConnection, { CHANNEL_LABELS, recordChannelStatus, type ChannelKey } from './ChannelConnection'
import { onSyncedBookingChanged, onSyncedBookingRemoved } from '../nestiz/nestizBookingHooks'
import { isChannelManagedByNestiz } from '../nestiz/nestizChannels'
import { systemActor } from '../audit/audit'
import { auditBookingCancelled, auditBookingCreated, auditBookingUpdated } from '../audit/bookingAudit'

/**
 * Direct calendar sync for Airbnb, Expedia and Agoda - each site's own iCal
 * export link, read by Lemas itself instead of arriving second-hand through
 * Booking.com. Booking.com keeps its existing, unchanged sync (icalSync.ts),
 * which runs right after this one (see runAllCalendarSyncs).
 *
 * Safety rules, because the same database holds every live reservation:
 *  - Every booking created here gets icalUid "<channel>:<connectionId>:<first night>".
 *    Cleanup only ever deletes bookings carrying that exact connection prefix,
 *    so manually entered bookings (even ones typed in with source "Expedia")
 *    and other connections' bookings can never be removed by it.
 *  - Cleanup is skipped when a fetch returns no events (a failed/blank fetch
 *    must never wipe live bookings) and never touches past stays.
 *  - Feeds are read night by night: a night Lemas already has from anywhere
 *    else (our own export reflected back, or another site's stay that this
 *    site closed) never becomes a booking here. Sites like Expedia list every
 *    closed night as "Unavailable" and can't tell their own reservations from
 *    nights closed by another calendar, so this is the only reliable signal.
 *  - Past nights, a lone "tonight" (same-day cut-off) and the closed run at
 *    the end of a site's bookable window are ignored.
 */

let isRunning = false

// Calendar-window edge blocks sit far in the future - ignore beyond a year.
const SYNC_HORIZON_MS = 365 * 24 * 60 * 60 * 1000

// Dates the host closed (or that another site's import closed) rather than a
// guest reservation. Only applied where the site distinguishes the two:
// Airbnb exports reservations as "Reserved" and blocks as "Airbnb (Not available)".
// Expedia/Agoda don't reliably, so they rely on the same-dates guard instead.
const BLOCK_SUMMARY: Partial<Record<ChannelKey, RegExp>> = {
    airbnb: /not available|blocked/i,
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Whatever the feed tells us about the reservation - iCal never carries the
// guest's name, but Airbnb includes its reservation code and phone digits.
function reservationNotes(channel: ChannelKey, event: ical.VEvent): string | undefined {
    const description = String(event.description ?? '')
    const summary = String(event.summary ?? '').trim()
    const parts: string[] = []
    if (channel === 'airbnb') {
        const code = description.match(/details\/([A-Z0-9]+)/i)?.[1]
        const last4 = description.match(/last\s*4\s*digits\)?\s*:\s*(\d{4})/i)?.[1]
        if (code) parts.push(`Airbnb reservation ${code}`)
        if (last4) parts.push(`guest phone ends ${last4}`)
    } else {
        if (summary) parts.push(summary)
        if (description) parts.push(description.replace(/\s+/g, ' ').trim().slice(0, 200))
    }
    return parts.length ? `${CHANNEL_LABELS[channel]}: ${parts.join(' · ')}` : undefined
}

type ConnectionDoc = {
    _id: Types.ObjectId
    propertyId: Types.ObjectId
    unitId?: Types.ObjectId | null
    channel: string
    importUrl?: string | null
}

// iCal dates arrive at midnight in the feed's own timezone (Expedia sends Sri
// Lanka midnight = 18:30 UTC the day before); bookings are stored at UTC
// midnight of the calendar day - see calendarDays.ts.
const toDay = (d: Date) => roundToDay(d).getTime()
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)

async function syncConnection(conn: ConnectionDoc, propertyTitle: string) {
    const channel = conn.channel as ChannelKey
    const label = CHANNEL_LABELS[channel]
    const prefix = `${channel}:${conn._id}:`
    const unitId = conn.unitId ?? null

    const events = await ical.async.fromURL(conn.importUrl!)
    const vevents: ical.VEvent[] = []
    for (const event of Object.values(events)) {
        if (event && event.type === 'VEVENT' && event.uid) vevents.push(event as ical.VEvent)
    }

    // Work night by night. Sites like Expedia list every closed night as its
    // own one-night event, and can't tell their own reservations apart from
    // nights they closed because of another site's calendar - so a night only
    // counts as this site's booking if Lemas doesn't already have it.
    const nights = new Map<number, ical.VEvent>()
    for (const event of vevents) {
        if (!event.start || !event.end) continue
        if (BLOCK_SUMMARY[channel]?.test(String(event.summary ?? ''))) continue
        const start = toDay(event.start as Date)
        const end = toDay(event.end as Date)
        if (end <= start || start - Date.now() > SYNC_HORIZON_MS) continue
        for (let d = start; d < end; d += DAY_MS) if (!nights.has(d)) nights.set(d, event)
    }

    // Every night this feed lists, before any are attributed to other bookings.
    const listedNights = new Set(nights.keys())

    if (nights.size > 0) {
        const first = Math.min(...nights.keys())
        const last = Math.max(...nights.keys()) + DAY_MS
        // What already owns these nights. Airbnb labels real reservations
        // ("Reserved") apart from closed dates, so only bookings entered in
        // Lemas itself (direct/manual) can take its nights - never another
        // site's synced stay, which may just be an echo of this Airbnb one.
        // Expedia/Agoda can't tell the difference, so anything Lemas already
        // has, except what this very link created, takes precedence.
        const ownerFilter =
            channel === 'airbnb'
                ? { $or: [{ icalUid: { $exists: false } }, { icalUid: null }] }
                : { $or: [{ icalUid: { $exists: false } }, { icalUid: null }, { icalUid: { $not: new RegExp(`^${escapeRegex(prefix)}`) } }] }
        const known = await Booking.find({
            propertyId: conn.propertyId,
            checkIn: { $lt: new Date(last) },
            checkOut: { $gt: new Date(first) },
            status: { $not: /^cancelled$/i },
            $and: [
                ownerFilter,
                ...(unitId ? [{ $or: [{ unitId }, { unitId: null }, { unitId: { $exists: false } }] }] : []),
            ],
        }).select('checkIn checkOut').lean()
        for (const b of known) {
            for (let d = toDay(b.checkIn as Date); d < toDay(b.checkOut as Date); d += DAY_MS) nights.delete(d)
        }
    }

    // Past nights are never new bookings - sites mark them unavailable anyway.
    const today = todayUtc()
    const lastFeedNight = nights.size ? Math.max(...nights.keys()) : 0
    for (const d of [...nights.keys()]) if (d < today) nights.delete(d)

    // Back-to-back remaining nights become one stay, keyed by its first night.
    const allStays: { start: number; end: number; event: ical.VEvent }[] = []
    for (const day of [...nights.keys()].sort((a, b) => a - b)) {
        const prev = allStays[allStays.length - 1]
        if (prev && prev.end === day) prev.end = day + DAY_MS
        else allStays.push({ start: day, end: day + DAY_MS, event: nights.get(day)! })
    }

    const stays = allStays.filter((stay) => {
        const length = (stay.end - stay.start) / DAY_MS
        // Tonight on its own is the sites' same-day cut-off ("advance notice"),
        // not a reservation.
        if (stay.start === today && length === 1) return false
        // A long closed run reaching the end of the feed is the edge of the
        // site's bookable window (e.g. Expedia: "availability provided through
        // <date>"), not a reservation.
        if (stay.end === lastFeedNight + DAY_MS && length >= 7 && stay.start - today > 180 * DAY_MS) return false
        return true
    })

    const seen: string[] = []
    let created = 0
    let updated = 0
    const newStays: { bookingId: unknown; checkIn: Date; checkOut: Date }[] = []
    for (const stay of stays) {
        const icalUid = `${prefix}${isoDay(stay.start)}`
        seen.push(icalUid)
        const checkIn = new Date(stay.start)
        const checkOut = new Date(stay.end)
        try {
            let existing = await Booking.findOne({ propertyId: conn.propertyId, icalUid })
            if (existing && /^cancelled$/i.test(existing.status ?? '')) {
                // Cancelled in Lemas while the site still lists the same stay:
                // stays cancelled. Different dates mean it's another
                // reservation starting that night, so let it in as a new one.
                if (existing.checkOut.getTime() === checkOut.getTime()) continue
                await Booking.updateOne({ _id: existing._id }, { $unset: { icalUid: 1 } })
                existing = null
            }
            if (existing) {
                if (existing.checkOut.getTime() !== checkOut.getTime() || existing.checkIn.getTime() !== checkIn.getTime()) {
                    const before = existing.toObject()
                    existing.checkIn = checkIn
                    existing.checkOut = checkOut
                    await existing.save()
                    auditBookingUpdated(systemActor(`${label} calendar feed`), before, existing, `changed in the ${label} calendar feed`)
                    // Nestiz only hears about this reservation from us while
                    // its channel is still on iCal - once the channel is
                    // connected there, planOutbound declines to send it.
                    await onSyncedBookingChanged(existing._id)
                    updated++
                }
                continue
            }
            const resolvedUnitId = unitId ?? (await findAvailableUnit(conn.propertyId, checkIn, checkOut))?._id ?? null
            const notes = reservationNotes(channel, stay.event)
            const booking = await Booking.create({
                propertyId: conn.propertyId,
                unitId: resolvedUnitId,
                guestName: `${label} Guest`,
                checkIn,
                checkOut,
                source: channel,
                status: 'confirmed',
                icalUid,
                ...(notes ? { notes } : {}),
            })
            created++
            auditBookingCreated(systemActor(`${label} calendar feed`), [booking], { why: `new stay in the ${label} calendar feed` })
            await onSyncedBookingChanged(booking._id)
            newStays.push({ bookingId: booking._id, checkIn, checkOut })
        } catch (err: any) {
            // Two servers syncing the same database can race on the same new
            // stay - the unique (propertyId, icalUid) index makes that a
            // duplicate-key error; the row already exists.
            if (err?.code !== 11000) throw err
        }
    }

    // This link's own future bookings that no longer match its feed. If none of
    // the remaining nights are listed any more it was cancelled there: kept as
    // a Cancelled record, and untied from the feed so a new reservation on the
    // same dates comes in fresh. If nights are still listed, the stay was only
    // re-keyed or belongs to another site, so the old copy is removed. Skipped
    // when the fetch returned nothing, so a failed fetch never wipes bookings.
    let removed = 0
    let cancelled = 0
    if (vevents.length > 0) {
        const stale = await Booking.find({
            propertyId: conn.propertyId,
            icalUid: { $regex: `^${escapeRegex(prefix)}`, $nin: seen },
            checkOut: { $gt: new Date() },
        }).lean()
        for (const b of stale) {
            const wasCancelled = /^cancelled$/i.test(b.status ?? '')
            let stillListed = false
            for (let d = Math.max(today, toDay(b.checkIn as Date)); d < toDay(b.checkOut as Date); d += DAY_MS) {
                if (listedNights.has(d)) stillListed = true
            }
            if (stillListed && !wasCancelled) {
                await Booking.deleteOne({ _id: b._id })
                removed++
                auditBookingCancelled(systemActor(`${label} calendar feed`), b, { why: 'deleted - replaced by a new copy from the feed' })
            } else {
                await Booking.updateOne({ _id: b._id }, {
                    $set: wasCancelled ? { status: 'Cancelled' } : { status: 'Cancelled', cancelledAt: new Date() },
                    $unset: { icalUid: 1 },
                })
                if (!wasCancelled) {
                    cancelled++
                    auditBookingCancelled(systemActor(`${label} calendar feed`), b, { why: `no longer in the ${label} calendar feed` })
                }
            }
            // From the copy read above: a deleted row no longer has the
            // nestizBookingId needed to release its nights.
            if (!wasCancelled && b.nestizBookingId) await onSyncedBookingRemoved(b as any)
        }
    }

    console.log(`[Channel Sync] ${label} (${conn._id}): ${created} created, ${updated} updated, ${removed} removed, ${cancelled} cancelled`)
    notifySyncChanges({ propertyId: conn.propertyId, propertyTitle, siteLabel: label, created: newStays, cancelled })
    return { eventCount: seen.length }
}

/** Syncs the given direct links (default: all Airbnb / Expedia / Agoda), optionally for one property. */
export async function syncDirectChannels(propertyId?: string, channels: ChannelKey[] = ['airbnb', 'expedia', 'agoda']) {
    const conns = await ChannelConnection.find({
        channel: { $in: channels },
        importUrl: { $exists: true, $nin: [null, ''] },
        ...(propertyId ? { propertyId } : {}),
    }).lean<ConnectionDoc[]>()

    const titles = new Map<string, string>()
    for (const conn of conns) {
        // Once Nestiz manages this channel for this property, its reservations
        // arrive through Nestiz and this feed must stand down. Two importers
        // would create the same stay twice, and two writers on one calendar
        // flap against each other.
        if (await isChannelManagedByNestiz(conn.propertyId, conn.channel)) {
            console.log(`[Channel Sync] ${conn.channel} (${conn._id}): skipped - Nestiz manages this channel for this property`)
            continue
        }
        const key = String(conn.propertyId)
        if (!titles.has(key)) {
            const property = await Property.findById(conn.propertyId).select('title').lean<{ title?: string }>()
            titles.set(key, property?.title ?? 'Lemas')
        }
        try {
            const { eventCount } = await syncConnection(conn, titles.get(key)!)
            await recordChannelStatus(conn.propertyId, conn.unitId ?? null, conn.channel as ChannelKey, { ok: true, eventCount })
        } catch (err: any) {
            console.error(`[Channel Sync] ${conn.channel} (${conn._id}) failed:`, err?.message ?? err)
            await recordChannelStatus(conn.propertyId, conn.unitId ?? null, conn.channel as ChannelKey, {
                ok: false,
                error: err?.message ? String(err.message) : 'Could not read this calendar link',
            })
        }
    }
}

/**
 * Order matters while sites still import each other's calendars, since a
 * stay can then appear in several feeds:
 *  1. Airbnb - its feed tells real reservations ("Reserved") apart from
 *     closed dates, so its stays are the most trustworthy.
 *  2. Booking.com - skips anything already booked from another source.
 *  3. Expedia, Agoda - list every closed night the same way, so they only
 *     claim nights nobody else has.
 */
export async function runAllCalendarSyncs() {
    if (isRunning) {
        console.log('[Channel Sync] already running, skipping')
        return
    }
    isRunning = true
    try {
        await syncDirectChannels(undefined, ['airbnb']).catch((err) => console.error('[Channel Sync] Airbnb failed', err))
        await syncIcalBookings().catch((err) => console.error('[Channel Sync] Booking.com failed', err))
        await syncDirectChannels(undefined, ['expedia', 'agoda']).catch((err) => console.error('[Channel Sync] Expedia/Agoda failed', err))
    } finally {
        isRunning = false
    }
}

// Every 15 minutes - with Lemas as the hub a booking travels site -> Lemas ->
// other sites, so a short Lemas interval keeps the double-booking window small.
export function startCalendarSync() {
    cron.schedule('*/15 * * * *', () => {
        console.log('Running calendar sync...')
        runAllCalendarSyncs()
    })
}
