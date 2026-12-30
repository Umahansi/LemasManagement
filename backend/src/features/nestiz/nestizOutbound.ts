// Mirroring Lemas's own bookings up to Nestiz, so it closes those nights on
// every connected platform.
//
// The hard part is not sending - it is deciding *what* to send. Send too
// little and a room gets sold twice; send too much and the same stay bounces
// between the two systems, or a reservation gets blocked on the very platform
// it came from. The decision lives in `planOutbound` alone, and every caller
// (the booking routes, the iCal syncs, the backfill) goes through it.
//
// What qualifies:
//
//   * Bookings entered in Lemas - direct, phone, walk-in, agent, website, and
//     maintenance or owner blocks typed in as bookings. Nestiz cannot know
//     about these any other way.
//
//   * Bookings Lemas imported from a channel that Nestiz does NOT manage for
//     this room type. If Airbnb is still on iCal while Booking.com runs
//     through Nestiz, an Airbnb stay has to be pushed up or Booking.com will
//     happily sell the same night.
//
// What never qualifies:
//
//   * Anything that arrived FROM an OTA through Nestiz. Nestiz already holds
//     it, and Nestiz refuses to modify a platform booking anyway (409
//     not_direct).
//
//   * An iCal import from a channel that IS connected in Nestiz. Nestiz learns
//     that reservation from the platform directly, and pushing it would create
//     a second block sitting on top of the real one.

import type { Types } from 'mongoose';
import Booking from '../bookings/Booking';
import Property from '../properties/property';
import Unit from '../properties/Unit';
import { roomTypeSlug } from '../properties/directIcalExport';
import NestizRoomType, { type NestizChannel } from './NestizRoomType';
import NestizOutbox, { type NestizOutboxKind } from './NestizOutbox';
import { isUsableInMode } from './nestizRules';
import { isoDay, todayInColombo } from './nestizSync';
import { closedRangesFor, shapeFor, splitStay, type StayShape } from './nestizLongStays';
import type { NestizMode } from './nestizClient';
import { randomUUID } from 'crypto';
import { queueOccupancyForProperty } from './nestizWholeUnit';

/** Lemas `source` -> the Nestiz channel that would own it. */
const SOURCE_TO_CHANNEL: Record<string, NestizChannel> = {
    'booking.com': 'booking',
    booking: 'booking',
    bookingcom: 'booking',
    airbnb: 'airbnb',
    expedia: 'expedia',
    agoda: 'agoda',
};

/** Sources that mean "entered by a person in Lemas". */
const isOwnBooking = (source: string | null | undefined): boolean =>
    !SOURCE_TO_CHANNEL[String(source ?? '').trim().toLowerCase()];

const isCancelled = (status: string | null | undefined): boolean =>
    /^cancel/i.test(String(status ?? ''));

export type BookingLike = {
    guestEmail?: string | null;
    guestPhone?: string | null;
    nestizBookingIds?: string[] | null;
    nestizClosedNights?: boolean | null;
    _id: Types.ObjectId | string;
    propertyId: Types.ObjectId | string;
    unitId?: Types.ObjectId | string | null;
    checkIn: Date;
    checkOut: Date;
    guests?: number | null;
    source?: string | null;
    status?: string | null;
    icalUid?: string | null;
    nestizBookingId?: string | null;
    /** Set only when WE created the Nestiz record - see weOwnTheNestizBooking. */
    nestizListingId?: string | null;
    /** Our own id comes back here for bookings we pushed; a platform code otherwise. */
    otaReservationCode?: string | null;
    guestName?: string | null;
};

export type OutboundPlan =
    | { send: false; reason: string }
    | {
        send: true;
        /** 'create' when Nestiz has never seen it, 'update' when it has. */
        operation: 'create' | 'update';
        listingId: string;
        roomTypeId: Types.ObjectId;
        roomTypeLabel: string;
        propertyId: Types.ObjectId;
        nestizBookingId?: string;
        payload: {
            listing_id: string;
            arrival: string;
            departure: string;
            adults: number;
            guest_name: string;
            reference: string;
        };
    };

