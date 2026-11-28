import cron from 'node-cron'
import ical from 'node-ical'
import type { Types } from 'mongoose'
import Property from '../properties/property'
import Booking from '../bookings/Booking'
import { findAvailableUnit } from '../properties/availability'
import { syncIcalBookings } from '../properties/icalSync'
import { sendPushToAllUsers } from '../notifications/pushService'
import ChannelConnection, { CHANNEL_LABELS, recordChannelStatus, type ChannelKey } from './ChannelConnection'

/**
 * Direct calendar sync for Airbnb, Expedia and Agoda - each site's own iCal
 * export link, read by Lemas itself instead of arriving second-hand through
 * Booking.com. Booking.com keeps its existing, unchanged sync (icalSync.ts),
 * which runs right after this one (see runAllCalendarSyncs).
 *
 * Safety rules, because the same database holds every live reservation:
 *  - Every booking created here gets icalUid "<channel>:<connectionId>:<uid>".
 *    Cleanup only ever deletes bookings carrying that exact connection prefix,
 *    so manually entered bookings (even ones typed in with source "Expedia")
 *    and other connections' bookings can never be removed by it.
 *  - Cleanup is skipped when a fetch returns no events (a failed/blank fetch
 *    must never wipe live bookings) and never touches past stays.
 *  - A stay that already exists in Lemas from another route on the same dates
 *    (our own export reflected back by the OTA, or the same reservation that
 *    reached us via Booking.com) is skipped instead of duplicated.
 */

let isRunning = false

// Same reasoning as icalSync.ts: a day of slack for timezone re-encoding.
const DATE_MATCH_TOLERANCE_MS = 24 * 60 * 60 * 1000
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

async function syncConnection(conn: ConnectionDoc, propertyTitle: string) {
    const channel = conn.channel as ChannelKey
    const label = CHANNEL_LABELS[channel]
    const prefix = `${channel}:${conn._id}:`
    const unitId = conn.unitId ?? null

    const events = await ical.async.fromURL(conn.importUrl!)
    const byUid = new Map<string, ical.VEvent>()
    for (const event of Object.values(events)) {
        if (!event || event.type !== 'VEVENT' || !event.uid) continue
        byUid.set(event.uid, event as ical.VEvent)
    }

    const seen: string[] = []
    let created = 0
    let updated = 0

    for (const event of byUid.values()) {
        try {
            const checkIn = event.start as Date | undefined
            const checkOut = event.end as Date | undefined
            if (!checkIn || !checkOut || checkOut <= checkIn) continue
            if (checkIn.getTime() - Date.now() > SYNC_HORIZON_MS) continue
            if (BLOCK_SUMMARY[channel]?.test(String(event.summary ?? ''))) continue

            const icalUid = prefix + event.uid
            seen.push(icalUid)

            const existing = await Booking.findOne({ propertyId: conn.propertyId, icalUid })
            if (existing) {
                existing.checkIn = checkIn
                existing.checkOut = checkOut
                if (unitId && (!existing.unitId || String(existing.unitId) === String(unitId))) existing.unitId = unitId
                await existing.save()
                updated++
                continue
            }

            // Already in Lemas from another route? Then it isn't new.
            const sameStay = await Booking.findOne({
                propertyId: conn.propertyId,
                source: { $not: new RegExp(`^${escapeRegex(channel)}$`, 'i') },
                ...(unitId ? { $or: [{ unitId }, { unitId: null }, { unitId: { $exists: false } }] } : {}),
                checkIn: { $gte: new Date(checkIn.getTime() - DATE_MATCH_TOLERANCE_MS), $lte: new Date(checkIn.getTime() + DATE_MATCH_TOLERANCE_MS) },
                checkOut: { $gte: new Date(checkOut.getTime() - DATE_MATCH_TOLERANCE_MS), $lte: new Date(checkOut.getTime() + DATE_MATCH_TOLERANCE_MS) },
            })
            if (sameStay) continue

            const resolvedUnitId = unitId ?? (await findAvailableUnit(conn.propertyId, checkIn, checkOut))?._id ?? null
            const notes = reservationNotes(channel, event)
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
            sendPushToAllUsers({
                title: propertyTitle,
                body: `New ${label} booking — ${checkIn.toDateString()} to ${checkOut.toDateString()}`,
                url: `/properties/${conn.propertyId}/bookings/${booking._id}/edit`,
            }).catch((err) => console.error('[push] send failed', err))
        } catch (err: any) {
            // Two servers syncing the same database at once can race on the
            // same new event - the unique (propertyId, icalUid) index turns
            // that into a duplicate-key error; the row already exists.
            if (err?.code !== 11000) throw err
        }
    }

    let removed = 0
    if (byUid.size > 0) {
        const res = await Booking.deleteMany({
            propertyId: conn.propertyId,
            icalUid: { $regex: `^${escapeRegex(prefix)}`, $nin: seen },
            checkOut: { $gte: new Date() },
        })
        removed = res.deletedCount ?? 0
    }

    console.log(`[Channel Sync] ${label} (${conn._id}): ${created} created, ${updated} updated, ${removed} removed`)
    return { eventCount: seen.length }
}

/** Syncs every Airbnb / Expedia / Agoda link (optionally for one property). */
export async function syncDirectChannels(propertyId?: string) {
    const conns = await ChannelConnection.find({
        channel: { $ne: 'booking.com' },
        importUrl: { $exists: true, $nin: [null, ''] },
        ...(propertyId ? { propertyId } : {}),
    }).lean<ConnectionDoc[]>()

    const titles = new Map<string, string>()
    for (const conn of conns) {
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
 * Direct OTA links first, so a stay is attributed to the site it was really
 * booked on; then the existing Booking.com sync, whose own guard skips stays
 * already known from another source.
 */
export async function runAllCalendarSyncs() {
    if (isRunning) {
        console.log('[Channel Sync] already running, skipping')
        return
    }
    isRunning = true
    try {
        await syncDirectChannels()
    } catch (err) {
        console.error('[Channel Sync] direct channels failed', err)
    } finally {
        isRunning = false
    }
    await syncIcalBookings()
}

export function startCalendarSync() {
    cron.schedule('0 * * * *', () => {
        console.log('Running calendar sync...')
        runAllCalendarSyncs()
    })
}
