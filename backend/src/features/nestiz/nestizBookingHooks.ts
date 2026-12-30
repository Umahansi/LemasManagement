// What the booking routes and the iCal syncs call when a booking changes.
//
// Every function here is a no-op for a property that is not Nestiz-enabled,
// and none of them throws: a channel-manager problem must never stop a member
// of staff saving a booking. The one exception is deliberate - a create that
// Nestiz refuses as `not_available` is reported, because saving anyway would
// mean knowingly double-booking a room.

import Booking from '../bookings/Booking';
import { NestizError, nestizClientFromEnv, type NestizMode } from './nestizClient';
import { currentMode } from './nestizSync';
import {
    enqueueOutbound, planOutbound, queueBookingCancel, queueBookingUpdate,
    type BookingLike,
} from './nestizOutbound';
import NestizRoomType from './NestizRoomType';
import { queueOccupancyForProperty, syncCompanionsFor, syncOccupancyHolds } from './nestizWholeUnit';
import { todayInColombo } from './nestizSync';
import { alertVillaClash } from './nestizOutboxWorker';

/**
 * A member of staff is waiting, so one attempt with a short timeout. The
 * outbox is what makes a slow or unreachable Nestiz harmless - this call only
 * exists to catch the one case the outbox cannot: the nights having already
 * been sold, which has to be known before the booking is saved.
 */
const SYNC_TIMEOUT_MS = 6000;

let cachedMode: { mode: NestizMode; at: number } | undefined;
const MODE_TTL_MS = 60_000;

/**
 * The key's mode, cached for a minute. Without this every booking write would
 * spend a round trip on /ping before doing anything useful.
 */
async function modeOrUndefined(): Promise<NestizMode | undefined> {
    if (!process.env.NESTIZ_API_KEY) return undefined;
    if (cachedMode && Date.now() - cachedMode.at < MODE_TTL_MS) return cachedMode.mode;
    try {
        const mode = await currentMode(nestizClientFromEnv({ maxAttempts: 1, timeoutMs: SYNC_TIMEOUT_MS, logger: () => {} }));
        cachedMode = { mode, at: Date.now() };
        return mode;
    } catch (error) {
        console.error('[nestiz] could not read the key mode:', (error as Error).message);
        return undefined;
    }
}

export type SyncPushOutcome =
    /** Nestiz holds it; the id is on the booking already. */
    | { status: 'sent'; nestizBookingId: string; listingId: string }
    /** The nights are gone. The caller must refuse the save. */
    | { status: 'conflict'; message: string; date?: string }
    /** Could not reach Nestiz; queued instead. */
    | { status: 'queued'; reason: string }
    /** This booking does not qualify, or the property is not enabled. */
    | { status: 'skipped'; reason: string };

/**
 * Pushes a brand new direct booking to Nestiz before Lemas saves it.
 *
 * `booking._id` must already be decided (generate the ObjectId first), because
 * it is sent as the reference that identifies the booking when it echoes back.
 */
export async function pushNewBookingNow(booking: BookingLike): Promise<SyncPushOutcome> {
    const mode = await modeOrUndefined();
    if (!mode) return { status: 'skipped', reason: 'no Nestiz key configured' };

    let plan;
    try {
        plan = await planOutbound(booking, mode);
    } catch (error) {
        return { status: 'skipped', reason: `could not plan: ${(error as Error).message}` };
    }
    if (!plan.send) return { status: 'skipped', reason: plan.reason };
    if (plan.operation !== 'create') return { status: 'skipped', reason: 'already known to Nestiz' };

    try {
        const client = nestizClientFromEnv({ maxAttempts: 1, timeoutMs: SYNC_TIMEOUT_MS });
        const created = await client.createBooking(plan.payload);
        return { status: 'sent', nestizBookingId: String(created.id), listingId: plan.listingId };
    } catch (error) {
        if (error instanceof NestizError && error.code === 'not_available') {
            const date = error.details?.['date'];
            return {
                status: 'conflict',
                message: `This room was just sold on another platform for these dates${date ? ` (${date})` : ''}. Refresh the calendar before booking it again.`,
                ...(typeof date === 'string' ? { date } : {}),
            };
        }
        // Anything else - a timeout, a 502, Nestiz being down - must not stop
        // the booking being taken. It is saved and the push is queued.
        await enqueueOutbound('booking.create', plan.payload, {
            bookingId: booking._id, propertyId: plan.propertyId, roomTypeId: plan.roomTypeId,
        });
        return { status: 'queued', reason: (error as Error).message };
    }
}