/** Nestiz accepts 1-30 adults and defaults to 2. */
const clampGuests = (guests: number | null | undefined): number => {
    const n = Number(guests);
    if (!Number.isFinite(n) || n < 1) return 2;
    return Math.min(Math.round(n), 30);
};

/**
 * Decides whether and how one booking should be mirrored to Nestiz.
 *
 * Returns a reason rather than throwing when the answer is no, because "no" is
 * the common case - most bookings in the database belong to properties that
 * are still on iCal.
 */
export async function planOutbound(
    booking: BookingLike,
    mode: NestizMode
): Promise<OutboundPlan> {
    if (isCancelled(booking.status)) return { send: false, reason: 'booking is cancelled' };
    if (!booking.checkIn || !booking.checkOut || booking.checkOut <= booking.checkIn) {
        return { send: false, reason: 'booking has unusable dates' };
    }

    const property = await Property.findById(booking.propertyId)
        .select('title nestizEnabled nestizMode nestizPropertyId')
        .lean<{ _id: Types.ObjectId; title: string; nestizEnabled?: boolean; nestizMode?: string; nestizPropertyId?: string } | null>();
    if (!property) return { send: false, reason: 'property not found' };
    if (!property.nestizEnabled) return { send: false, reason: `${property.title} is not Nestiz-enabled` };
    if (!isUsableInMode(property, property.nestizPropertyId, mode)) {
        return { send: false, reason: `${property.title} has no usable Nestiz property for ${mode} mode` };
    }

    // --- which room type? -------------------------------------------------
    let slug: string | undefined;
    if (booking.unitId) {
        const unit = await Unit.findById(booking.unitId).select('type').lean<{ type?: string } | null>();
        if (unit) slug = roomTypeSlug(unit.type);
    }
    if (!slug) {
        // A booking with no unit can still be placed when the property sells
        // exactly one room type - which is the case for every single-unit
        // property, and they are the ones whose bookings most often have no
        // unitId at all.
        const all = await NestizRoomType.find({ propertyId: property._id }).select('unitTypeSlug').lean<{ unitTypeSlug: string }[]>();
        if (all.length === 1) slug = all[0]!.unitTypeSlug;
        else return { send: false, reason: 'booking has no unit, and the property sells more than one room type' };
    }

    const roomType = await NestizRoomType.findOne({ propertyId: property._id, unitTypeSlug: slug });
    if (!roomType) return { send: false, reason: `no Nestiz listing mapped for room type "${slug}"` };
    if (!isUsableInMode({ nestizMode: roomType.nestizMode }, roomType.nestizListingId, mode)) {
        return { send: false, reason: `room type "${slug}" has no usable listing for ${mode} mode` };
    }
    if (roomType.soldWhole) {
        // One hold per booking cannot work on a listing with a single unit -
        // the second room booked would be refused. Its nights are held for
        // all the rooms together instead (queueOccupancyForProperty).
        return { send: false, reason: `${roomType.unitTypeLabel} is sold whole; its nights are held together for all its rooms` };
    }

    // --- did this booking come from an OTA through Nestiz? ----------------
    const channel = SOURCE_TO_CHANNEL[String(booking.source ?? '').trim().toLowerCase()];

    if (booking.nestizBookingId && channel && !weOwnTheNestizBooking(booking)) {
        // It arrived from a platform. Nestiz owns it and refuses to modify a
        // platform booking anyway.
        //
        // Judged by who created the Nestiz record, not by source alone: a
        // Booking.com or Agoda reservation typed into Lemas by hand is pushed
        // up as a direct booking of OURS, and skipping it here meant moving
        // that guest to another room type never reached Nestiz - the old room
        // stayed closed and the new one stayed on sale (S.K Kim, 26 Dec 2026).
        return { send: false, reason: 'booking originated at an OTA through Nestiz' };
    }

    if (channel && booking.icalUid) {
        // An iCal import. Only worth sending while Nestiz does NOT manage that
        // channel for this room type - once connected, Nestiz hears about the
        // reservation from the platform itself.
        const connected = (roomType.channels ?? []).some(
            (c: any) => c.channel === channel && c.status === 'connected'
        );
        if (connected) {
            return { send: false, reason: `${channel} is connected in Nestiz; that reservation arrives through it` };
        }
    } else if (channel && !booking.icalUid && !booking.nestizBookingId) {
        // Source names a platform but nothing imported it - a staff member
        // typed the platform's name on a booking they entered by hand. It is
        // real occupancy Nestiz cannot see, so it is sent, exactly like any
        // other hand-entered stay.
    }

    const listingId = roomType.nestizListingId!;
    const reference = String(booking._id);

    return {
        send: true,
        operation: booking.nestizBookingId ? 'update' : 'create',
        listingId,
        roomTypeId: roomType._id,
        roomTypeLabel: roomType.unitTypeLabel,
        propertyId: property._id,
        ...(booking.nestizBookingId ? { nestizBookingId: booking.nestizBookingId } : {}),
        payload: {
            listing_id: listingId,
            arrival: isoDay(booking.checkIn),
            departure: isoDay(booking.checkOut),
            adults: clampGuests(booking.guests),
            // Required by the API, despite the OpenAPI schema listing only
            // listing_id/arrival/departure as required - a create without it
            // is refused with "422 invalid_request: guest_name (or guest.name)
            // is required". So it is sent, and nothing else about the guest is:
            // no email, no phone, no price. The point of this push is to close
            // nights, not to copy guest records into a third party.
            guest_name: String(booking.guestName ?? '').trim() || 'Lemas booking',
            // Carries our own id back to us as ota_reservation_code, which is
            // how the echo is recognised when this booking returns through the
            // webhook.
            reference,
        },
    };
}

