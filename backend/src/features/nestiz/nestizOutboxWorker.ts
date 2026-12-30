// Drains NestizOutbox. Everything Lemas sends to Nestiz goes through here, so
// that a push is never lost to a brief outage and never duplicated by a retry.
//
// The retry is deliberately slower than the client's own. The client retries
// within one call, over seconds, for a blip. This worker retries over minutes
// and hours, for an outage - and because it reuses the row's stored
// idempotency key, an attempt tomorrow is as safe as an attempt now: if the
// original call did reach Nestiz, the replay returns the stored answer instead
// of acting twice.

import type { Types } from 'mongoose';
import NestizOutbox from './NestizOutbox';
import NestizRoomType from './NestizRoomType';
import Booking from '../bookings/Booking';
import Property from '../properties/property';
import { sendPushToAllUsers } from '../notifications/pushService';
import { NestizError, type NestizClient } from './nestizClient';
import { syncOccupancyHolds } from './nestizWholeUnit';
import { weOwnTheNestizBooking } from './nestizOutbound';
import { todayInColombo } from './nestizSync';

/**
 * Backoff per attempt, in minutes, then hourly. Roughly Nestiz's own webhook
 * ladder - long enough to ride out a deploy or a platform outage without
 * hammering a service that is already struggling.
 */
const BACKOFF_MINUTES = [1, 5, 15, 60, 180, 360, 720];
const MAX_ATTEMPTS = BACKOFF_MINUTES.length + 1;

/** How many rows one run will take on, so a backlog cannot monopolise a dyno. */
const BATCH = 25;

export type OutboxRunResult = {
    claimed: number;
    succeeded: number;
    retrying: number;
    failed: number;
    errors: string[];
};

function nextAttemptAt(attempts: number, error: NestizError | undefined, now: Date): Date {
    // When Nestiz says how long to wait, waiting exactly that long beats
    // guessing - and a shorter guess just earns another 429.
    const retryAfter = Number(error?.details?.['retry_after']);
    if (error?.status === 429 && Number.isFinite(retryAfter) && retryAfter > 0) {
        return new Date(now.getTime() + retryAfter * 1000);
    }
    const minutes = BACKOFF_MINUTES[Math.min(attempts - 1, BACKOFF_MINUTES.length - 1)]!;
    return new Date(now.getTime() + minutes * 60_000);
}

/**
 * Sends one row. Split out from the loop so a single push can be driven
 * directly from a test or a route without a worker tick.
 */