/**
 * A booking changed. Queues whatever Nestiz needs to hear about it, including
 * a create for a booking it has never seen.
 *
 * A move between two units of the SAME room type queues nothing: Nestiz tracks
 * a count per room type and has no idea which physical room is which.
 */
export async function onBookingChanged(bookingId: unknown): Promise<string> {
    // A villa rented whole blocks its other rooms whether or not the channel
    // manager is in use - it is about Lemas's own calendar.
    await companionsQuietly(bookingId);
    const mode = await modeOrUndefined();
    if (!mode) return 'no Nestiz key configured';
    try {
        const booking = await Booking.findById(bookingId).lean<BookingLike | null>();
        if (!booking) return 'booking not found';
        const plan = await queueBookingUpdate(booking, mode);
        await afterBookingSaved(booking.propertyId);
        return plan.send ? `queued ${plan.operation}` : plan.reason;
    } catch (error) {
        // Logged, never thrown: the booking is already saved, and failing the
        // response now would tell staff their edit did not work when it did.
        console.error('[nestiz] onBookingChanged failed:', (error as Error).message);
        return `error: ${(error as Error).message}`;
    }
}

/** A booking was cancelled. Releases the nights in Nestiz. */
export async function onBookingCancelled(booking: BookingLike): Promise<string> {
    await companionsQuietly(booking._id);
    const mode = await modeOrUndefined();
    if (!mode) return 'no Nestiz key configured';
    try {
        const plan = await queueBookingCancel(booking, mode);
        await afterBookingSaved(booking.propertyId);
        return plan.send ? 'queued' : plan.reason;
    } catch (error) {
        console.error('[nestiz] onBookingCancelled failed:', (error as Error).message);
        return `error: ${(error as Error).message}`;
    }
}

/**
 * A booking the iCal sync created, changed or removed.
 *
 * Separate from the staff paths only because it never pushes synchronously -
 * a sync run has nobody waiting on it, and a 15-minute cron must not be slowed
 * by one call per reservation.
 */
export async function onSyncedBookingChanged(bookingId: unknown): Promise<string> {
    return onBookingChanged(bookingId);
}

export async function onSyncedBookingRemoved(booking: BookingLike): Promise<string> {
    return onBookingCancelled(booking);
}

/**
 * After any booking of a property is saved, changed or cancelled: brings the
 * holds of its room types sold whole up to date (nestizWholeUnit.ts).
 *
 * Tried at once, because until it runs a villa with a guest just booked into
 * one of its rooms is still for sale on the platforms. If Nestiz is slow or
 * down it is queued instead, and the outbox keeps trying. Never throws.
 */
export async function afterBookingSaved(propertyId: unknown): Promise<void> {
    try {
        if (!propertyId || !(await modeOrUndefined())) return;
        const roomTypes = await NestizRoomType.find({ propertyId, soldWhole: true, nestizListingId: { $ne: null } })
            .select('_id').lean<{ _id: unknown }[]>();
        if (roomTypes.length === 0) return;
        const client = nestizClientFromEnv({ maxAttempts: 1, timeoutMs: SYNC_TIMEOUT_MS });
        for (const rt of roomTypes) {
            try {
                const result = await syncOccupancyHolds(client, rt._id as never, todayInColombo());
                if (result.conflicts.length) {
                    await alertVillaClash(propertyId, result.conflicts.map((c) => `${c.arrival} - ${c.departure}`).join(', '));
                }
            } catch (error) {
                console.error('[nestiz] villa hold update failed, queued:', (error as Error).message);
                await queueOccupancyForProperty(propertyId);
            }
        }
    } catch (error) {
        console.error('[nestiz] afterBookingSaved failed:', (error as Error).message);
    }
}

async function companionsQuietly(bookingId: unknown): Promise<void> {
    try {
        await syncCompanionsFor(bookingId);
    } catch (error) {
        console.error('[nestiz] villa companions failed:', (error as Error).message);
    }
}