/** Queues an outbound operation. The idempotency key is minted once, here. */
export async function enqueueOutbound(
    kind: NestizOutboxKind,
    payload: Record<string, unknown>,
    refs: { bookingId?: Types.ObjectId | string; propertyId?: Types.ObjectId | string; roomTypeId?: Types.ObjectId | string }
): Promise<void> {
    await NestizOutbox.create({
        kind,
        idempotencyKey: randomUUID(),
        payload,
        ...(refs.bookingId ? { bookingId: refs.bookingId } : {}),
        ...(refs.propertyId ? { propertyId: refs.propertyId } : {}),
        ...(refs.roomTypeId ? { roomTypeId: refs.roomTypeId } : {}),
    });
}

/**
 * Queues whatever Nestiz needs for a stay it has never seen, in the shape it
 * can actually hold: one booking, several consecutive bookings, or closed
 * calendar nights. Returns the shape so callers can report it.
 */
export async function queueOutboundFor(
    booking: BookingLike,
    plan: Extract<OutboundPlan, { send: true }>
): Promise<StayShape> {
    const shape = shapeFor(booking);
    const refs = { bookingId: booking._id, propertyId: plan.propertyId, roomTypeId: plan.roomTypeId };
    // Nights already past cannot be pushed - Nestiz rejects a range ending
    // before yesterday - and protecting them would achieve nothing anyway.
    const today = todayInColombo();

    if (shape === 'closed') {
        const ranges = closedRangesFor(booking.checkIn, booking.checkOut, { closed: true, from: today });
        if (ranges.length === 0) return shape;
        // Deliberately no pushedThrough: this is a closure, not the rolling
        // rate window, and recording it as coverage would stop real rates
        // being sent for those nights.
        await enqueueOutbound('calendar.put', { listingId: plan.listingId, ranges }, refs);
        return shape;
    }

    if (shape === 'split') {
        const pieces = splitStay(booking.checkIn, booking.checkOut, { from: today });
        for (const piece of pieces) {
            await enqueueOutbound('booking.create', {
                ...plan.payload,
                arrival: piece.arrival,
                departure: piece.departure,
                // Each piece carries the same reference, so every one of them
                // echoes back recognisable as this single Lemas booking.
                reference: String(booking._id),
            }, refs);
        }
        return shape;
    }

    await enqueueOutbound('booking.create', plan.payload, refs);
    return shape;
}