export async function dispatch(client: NestizClient, row: any): Promise<void> {
    const payload = row.payload ?? {};
    switch (row.kind) {
        case 'calendar.put': {
            await client.putCalendar(payload.listingId, payload.ranges);
            // A calendar push tied to a booking is a block being closed or
            // released, not the rolling rate window. Recording which it was
            // lets a later change know there are nights to reopen.
            if (row.bookingId) {
                const closing = (payload.ranges ?? []).some((r: { closed?: boolean }) => r.closed === true);
                await Booking.updateOne({ _id: row.bookingId }, { $set: { nestizClosedNights: closing } });
            }
            // Only recorded AFTER Nestiz accepted it. Writing it when the row
            // was queued would let a failed push leave the window looking
            // covered, and those nights would never be sent again.
            if (row.roomTypeId && payload.pushedThrough) {
                await NestizRoomType.updateOne(
                    { _id: row.roomTypeId },
                    { $set: { calendarPushedThrough: new Date(`${payload.pushedThrough}T00:00:00Z`), lastCalendarPushAt: new Date() } }
                );
            }
            return;
        }
        case 'listing.update': {
            await client.updateListing(payload.listingId, payload.patch);
            if (row.roomTypeId && typeof payload.patch?.units === 'number') {
                await NestizRoomType.updateOne({ _id: row.roomTypeId }, { $set: { units: payload.patch.units } });
            }
            return;
        }
        case 'booking.create': {
            // Deleted or cancelled while this waited in the queue: creating it
            // now would hold a room in Nestiz that nothing in Lemas points at,
            // so nothing could ever release it.
            if (row.bookingId && !(await Booking.exists({ _id: row.bookingId, status: { $not: /^cancel/i } }))) return;
            // Linked to the platform's own reservation while this waited (an
            // imported booking the platform has since sent itself): the
            // platform holds the nights now, and a hold on top would count
            // the guest twice.
            if (row.bookingId) {
                const current = await Booking.findById(row.bookingId).select('nestizBookingId nestizListingId otaReservationCode').lean<any>();
                if (current?.nestizBookingId && !weOwnTheNestizBooking(current)) return;
            }
            const created = await client.createBooking(payload as any, row.idempotencyKey);
            // Stored immediately, in the same step that created it. Without
            // this the next run would create a second Nestiz booking for the
            // same stay - the idempotency key protects a retry of this row,
            // not a fresh row queued later.
            if (row.bookingId && created?.id) {
                await Booking.updateOne({ _id: row.bookingId }, {
                    $set: {
                        nestizRevision: Number(created.revision ?? 1),
                        nestizListingId: (payload as any).listing_id,
                        ...(created.ota_reservation_code ? { otaReservationCode: String(created.ota_reservation_code) } : {}),
                    },
                    // Every piece of a split lands here. $addToSet rather than
                    // $push so a retry that replays an already-stored id does
                    // not record it twice.
                    $addToSet: { nestizBookingIds: created.id },
                });
                // The single-id field keeps the FIRST piece, so anything that
                // reads it - the echo guard, the status page - still finds a
                // real id without knowing splitting exists. setOnInsert will
                // not do here (the document already exists), so it is a
                // conditional update instead.
                await Booking.updateOne(
                    { _id: row.bookingId, $or: [{ nestizBookingId: null }, { nestizBookingId: { $exists: false } }] },
                    { $set: { nestizBookingId: created.id } }
                );
            }
            return;
        }
        case 'booking.update': {
            await client.patchBooking(payload.nestizBookingId, payload.patch);
            return;
        }
        case 'booking.cancel': {
            await client.cancelBooking(payload.nestizBookingId, row.idempotencyKey);
            // Nestiz no longer holds this piece, so neither should we - a
            // stale id would be cancelled again on the next change, and for a
            // split it would hide which pieces are still live.
            if (row.bookingId) {
                const after = await Booking.findOneAndUpdate(
                    { _id: row.bookingId },
                    { $pull: { nestizBookingIds: payload.nestizBookingId } },
                    { returnDocument: 'after' }
                ).lean<{ nestizBookingId?: string; nestizBookingIds?: string[] } | null>();
                // The single-id field has to let go too. Left pointing at the
                // cancelled hold, it made the replacement's create keep the
                // old id (it only fills an empty field), every later change
                // patch a booking Nestiz had cancelled, and Nestiz's own
                // "cancelled" notice for that hold match the guest's booking
                // and cancel it in Lemas.
                if (after && after.nestizBookingId === payload.nestizBookingId) {
                    const next = after.nestizBookingIds?.[0];
                    await Booking.updateOne(
                        { _id: row.bookingId, nestizBookingId: payload.nestizBookingId },
                        next ? { $set: { nestizBookingId: next } } : { $unset: { nestizBookingId: '' } }
                    );
                }
            }
            return;
        }
        case 'occupancy.sync': {
            const result = await syncOccupancyHolds(client, payload.roomTypeId, todayInColombo());
            if (result.conflicts.length) {
                // Recorded on the bookings already; this makes it loud too.
                await alertVillaClash(row.propertyId, result.conflicts.map((c) => `${c.arrival} - ${c.departure}`).join(', '));
            }
            return;
        }
        default:
            // A kind this build does not handle must not be silently dropped,
            // nor retried forever.
            throw new Error(`unsupported outbox kind "${row.kind}"`);
    }
}

