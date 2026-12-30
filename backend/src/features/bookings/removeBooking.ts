import { Types } from "mongoose";
import Guest from "../guests/Guest";
import { afterBookingSaved, onBookingCancelled } from "../nestiz/nestizBookingHooks";
import { syncCompanionsFor } from "../nestiz/nestizWholeUnit";

/**
 * Taking a booking out of Lemas.
 *
 * The row is never deleted. It becomes Cancelled, so it leaves the calendar
 * but stays on the Bookings page as a record of what was cancelled. For a
 * booking Nestiz holds that is also essential: nestizBookingId is the only
 * handle for releasing those nights, and losing it would leave the room closed
 * on every connected platform.
 *
 * The guest record does go. It is a separate document, and Guest Details lists
 * guests without joining to bookings, so it would go on showing people whose
 * stay is off.
 */

export type Removal = { kind: "cancelled"; guestsRemoved: number; nestiz: unknown };

export async function removeBooking(booking: {
    _id: Types.ObjectId;
    nestizBookingId?: string | null;
    status?: string | null;
    save: () => Promise<unknown>;
}): Promise<Removal> {
    const doc = booking as typeof booking & { status?: string; cancelledAt?: Date };
    doc.status = "Cancelled";
    doc.cancelledAt = new Date();
    await booking.save();
    const guestsRemoved = (await Guest.deleteMany({ bookingId: booking._id })).deletedCount ?? 0;
    // After the save, so the row the hook reads is already cancelled.
    const nestiz = booking.nestizBookingId ? await onBookingCancelled(booking as never) : undefined;
    if (!booking.nestizBookingId) {
        // Never sent on its own, but a villa sold whole may be held for it -
        // and a platform booking's companion rooms go with it.
        try {
            await syncCompanionsFor(booking._id);
            await afterBookingSaved((booking as { propertyId?: unknown }).propertyId);
        } catch (error) {
            console.error("[nestiz] villa update after removal failed:", (error as Error).message);
        }
    }
    return { kind: "cancelled", guestsRemoved, nestiz };
}
