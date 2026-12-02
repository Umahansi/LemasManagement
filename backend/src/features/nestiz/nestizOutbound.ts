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
import { isoDay } from './nestizSync';
import type { NestizMode } from './nestizClient';
import { randomUUID } from 'crypto';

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

    // --- did this booking come from an OTA through Nestiz? ----------------
    const channel = SOURCE_TO_CHANNEL[String(booking.source ?? '').trim().toLowerCase()];

    if (booking.nestizBookingId && channel) {
        // It arrived from a platform. Nestiz owns it and refuses to modify a
        // platform booking anyway.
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

/** Queue a create for a booking that qualifies. No-op when it does not. */
export async function queueBookingCreate(booking: BookingLike, mode: NestizMode): Promise<OutboundPlan> {
    const plan = await planOutbound(booking, mode);
    if (!plan.send || plan.operation !== 'create') return plan;
    await enqueueOutbound('booking.create', plan.payload, {
        bookingId: booking._id, propertyId: plan.propertyId, roomTypeId: plan.roomTypeId,
    });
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
        // Never sent before - a property only just enabled, or a booking that
        // failed its first push. Create rather than silently skip.
        await enqueueOutbound('booking.create', plan.payload, {
            bookingId: booking._id, propertyId: plan.propertyId, roomTypeId: plan.roomTypeId,
        });
        return plan;
    }

    const existing = await Booking.findById(booking._id).select('nestizListingId').lean<any>();
    // The listing a Nestiz booking sits on is fixed, so a move to another room
    // TYPE has to be cancel-then-create. A move to a different unit of the
    // SAME type changes nothing Nestiz can see and is not sent at all.
    const previousListing = existing?.nestizListingId as string | undefined;
    if (previousListing && previousListing !== plan.listingId) {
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

/** Queue a cancel. Only meaningful for a booking Nestiz actually holds for us. */
export async function queueBookingCancel(booking: BookingLike, mode: NestizMode): Promise<OutboundPlan> {
    if (!booking.nestizBookingId) {
        return { send: false, reason: 'booking was never sent to Nestiz' };
    }
    // An OTA booking is cancelled on the platform, not by us - Nestiz answers
    // 409 not_direct.
    if (SOURCE_TO_CHANNEL[String(booking.source ?? '').trim().toLowerCase()]) {
        return { send: false, reason: 'booking originated at an OTA; cancel it there' };
    }
    const property = await Property.findById(booking.propertyId)
        .select('title nestizEnabled nestizMode nestizPropertyId')
        .lean<{ nestizEnabled?: boolean; nestizMode?: string; nestizPropertyId?: string } | null>();
    if (!property?.nestizEnabled || !isUsableInMode(property, property.nestizPropertyId, mode)) {
        return { send: false, reason: 'property is not Nestiz-enabled in this mode' };
    }

    await enqueueOutbound('booking.cancel', { nestizBookingId: booking.nestizBookingId }, {
        bookingId: booking._id, propertyId: booking.propertyId,
    });
    return { send: false, reason: 'queued cancel' };
}

export type BackfillResult = {
    considered: number;
    queued: number;
    alreadySent: number;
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
        checkOut: { $gte: from },
        status: { $not: /^cancel/i },
    }).sort({ checkIn: 1 }).lean<BookingLike[]>();

    const result: BackfillResult = { considered: bookings.length, queued: 0, alreadySent: 0, skipped: [] };
    const reasons = new Map<string, number>();

    for (const booking of bookings) {
        if (booking.nestizBookingId) { result.alreadySent++; continue; }
        const plan = await planOutbound(booking, mode);
        if (!plan.send) {
            reasons.set(plan.reason, (reasons.get(plan.reason) ?? 0) + 1);
            continue;
        }
        await enqueueOutbound('booking.create', plan.payload, {
            bookingId: booking._id, propertyId: plan.propertyId, roomTypeId: plan.roomTypeId,
        });
        result.queued++;
    }

    result.skipped = [...reasons.entries()].map(([reason, count]) => ({ reason, count }));
    return result;
}
