// Pushing a room type's held ranges to Nestiz, and nowhere else - the
// arithmetic and diffing live in nestizRoomsHeld.ts, pure and testable; this
// file is the thin, un-testable shell that actually calls Nestiz and saves
// what it said back.

import type { Types } from 'mongoose';
import NestizRoomType from './NestizRoomType';
import { planHeldSync, type ResolvedHeld, type StoredHold } from './nestizRoomsHeld';
import type { NestizClient } from './nestizClient';

export type HeldSyncResult = {
    created: number;
    cancelled: number;
    unchanged: number;
    errors: string[];
};

/**
 * Cancels whatever is no longer wanted, creates whatever is newly wanted, and
 * records the result. A failed create or cancel is logged and skipped rather
 * than thrown, so one bad night does not stop the rest of the window from
 * being held correctly - the caller sees it in `errors`.
 */
export async function syncHeldBookings(
    client: NestizClient,
    roomType: { _id: Types.ObjectId | string; nestizListingId?: string | null; heldBookings?: StoredHold[] | null },
    desired: ResolvedHeld[]
): Promise<HeldSyncResult> {
    const listingId = roomType.nestizListingId;
    const result: HeldSyncResult = { created: 0, cancelled: 0, unchanged: 0, errors: [] };
    if (!listingId) {
        result.errors.push('no Nestiz listing yet - saved in Lemas only, nothing sent');
        return result;
    }

    const existing = (roomType.heldBookings ?? []) as StoredHold[];
    const plan = planHeldSync(desired, existing);
    result.unchanged = plan.keep.length;

    const survivors: StoredHold[] = [...plan.keep];

    for (const stale of plan.cancel) {
        try {
            await client.cancelBooking(stale.nestizBookingId);
            result.cancelled++;
        } catch (error) {
            result.errors.push(`could not release the hold on ${stale.from}-${stale.to}: ${(error as Error).message}`);
            // Left out of survivors deliberately: if the cancel truly failed,
            // Nestiz still has it and the next save will try again rather
            // than losing track of it.
            survivors.push(stale);
        }
    }

    for (const fresh of plan.create) {
        try {
            const created = await client.createBooking({
                listing_id: listingId,
                arrival: fresh.from,
                // Nestiz's departure is a checkout date; `to` here is the last
                // night held, inclusive.
                departure: new Date(new Date(`${fresh.to}T00:00:00Z`).getTime() + 24 * 60 * 60 * 1000)
                    .toISOString().slice(0, 10),
                rooms: fresh.held,
                guest_name: 'Lemas - rooms held',
                reference: `hold:${String(roomType._id)}:${fresh.from}:${fresh.to}`,
            });
            const id = created?.id ?? created?.booking_id;
            if (typeof id === 'string') {
                survivors.push({ from: fresh.from, to: fresh.to, held: fresh.held, nestizBookingId: id });
                result.created++;
            } else {
                result.errors.push(`${fresh.from}-${fresh.to}: Nestiz did not return a booking id`);
            }
        } catch (error) {
            result.errors.push(`could not hold ${fresh.held} room(s) on ${fresh.from}-${fresh.to}: ${(error as Error).message}`);
        }
    }

    await NestizRoomType.updateOne(
        { _id: roomType._id },
        survivors.length
            ? { $set: { heldBookings: survivors } }
            : { $unset: { heldBookings: '' } }
    );

    return result;
}