/** Queue a create for a booking that qualifies. No-op when it does not. */
export async function queueBookingCreate(booking: BookingLike, mode: NestizMode): Promise<OutboundPlan> {
    const plan = await planOutbound(booking, mode);
    if (!plan.send || plan.operation !== 'create') return plan;
    await queueOutboundFor(booking, plan);
    return plan;
}

/**
 * Queue a change. A room-type change is a cancel plus a create, because a
 * Nestiz booking belongs to one listing and cannot be moved between them.
 */
export async function queueBookingUpdate(booking: BookingLike, mode: NestizMode): Promise<OutboundPlan> {
    const plan = await planOutbound(booking, mode);
    if (!plan.send) return plan;

    if (plan.operation === 'create') {
        // Never sent before - a property only just enabled, or a booking whose
        // first push failed. Create rather than silently skip.
        await queueOutboundFor(booking, plan);
        return plan;
    }

    // A stay that is no longer a single booking cannot be patched into shape:
    // release whatever Nestiz holds and send it again in the right form.
    if (shapeFor(booking) !== 'booking' || (booking.nestizBookingIds?.length ?? 0) > 1 || booking.nestizClosedNights) {
        await queueReleaseOf(booking, { listingId: plan.listingId, roomTypeId: plan.roomTypeId });
        await queueOutboundFor(booking, plan);
        return plan;
    }

    const existing = await Booking.findById(booking._id).select('nestizListingId').lean<any>();
    // The listing a Nestiz booking sits on is fixed, so a move to another room
    // TYPE has to be cancel-then-create. A move to a different unit of the
    // SAME type changes nothing Nestiz can see and is not sent at all.
    //
    // For a hold WE created, an unknown listing is treated as a move too.
    // Holds pushed before the listing was recorded (only the echoed reference
    // marks them ours) would otherwise be patched in place forever and never
    // follow the guest to a new room type. Recreating once stores the
    // listing, so it happens once. A record someone else created in Nestiz is
    // never cancelled on a guess - it keeps being patched as before.
    const previousListing = existing?.nestizListingId as string | undefined;
    const isMove = previousListing
        ? previousListing !== plan.listingId
        : weOwnTheNestizBooking(booking);
    if (isMove) {
        await enqueueOutbound('booking.cancel', { nestizBookingId: plan.nestizBookingId }, {
            bookingId: booking._id, propertyId: plan.propertyId,
        });
        await enqueueOutbound('booking.create', plan.payload, {
            bookingId: booking._id, propertyId: plan.propertyId, roomTypeId: plan.roomTypeId,
        });
        return plan;
    }

    await enqueueOutbound('booking.update', {
        nestizBookingId: plan.nestizBookingId,
        patch: {
            arrival: plan.payload.arrival,
            departure: plan.payload.departure,
            adults: plan.payload.adults,
        },
    }, { bookingId: booking._id, propertyId: plan.propertyId, roomTypeId: plan.roomTypeId });
    return plan;
}

/**
 * Releases everything Nestiz currently holds for this booking, whatever shape
 * it took: one booking, each piece of a split, or the closed nights.
 */
export async function queueReleaseOf(
    booking: BookingLike,
    where: { listingId?: string | undefined; roomTypeId?: Types.ObjectId | undefined }
): Promise<number> {
    const refs = {
        bookingId: booking._id,
        propertyId: booking.propertyId,
        ...(where.roomTypeId ? { roomTypeId: where.roomTypeId } : {}),
    };
    let queued = 0;

    if (booking.nestizClosedNights && where.listingId) {
        const ranges = closedRangesFor(booking.checkIn, booking.checkOut, { closed: false, from: todayInColombo() });
        if (ranges.length > 0) {
            // Only clears the closed flag. Availability is units minus
            // bookings, so a night a real reservation still holds stays
            // unsellable and this cannot resell an occupied room.
            await enqueueOutbound('calendar.put', { listingId: where.listingId, ranges }, refs);
            queued++;
        }
    }

    const ids = booking.nestizBookingIds?.length
        ? booking.nestizBookingIds
        : (booking.nestizBookingId ? [booking.nestizBookingId] : []);
    for (const id of ids) {
        await enqueueOutbound('booking.cancel', { nestizBookingId: id }, refs);
        queued++;
    }
    return queued;
}