export async function runNestizOutbox(client: NestizClient, now: Date = new Date()): Promise<OutboxRunResult> {
    const result: OutboxRunResult = { claimed: 0, succeeded: 0, retrying: 0, failed: 0, errors: [] };

    for (let i = 0; i < BATCH; i++) {
        // Claim atomically: two workers (the cron and an external pinger
        // arriving together) must not both send the same push. The claim flips
        // nextAttemptAt forward so the row is not immediately re-selected.
        const row = await NestizOutbox.findOneAndUpdate(
            { status: 'pending', nextAttemptAt: { $lte: now } },
            { $set: { nextAttemptAt: new Date(now.getTime() + 60_000) }, $inc: { attempts: 1 } },
            { sort: { nextAttemptAt: 1 }, returnDocument: 'after' }
        );
        if (!row) break;
        result.claimed++;

        try {
            await dispatch(client, row);
            await NestizOutbox.updateOne({ _id: row._id }, {
                $set: { status: 'done', completedAt: new Date() },
                $unset: { lastError: '' },
            });
            result.succeeded++;
        } catch (error) {
            const nestizError = error instanceof NestizError ? error : undefined;
            const message = (error as Error)?.message ?? String(error);
            const attempts = row.attempts ?? 1;

            // A 4xx that is not retryable will never succeed, however long we
            // wait - a bad rate, a deleted listing, a rejected mapping. Parking
            // it as failed puts it in front of a human instead of burning
            // attempts on it.
            const permanent = nestizError ? !nestizError.isRetryable : !(error instanceof NestizError);
            const exhausted = attempts >= MAX_ATTEMPTS;

            if (permanent || exhausted) {
                await NestizOutbox.updateOne({ _id: row._id }, {
                    $set: {
                        status: 'failed',
                        lastError: `${permanent ? 'permanent' : `gave up after ${attempts} attempts`}: ${message}`.slice(0, 500),
                        ...(nestizError?.requestId ? { nestizRequestId: nestizError.requestId } : {}),
                    },
                });

                // A create refused as not_available means the nights were sold
                // elsewhere between the booking being saved in Lemas and this
                // push reaching Nestiz. Lemas now holds a reservation for a
                // room that is gone, which someone has to resolve with the
                // guest - so it is flagged on the booking itself, where staff
                // will see it, rather than only in a queue nobody reads.
                if (row.kind === 'booking.create' && row.bookingId && nestizError?.code === 'not_available') {
                    const date = nestizError.details?.['date'];
                    await Booking.updateOne({ _id: row.bookingId }, {
                        $set: {
                            needsAttention: true,
                            attentionReason: `Another platform had already sold ${date ?? 'one of these nights'} when this was sent to Nestiz - the room may be double-booked`,
                        },
                    });
                    await alertOverbooking(row.bookingId, String(date ?? ''));
                }
                result.failed++;
            } else {
                await NestizOutbox.updateOne({ _id: row._id }, {
                    $set: {
                        nextAttemptAt: nextAttemptAt(attempts, nestizError, now),
                        lastError: message.slice(0, 500),
                        ...(nestizError?.requestId ? { nestizRequestId: nestizError.requestId } : {}),
                    },
                });
                result.retrying++;
            }
            result.errors.push(`${row.kind}: ${message}`);
        }
    }

    return result;
}

/** Re-queues a failed row for a human who has fixed the cause. */
export async function retryFailedOutboxRow(id: string | Types.ObjectId): Promise<boolean> {
    const updated = await NestizOutbox.updateOne(
        { _id: id, status: 'failed' },
        { $set: { status: 'pending', attempts: 0, nextAttemptAt: new Date() }, $unset: { lastError: '' } }
    );
    return updated.modifiedCount > 0;
}

/** A villa sold whole could not be closed on the platforms for some nights. */
export async function alertVillaClash(propertyId: unknown, ranges: string): Promise<void> {
    try {
        const property = propertyId ? await Property.findById(propertyId).select('title').lean<any>() : null;
        await sendPushToAllUsers({
            title: `${property?.title ?? 'Lemas'}: possible double booking`,
            body: `The villa could not be closed on the platforms for ${ranges} - a platform had already sold it.`,
            url: '/bookings',
        });
    } catch (error) {
        console.error('[nestiz] villa clash alert failed', (error as Error).message);
    }
}

/**
 * Tells staff a booking may now be double-booked. Fire-and-forget: a failed
 * push is already recorded on the booking and in the queue, so a failed push
 * notification must not also fail the worker run.
 */
async function alertOverbooking(bookingId: unknown, date: string): Promise<void> {
    try {
        const booking = await Booking.findById(bookingId).select('propertyId guestName checkIn checkOut').lean<any>();
        if (!booking) return;
        const property = await Property.findById(booking.propertyId).select('title').lean<any>();
        await sendPushToAllUsers({
            title: `${property?.title ?? 'Lemas'}: possible double booking`,
            body: `${booking.guestName ?? 'A booking'} could not be sent to the channel manager`
                + `${date ? ` - ${date} was already sold elsewhere` : ''}.`,
            url: `/bookings/${bookingId}/edit`,
        });
    } catch (error) {
        console.error('[nestiz] overbooking alert failed', (error as Error).message);
    }
}
