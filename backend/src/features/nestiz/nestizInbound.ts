// Turning a Nestiz booking into a Lemas booking.
//
// One function for both arrival routes: the webhook (fast, may be missed) and
// the poller (slower, never misses). They must agree exactly, so neither owns
// any logic - both hand the same payload to processNestizBooking, which is
// idempotent and can be called with the same booking any number of times.
//
// The four things this file exists to get right:
//
//  1. Never create a duplicate. Three separate guards, because each catches a
//     case the others miss: the stored nestizBookingId (exact repeat), the
//     reference echo (a direct booking we ourselves pushed up), and the
//     go-live merge (a reservation Lemas already has from iCal).
//
//  2. Never apply a stale version. Webhook deliveries can arrive out of
//     order, so a payload is applied only when its revision is strictly
//     higher than the one held.
//
//  3. Never drop a booking. If no physical room is free the reservation is
//     still saved, flagged, and alerted on. A dropped booking is a guest
//     turning up to no room; a flagged overbooking is a problem someone can
//     actually solve.
//
//  4. Never push back. Nothing here writes to the outbox (it is only read, to
//     tell a cancellation Lemas sent from one made elsewhere). A booking that came
//     from Nestiz must not be sent to Nestiz, or the two sides would bounce
//     the same stay between them forever.

import mongoose, { type Types } from 'mongoose';
import Booking from '../bookings/Booking';
import { recordAudit, systemActor } from '../audit/audit';
import { auditBookingCancelled, auditBookingCreated, auditBookingUpdated } from '../audit/bookingAudit';
import Property from '../properties/property';
import Unit from '../properties/Unit';
import { isUnitAvailable } from '../properties/availability';
import { roomTypeSlug } from '../properties/directIcalExport';
import { notifySyncChanges } from '../channels/syncNotifications';
import NestizRoomType from './NestizRoomType';
import { linkSameReservation } from '../bookings/sameReservation';
import NestizOutbox from './NestizOutbox';
import { enqueueOutbound, weOwnTheNestizBooking } from './nestizOutbound';
import { isOccupancyHold, syncCompanionsFor, unitsOfType } from './nestizWholeUnit';
import { afterBookingSaved } from './nestizBookingHooks';
import type { NestizMode } from './nestizClient';

/** Nestiz `platform` -> Lemas `source`. */
export const PLATFORM_TO_SOURCE: Record<string, string> = {
    booking: 'booking.com',
    airbnb: 'airbnb',
    expedia: 'expedia',
    agoda: 'agoda',
    vrbo: 'vrbo',
    google: 'google',
    direct: 'direct',
    other: 'other',
};

/** Sources an iCal-imported OTA reservation can already be sitting under. */
const OTA_SOURCES = ['booking.com', 'airbnb', 'expedia', 'agoda', 'vrbo', 'google', 'other'];

export type NestizGuest = {
    name?: string | null;
    email?: string | null;
    phone?: string | null;
    country?: string | null;
};

export type NestizBookingPayload = {
    id: string;
    object?: string;
    platform?: string;
    listing_id?: string;
    property_id?: string;
    status?: string;
    arrival?: string;
    departure?: string;
    nights?: number;
    guest?: NestizGuest | null;
    guest_name?: string | null;
    adults?: number | null;
    children?: number | null;
    infants?: number | null;
    rooms?: number | null;
    amount?: number | null;
    /** Worked out by Nestiz for every platform; see salesAmount(). */
    totals?: { guest_total?: number | null; host_payout?: number | null } | null;
    currency?: string | null;
    ota_reservation_code?: string | null;
    notes?: string | null;
    revision?: number;
};

/**
 * The sale: what the guest paid, commission included. That is the figure a
 * booking is recorded at in Lemas (the income reports count sales).
 *
 * `amount` is not that. Nestiz documents it as the host payout for Agoda,
 * Airbnb and prepaid Trip.com, and Booking.com reservations came in at the
 * payout too (the price after commission). So Nestiz's `totals.guest_total`,
 * worked out the same way for every platform, comes first, for all of them.
 * `amount` is only the fallback for when Nestiz could not work it out.
 */