/**
 * Whether the Nestiz record for this booking is one WE created.
 *
 * `source` cannot answer this. A booking can carry source "booking.com"
 * because Lemas imported it from Booking.com's iCal feed and then pushed it
 * up itself - in which case Nestiz holds it as a direct booking of ours and
 * will happily cancel it. Judging by source refused exactly those, so the
 * nights they held could never be released from Lemas: that is what stranded
 * 32 nights on the Bungalow on 2 December 2026.
 *
 * Two markers, either of which settles it:
 *  - nestizListingId, written only by the outbox worker when it creates a
 *    booking in Nestiz on our behalf;
 *  - otaReservationCode equal to this booking's own id, because that is the
 *    `reference` we send and Nestiz echoes back. A reservation that really
 *    came from a platform carries the platform's code there instead.
 */
export function weOwnTheNestizBooking(booking: BookingLike & { nestizListingId?: string | null }): boolean {
    if (booking.nestizListingId) return true;
    return Boolean(booking.otaReservationCode) && String(booking.otaReservationCode) === String(booking._id);
}

/**
 * Why a booking cannot be moved to `newUnitId`, or null when it can.
 *
 * Only one case is refused: a reservation that really came from a platform
 * through Nestiz, moved to a unit of a DIFFERENT room type. Nestiz keeps such
 * a reservation on the room type the guest booked and will not let anyone
 * move it, so after the move Lemas would show the new room taken while every
 * platform still sells it - and the booked room type would stay closed with
 * nobody in it. Moving it within its own room type, or moving a booking that
 * Lemas pushed up itself, is always fine: those sync.
 */
export async function roomTypeMoveBlockedReason(
    bookingId: unknown,
    newUnitId: unknown
): Promise<string | null> {
    if (!newUnitId || !bookingId) return null;
    const booking = await Booking.findById(bookingId)
        .select('unitId source status nestizBookingId nestizListingId otaReservationCode')
        .lean<(BookingLike & { _id: Types.ObjectId }) | null>();
    if (!booking?.nestizBookingId || isCancelled(booking.status)) return null;
    if (weOwnTheNestizBooking(booking)) return null;
    if (!booking.unitId || String(booking.unitId) === String(newUnitId)) return null;

    const [from, to] = await Promise.all([
        Unit.findById(booking.unitId).select('type').lean<{ type?: string } | null>(),
        Unit.findById(newUnitId).select('type').lean<{ type?: string } | null>(),
    ]);
    if (!from || !to) return null;
    if (roomTypeSlug(from.type) === roomTypeSlug(to.type)) return null;

    const site = String(booking.source ?? '').trim() || 'the booking site';
    return `This reservation came in from ${site} through the channel manager as a ${from.type}, `
        + `and it can't be moved to a ${to.type} yet: the ${to.type} would stay on sale on every platform. `
        + `Pick another ${from.type}, or move a booking that was entered in Lemas instead.`;
}

/** Queue a cancel. Only meaningful for a booking Nestiz actually holds for us. */
export async function queueBookingCancel(
    booking: BookingLike & { nestizListingId?: string | null },
    mode: NestizMode
): Promise<OutboundPlan> {
    if (!booking.nestizBookingId) {
        return { send: false, reason: 'booking was never sent to Nestiz' };
    }
    // A reservation that genuinely came from a platform is cancelled there,
    // not here - Nestiz answers 409 not_direct. But one WE pushed up is ours
    // to release however its source reads.
    if (!weOwnTheNestizBooking(booking)) {
        return { send: false, reason: 'this Nestiz booking came from the platform; cancel it there' };
    }
    const property = await Property.findById(booking.propertyId)
        .select('title nestizEnabled nestizMode nestizPropertyId')
        .lean<{ nestizEnabled?: boolean; nestizMode?: string; nestizPropertyId?: string } | null>();
    if (!property?.nestizEnabled || !isUsableInMode(property, property.nestizPropertyId, mode)) {
        return { send: false, reason: 'property is not Nestiz-enabled in this mode' };
    }

    // Every piece of a split, and the closed nights of a block - not just the
    // first id. Releasing one of three pieces would leave two thirds of the
    // stay closed on every platform with nothing left pointing at them.
    //
    // The listing is only needed to reopen closed nights; cancelling a
    // booking needs just its id, so a stay whose listing can no longer be
    // resolved still gets released.
    const roomType = booking.nestizListingId
        ? await NestizRoomType.findOne({ nestizListingId: booking.nestizListingId })
        : null;
    const queued = await queueReleaseOf(booking, {
        ...(booking.nestizListingId ? { listingId: booking.nestizListingId } : {}),
        ...(roomType ? { roomTypeId: roomType._id } : {}),
    });
    return { send: false, reason: `queued ${queued} release(s)` };
}

export type BackfillResult = {
    considered: number;
    queued: number;
    alreadySent: number;
    /** Already in the queue from an earlier press, not queued again. */
    alreadyQueued: number;
    skipped: { reason: string; count: number }[];
};

/**
 * Sends every current and future qualifying booking of a property.
 *
 * This has to run BEFORE a platform is activated at go-live. Activating first
 * would open the whole calendar for sale with none of Lemas's existing
 * reservations known to Nestiz, and the first few hours would sell rooms that
 * are already occupied.
 *
 * Idempotent: a booking that already carries a nestizBookingId is counted and
 * skipped, so running it twice sends nothing the second time.
 */
export async function backfillProperty(propertyId: string, mode: NestizMode, today = new Date()): Promise<BackfillResult> {
    const from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    const bookings = await Booking.find({
        propertyId,
        // A stay checking out today has no nights left to protect, and Nestiz
        // refuses it as "already over" - which then sits in the queue as a
        // failure and blocks activation.
        checkOut: { $gt: from },
        status: { $not: /^cancel/i },
    }).sort({ checkIn: 1 }).lean<BookingLike[]>();

    const result: BackfillResult = {
        considered: bookings.length, queued: 0, alreadySent: 0, alreadyQueued: 0, skipped: [],
    };
    const reasons = new Map<string, number>();

    // Everything this property already has in flight or sent. Checking only
    // nestizBookingId is not enough: that id is written when the WORKER
    // succeeds, so pressing the button twice before the queue drains re-queues
    // every booking still waiting - and the platform then refuses the second
    // copy with "already booked". That is what produced four of the seven
    // failed rows on the Bungalow on 2 December 2026.
    const inFlight = new Set(
        (await NestizOutbox.find({
            propertyId,
            kind: 'booking.create',
            status: { $in: ['pending', 'done'] },
            bookingId: { $ne: null },
        }).select('bookingId').lean<{ bookingId?: Types.ObjectId }[]>())
            .map((row) => String(row.bookingId))
    );

    for (const booking of bookings) {
        if (booking.nestizBookingId) { result.alreadySent++; continue; }
        if (inFlight.has(String(booking._id))) { result.alreadyQueued++; continue; }
        const plan = await planOutbound(booking, mode);
        if (!plan.send) {
            reasons.set(plan.reason, (reasons.get(plan.reason) ?? 0) + 1);
            continue;
        }
        await enqueueOutbound('booking.create', plan.payload, {
            bookingId: booking._id, propertyId: plan.propertyId, roomTypeId: plan.roomTypeId,
        });
        inFlight.add(String(booking._id));
        result.queued++;
    }

    result.skipped = [...reasons.entries()].map(([reason, count]) => ({ reason, count }));
    // Room types sold whole hold their nights together, not per booking.
    result.queued += await queueOccupancyForProperty(propertyId);
    return result;
}