export function salesAmount(payload: Pick<NestizBookingPayload, 'amount' | 'totals'>): number | undefined {
    const gross = payload.totals?.guest_total;
    if (typeof gross === 'number' && Number.isFinite(gross) && gross > 0) return gross;
    return typeof payload.amount === 'number' && Number.isFinite(payload.amount) ? payload.amount : undefined;
}

export type InboundAction =
    | 'created' | 'updated' | 'cancelled' | 'merged'
    | 'echo-ignored' | 'stale-ignored' | 'unmapped' | 'needs-review';

export type InboundResult = {
    action: InboundAction;
    bookingId?: string;
    message?: string;
    needsAttention?: boolean;
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const asDay = (value: string | undefined | null): Date | undefined => {
    if (!value) return undefined;
    const date = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
    return Number.isNaN(date.getTime()) ? undefined : date;
};

/** Nights the payload covers, from its own dates rather than its `nights` field. */
const nightsOf = (payload: NestizBookingPayload): number => {
    const a = asDay(payload.arrival);
    const d = asDay(payload.departure);
    if (!a || !d) return 0;
    return Math.round((d.getTime() - a.getTime()) / MS_PER_DAY);
};

const guestCount = (payload: NestizBookingPayload): number | undefined => {
    const adults = Number(payload.adults ?? 0);
    const children = Number(payload.children ?? 0);
    const total = adults + children;   // infants need no bed, so they are not a head count here
    return total > 0 ? total : undefined;
};

const guestName = (payload: NestizBookingPayload, source: string): string => {
    const name = payload.guest?.name ?? payload.guest_name;
    if (name && String(name).trim()) return String(name).trim();
    // Matches what the iCal syncs already produce, so a nameless reservation
    // reads the same however it arrived.
    const label = source === 'booking.com' ? 'Booking.com' : source.charAt(0).toUpperCase() + source.slice(1);
    return `${label} Guest`;
};

/**
 * A free physical room of the given type, or null.
 *
 * Nestiz only ever says "a Deluxe Room", never which one - it tracks a count,
 * not an inventory - so the physical room has to be chosen here, the same way
 * the iCal sync has always done it.
 */
async function findFreeUnitOfType(
    propertyId: Types.ObjectId | string,
    unitTypeSlug: string,
    checkIn: Date,
    checkOut: Date,
    excludeBookingId?: string
): Promise<Types.ObjectId | null> {
    const units = await Unit.find({ propertyId, status: 'Active' })
        .select('_id type').lean<{ _id: Types.ObjectId; type?: string }[]>();
    for (const unit of units) {
        if (roomTypeSlug(unit.type) !== unitTypeSlug) continue;
        if (await isUnitAvailable(unit._id, checkIn, checkOut, excludeBookingId)) return unit._id;
    }
    return null;
}

/**
 * The reservation Lemas may already hold for this stay, imported from iCal
 * before Nestiz took the channel over.
 *
 * This is the whole point of the go-live merge. On the day the Bungalow
 * switches, Nestiz redelivers every Booking.com reservation Lemas already has
 * sitting there with an icalUid, no guest name and no price. Without this
 * every one of them would be created a second time, and the property would
 * look doubly booked for weeks.
 *
 * Matched on property plus exact dates, because that is all an iCal
 * reservation carries - it has no reservation code and no guest to match on.
 * Exactly one candidate is merged; several is reported rather than guessed at,
 * since merging the wrong one attaches a real guest's details to someone
 * else's stay.
 */
export async function findMergeCandidates(
    propertyId: Types.ObjectId | string,
    checkIn: Date,
    checkOut: Date
) {
    return Booking.find({
        propertyId,
        checkIn,
        checkOut,
        source: { $in: OTA_SOURCES.map((source) => new RegExp(`^${source.replace('.', '\\.')}$`, 'i')) },
        // In MongoDB `null` matches a missing field as well as an explicit
        // null, which is precisely "never been near Nestiz".
        nestizBookingId: null,
        // The other rooms of a villa a platform rented whole carry its source
        // and dates but are not reservations of their own.
        wholeUnitOf: null,
        status: { $not: /^cancelled$/i },
    }).sort({ createdAt: 1 });
}

export type ProcessOptions = {
    mode: NestizMode;
    /** Suppress the staff push - used when replaying a backlog. */
    quiet?: boolean;
};

/**
 * Apply one Nestiz booking to Lemas. Idempotent.
 */
export async function processNestizBooking(
    payload: NestizBookingPayload,
    options: ProcessOptions
): Promise<InboundResult> {
    if (!payload?.id) return { action: 'unmapped', message: 'payload had no booking id' };

    const revision = Number(payload.revision ?? 1);
    const platform = String(payload.platform ?? 'other').toLowerCase();
    const source = PLATFORM_TO_SOURCE[platform] ?? 'other';
    const reference = payload.ota_reservation_code ? String(payload.ota_reservation_code) : undefined;
    // Who the audit log says made the change: the platform, by way of Nestiz.
    const viaChannelManager = () => systemActor(`${sourceLabel(source)} via channel manager`);

    // --- which Lemas property and room type is this? ----------------------
    const roomType = payload.listing_id
        ? await NestizRoomType.findOne({ nestizListingId: payload.listing_id })
        : null;
    if (!roomType) {
        // Deliberately not an error: a listing we do not know about may belong
        // to another property that is not enabled yet. Logged and skipped, so
        // the cursor still advances rather than wedging on it forever.
        return { action: 'unmapped', message: `no room type mapped to listing ${payload.listing_id}` };
    }
    if (roomType.nestizMode !== options.mode) {
        return { action: 'unmapped', message: `room type ${roomType.unitTypeLabel} belongs to ${roomType.nestizMode} mode, key is ${options.mode}` };
    }

    const property = await Property.findById(roomType.propertyId)
        .select('title nestizEnabled nestizMode').lean<{ _id: Types.ObjectId; title: string; nestizEnabled?: boolean; nestizMode?: string } | null>();
    if (!property) return { action: 'unmapped', message: 'mapped property no longer exists' };
    if (!property.nestizEnabled) {
        return { action: 'unmapped', message: `${property.title} is not Nestiz-enabled` };
    }
    if (property.nestizMode !== options.mode) {
        return { action: 'unmapped', message: `${property.title} was created in ${property.nestizMode} mode, key is ${options.mode}` };
    }

    const checkIn = asDay(payload.arrival);
    const checkOut = asDay(payload.departure);
    const cancelled = String(payload.status ?? '').toLowerCase() === 'cancelled';

    // --- guard 0: one of our own villa holds coming back -------------------
    // A room type sold whole is closed with holds that belong to no booking
    // (nestizWholeUnit.ts). Their echo must not become a reservation.
    if (platform === 'direct' && await isOccupancyHold(payload.id, reference)) {
        return { action: 'echo-ignored', message: `our own occupancy hold ${payload.id}; ignored` };
    }

    // --- guard 1: have we seen this exact Nestiz booking before? ----------
    const known = await Booking.findOne({ nestizBookingId: payload.id });

    // --- guard 2: is this a direct booking we pushed up ourselves? --------
    // It comes back to us as platform "direct" carrying our own _id in
    // ota_reservation_code, because that is what we sent as `reference`.
    // Without this it would be imported as a brand new reservation on top of
    // the one it came from.
    if (!known && platform === 'direct' && reference && mongoose.Types.ObjectId.isValid(reference)) {
        const ours = await Booking.findById(reference);
        if (ours && cancelled) {
            // A hold of ours that Lemas no longer points at, now cancelled:
            // the old half of a room-type move, or the release of a booking
            // already cancelled here. Linking it back would put a dead id on
            // the booking, and copying the cancellation would cancel a guest
            // who has simply moved room.
            return {
                action: 'echo-ignored',
                bookingId: String(ours._id),
                message: `a cancelled hold ${payload.id} of our booking ${reference} came back; ignored`,
            };
        }
        if (ours) {
            await Booking.updateOne({ _id: ours._id }, {
                $set: {
                    nestizRevision: revision,
                    ...(reference ? { otaReservationCode: reference } : {}),
                },
            });
            // Only fills an empty slot. The outbox stores the id itself when
            // the create returns; this echo can arrive first, or after a
            // newer hold already took the slot, and must not overwrite it.
            await Booking.updateOne(
                { _id: ours._id, $or: [{ nestizBookingId: null }, { nestizBookingId: { $exists: false } }] },
                { $set: { nestizBookingId: payload.id } }
            );
            return {
                action: 'echo-ignored',
                bookingId: String(ours._id),
                message: `our own direct booking ${reference} came back from Nestiz; linked, not recreated`,
            };
        }
        // Ours, but since deleted in Lemas. Importing it would bring back a
        // booking staff removed, as a second copy of the stay.
        if (!cancelled) {
            return {
                action: 'needs-review',
                message: `Nestiz still holds booking ${payload.id} (${payload.arrival} - ${payload.departure}), which was deleted in Lemas; release it with release-orphans`,
            };
        }
    }

    // --- an already-known booking: update, cancel, or ignore as stale -----
    if (known) {
        const storedRevision = Number(known.nestizRevision ?? 0);
        if (revision <= storedRevision) {
            return {
                action: 'stale-ignored',
                bookingId: String(known._id),
                message: `revision ${revision} is not newer than the stored ${storedRevision}`,
            };
        }

        if (cancelled && platform === 'direct' && weOwnTheNestizBooking(known as never)) {
            // One of OUR holds was cancelled, and this booking still points at
            // it. A Lemas booking is never cancelled from here: Lemas is where
            // its guest lives, and the hold is only how the room stays closed.
            // Usually Lemas cancelled the hold itself (a room-type move whose
            // notice beat the outbox's own bookkeeping) and there is nothing
            // to do but let go of the id. If not, someone cancelled it in
            // Nestiz, the room is on sale again while the guest is still
            // coming, and staff have to know.
            const ourOwnCancel = await NestizOutbox.exists({
                kind: 'booking.cancel', 'payload.nestizBookingId': payload.id,
            });
            const remaining = (known.nestizBookingIds ?? []).filter((x: string) => x !== payload.id);
            await Booking.updateOne({ _id: known._id }, {
                $pull: { nestizBookingIds: payload.id },
                ...(remaining[0] ? { $set: { nestizBookingId: remaining[0] } } : { $unset: { nestizBookingId: '' } }),
            });
            if (!ourOwnCancel && !/^cancel/i.test(String(known.status ?? ''))) {
                await Booking.updateOne({ _id: known._id }, {
                    $set: {
                        needsAttention: true,
                        attentionReason: 'Its hold in the channel manager was cancelled outside Lemas - this room may be on sale again. Save the booking to send it again.',
                    },
                });
                recordAudit({
                    propertyId: property._id,
                    category: 'channel',
                    action: 'channel.hold-cancelled-outside',
                    summary: `The channel manager hold for ${known.guestName ?? 'a booking'} was cancelled outside Lemas - the room may be on sale again`,
                    actor: systemActor('Channel manager'),
                    target: { type: 'booking', id: known._id, label: String(known.guestName ?? '') },
                });
            }
            return {
                action: 'echo-ignored',
                bookingId: String(known._id),
                message: ourOwnCancel
                    ? `our own cancelled hold ${payload.id}; unlinked`
                    : `our hold ${payload.id} was cancelled outside Lemas; unlinked and flagged`,
            };
        }

        if (cancelled) {
            await Booking.updateOne({ _id: known._id }, {
                $set: { status: 'Cancelled', cancelledAt: new Date(), nestizRevision: revision },
            });
            auditBookingCancelled(viaChannelManager(), known, { why: 'cancelled on the platform' });
            await wholeUnitFollowUp(known._id, property._id);
            // The unit is freed implicitly: every availability query excludes
            // cancelled bookings, so nothing has to be unset.
            if (!options.quiet) {
                notifySyncChanges({
                    propertyId: property._id, propertyTitle: property.title,
                    siteLabel: sourceLabel(source), created: [], cancelled: 1,
                });
            }
            return { action: 'cancelled', bookingId: String(known._id) };
        }

        const update: Record<string, unknown> = { nestizRevision: revision };
        const datesChanged = Boolean(
            checkIn && checkOut
            && (known.checkIn.getTime() !== checkIn.getTime() || known.checkOut.getTime() !== checkOut.getTime())
        );
        if (checkIn) update.checkIn = checkIn;
        if (checkOut) update.checkOut = checkOut;
        const guests = guestCount(payload);
        if (guests !== undefined) update.guests = guests;
        if (payload.guest?.name) update.guestName = String(payload.guest.name).trim();
        if (payload.guest?.email) update.guestEmail = String(payload.guest.email);
        if (payload.guest?.phone) update.guestPhone = String(payload.guest.phone);
        if (payload.guest?.country) update.guestCountry = String(payload.guest.country);
        const sale = salesAmount(payload);
        if (sale !== undefined) {
            update.amountUSD = sale;
            update.totalPrice = sale;
            const n = nightsOf(payload);
            if (n > 0) update.pricePerNight = sale / n;
        }
        if (reference) update.otaReservationCode = reference;

        // Dates moved, so the room it was in may now be taken by someone else.
        if (datesChanged && checkIn && checkOut) {
            const stillFree = known.unitId
                ? await isUnitAvailable(known.unitId, checkIn, checkOut, String(known._id))
                : false;
            if (!stillFree) {
                const unitId = await findFreeUnitOfType(property._id, roomType.unitTypeSlug, checkIn, checkOut, String(known._id));
                if (unitId) {
                    update.unitId = unitId;
                    update.needsAttention = false;
                    update.attentionReason = null;
                } else {
                    // Keep the booking and the new dates; flag the clash.
                    update.needsAttention = true;
                    update.attentionReason = `Moved to ${payload.arrival}-${payload.departure} but no ${roomType.unitTypeLabel} is free`;
                }
            }
        }

        await Booking.updateOne({ _id: known._id }, { $set: update });
        auditBookingUpdated(viaChannelManager(), known, { ...known.toObject(), ...update }, 'changed on the platform');
        await wholeUnitFollowUp(known._id, property._id);
        return {
            action: 'updated',
            bookingId: String(known._id),
            ...(update.needsAttention ? { needsAttention: true } : {}),
            ...(datesChanged ? { message: 'dates changed, unit re-checked' } : {}),
        };
    }

    // A cancellation for something we never had is nothing to do.
    if (cancelled) {
        return { action: 'stale-ignored', message: `cancellation for unknown booking ${payload.id}` };
    }

    if (!checkIn || !checkOut || checkOut <= checkIn) {
        return { action: 'unmapped', message: `booking ${payload.id} has unusable dates (${payload.arrival} - ${payload.departure})` };
    }

    // --- another booking with the same platform code? ---------------------
    // Either another room of the same reservation, or the new half of a
    // room-type change. They look identical here, so the first one is never
    // cancelled on a guess: if it was a room change, Nestiz sends the old
    // half's own cancellation, which is handled above.
    const linkRooms = async () => {
        if (reference && platform !== 'direct') await linkSameReservation(property._id, reference, checkIn, checkOut);
    };

    // --- guard 3b: the same reservation, already in Lemas by its number -----
    // Imported from the platform's own reservation list, or typed in by hand
    // with the booking number, before the channel manager could send it. If
    // Lemas pushed it up as a hold of its own, the platform now holds the
    // nights itself, so the hold is released and the booking becomes the
    // platform's. Never a second copy of the guest.
    if (reference && platform !== 'direct') {
        const adopted = await adoptByReservationNumber(payload, property._id, source, reference, revision);
        if (adopted) {
            await linkRooms();
            await wholeUnitFollowUp(adopted, property._id);
            return {
                action: 'merged',
                bookingId: String(adopted),
                message: `matched to the Lemas booking already holding ${sourceLabel(source)} reservation ${reference}`,
            };
        }
    }

    // --- guard 4: the go-live merge --------------------------------------
    const candidates = await findMergeCandidates(property._id, checkIn, checkOut);
    if (candidates.length > 1) {
        return {
            action: 'needs-review',
            message: `${candidates.length} existing bookings for ${property.title} match ${payload.arrival}-${payload.departure}; `
                + `attach Nestiz booking ${payload.id} by hand rather than risk merging the wrong one`,
        };
    }

    const guests = guestCount(payload);
    const sale = salesAmount(payload);
    const commonFields: Record<string, unknown> = {
        nestizBookingId: payload.id,
        nestizRevision: revision,
        source,
        status: 'Confirmed',
        guestName: guestName(payload, source),
        ...(payload.guest?.email ? { guestEmail: String(payload.guest.email) } : {}),
        ...(payload.guest?.phone ? { guestPhone: String(payload.guest.phone) } : {}),
        ...(payload.guest?.country ? { guestCountry: String(payload.guest.country) } : {}),
        ...(guests !== undefined ? { guests } : {}),
        // The OTAs are priced in USD. amountLKR is deliberately left alone:
        // Lemas has no exchange rate anywhere, and inventing one would put a
        // made-up number in the income reports. Staff fill LKR in by hand, as
        // they already do for every iCal-synced reservation.
        currency: 'USD',
        ...(sale !== undefined ? { amountUSD: sale } : {}),
        // Also written as the booking's own price, not just as money received.
        // Without these the booking has no price at all, and the booking form
        // falls back to the unit's rate - which is in LKR - while the booking
        // says USD. A $261.78 reservation then reads as "USD 60,000", which is
        // what the Bungalow's first live booking showed.
        //
        // The sale, commission included - see salesAmount().
        ...(sale !== undefined
            ? {
                totalPrice: sale,
                ...(nightsOf(payload) > 0 ? { pricePerNight: sale / nightsOf(payload) } : {}),
            }
            : {}),
        ...(reference ? { otaReservationCode: reference } : {}),
        ...(payload.notes ? { notes: String(payload.notes).slice(0, 2000) } : {}),
    };

    if (candidates.length === 1) {
        const existing = candidates[0]!;
        // Merge rather than create: same stay, now with the details iCal could
        // never carry. The icalUid is left in place on purpose - it is the
        // record of where the booking originally came from, and clearing it
        // would let the iCal cleanup pass treat the row as foreign.
        const mergedFields = {
            ...commonFields,
            // Do not overwrite a name staff may have corrected by hand
            // with a generic placeholder.
            guestName: payload.guest?.name ? String(payload.guest.name).trim() : existing.guestName,
        };
        await Booking.updateOne({ _id: existing._id }, { $set: mergedFields });
        auditBookingUpdated(
            viaChannelManager(),
            existing,
            { ...(typeof (existing as { toObject?: unknown }).toObject === 'function' ? (existing as { toObject: () => object }).toObject() : existing), ...mergedFields },
            'matched to the platform reservation',
        );
        await linkRooms();
        await wholeUnitFollowUp(existing._id, property._id);
        return {
            action: 'merged',
            bookingId: String(existing._id),
            message: `merged into the existing ${existing.source} booking for ${payload.arrival}-${payload.departure}`,
        };
    }

    // --- create -----------------------------------------------------------
    const unitId = roomType.soldWhole
        ? await firstFreeInOrder(property._id, roomType.unitTypeSlug, checkIn, checkOut)
        : await findFreeUnitOfType(property._id, roomType.unitTypeSlug, checkIn, checkOut);
    const overbooked = unitId === null;

    const created = await Booking.create({
        propertyId: property._id,
        ...(unitId ? { unitId } : {}),
        checkIn,
        checkOut,
        ...commonFields,
        ...(overbooked
            ? {
                // Saved anyway. A dropped booking is a guest arriving to no
                // room; a flagged one is a problem someone can still fix.
                needsAttention: true,
                attentionReason: `No ${roomType.unitTypeLabel} was free for ${payload.arrival}-${payload.departure} - possible overbooking`,
            }
            : {}),
    });
    await linkRooms();
    await wholeUnitFollowUp(created._id, property._id);
    auditBookingCreated(viaChannelManager(), [created], {
        why: overbooked ? `no ${roomType.unitTypeLabel} was free, left unassigned (possible overbooking)` : 'new reservation from the platform',
    });

    if (!options.quiet) {
        notifySyncChanges({
            propertyId: property._id,
            propertyTitle: property.title,
            siteLabel: overbooked ? `${sourceLabel(source)} (NO ROOM FREE)` : sourceLabel(source),
            created: [{ bookingId: created._id, checkIn, checkOut }],
            cancelled: 0,
        });
    }

    return {
        action: 'created',
        bookingId: String(created._id),
        ...(overbooked ? { needsAttention: true } : {}),
    };
}

/**
 * Links a platform reservation to the Lemas booking that already carries its
 * number, releasing any hold Lemas had sent for it. Returns that booking's id,
 * or null when there is none to link.
 */
async function adoptByReservationNumber(
    payload: NestizBookingPayload,
    propertyId: Types.ObjectId,
    source: string,
    reference: string,
    revision: number,
): Promise<Types.ObjectId | null> {
    const candidates = await Booking.find({
        propertyId,
        otaReservationCode: reference,
        status: { $not: /^cancel/i },
        wholeUnitOf: null,
    }).sort({ createdAt: 1 });
    // One not already linked to a platform booking of its own. A reservation
    // of several rooms arrives as several of these, one per room type.
    const booking = candidates.find((b) => !b.nestizBookingId || weOwnTheNestizBooking(b as never));
    if (!booking) return null;

    const before = booking.toObject();
    const ours = weOwnTheNestizBooking(booking as never)
        ? (booking.nestizBookingIds?.length ? [...booking.nestizBookingIds] : (booking.nestizBookingId ? [booking.nestizBookingId] : []))
        : [];
    const set: Record<string, unknown> = { nestizBookingId: payload.id, nestizRevision: revision };
    if (payload.guest?.email && !booking.guestEmail) set.guestEmail = String(payload.guest.email);
    if (payload.guest?.phone && !booking.guestPhone) set.guestPhone = String(payload.guest.phone);
    if (payload.guest?.country && !booking.guestCountry) set.guestCountry = String(payload.guest.country);
    if (payload.guest?.name && /guest$/i.test(String(booking.guestName ?? ''))) set.guestName = String(payload.guest.name).trim();
    await Booking.updateOne({ _id: booking._id }, { $set: set, $unset: { nestizBookingIds: '', nestizListingId: '' } });
    for (const id of ours) {
        await enqueueOutbound('booking.cancel', { nestizBookingId: id }, { bookingId: booking._id, propertyId });
    }
    auditBookingUpdated(systemActor(`${sourceLabel(source)} via channel manager`), before as never, { ...before, ...set } as never,
        'matched to the platform reservation by its booking number');
    return booking._id as Types.ObjectId;
}

/** A room type sold whole: the guest goes in its first room by name ("Deluxe Villa 1"), the rest are blocked. */
async function firstFreeInOrder(propertyId: Types.ObjectId, slug: string, checkIn: Date, checkOut: Date): Promise<Types.ObjectId | null> {
    for (const unitId of await unitsOfType(propertyId, slug)) {
        if (await isUnitAvailable(unitId, checkIn, checkOut)) return unitId;
    }
    return null;
}

/**
 * For a room type sold whole: the platform booking takes every room (companion
 * bookings), and the holds are re-worked around it. A no-op for anything else.
 * Never throws - the reservation itself is already saved.
 */
async function wholeUnitFollowUp(bookingId: unknown, propertyId: unknown): Promise<void> {
    try {
        await syncCompanionsFor(bookingId);
        await afterBookingSaved(propertyId);
    } catch (error) {
        console.error('[nestiz] whole-unit follow-up failed:', (error as Error).message);
    }
}

function sourceLabel(source: string): string {
    if (source === 'booking.com') return 'Booking.com';
    return source.charAt(0).toUpperCase() + source.slice(1);
}
