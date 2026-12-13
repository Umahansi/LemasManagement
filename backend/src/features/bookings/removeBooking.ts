import { Types } from "mongoose";
import Booking from "./Booking";
import Guest from "../guests/Guest";
import { onBookingCancelled } from "../nestiz/nestizBookingHooks";

/**
 * Taking a booking out of Lemas.
 *
 * Pulled out of the delete route so the rule can be read, and checked, on its
 * own. It is not one rule but two that have to agree, and the day they stop
 * agreeing is the day a room stays closed on Booking.com or a guest's phone
 * number outlives the stay it belonged to.
 *
 * A booking Nestiz holds cannot be removed. nestizBookingId is the only
 * handle for releasing those nights, and deleting the row would leave the
 * room closed on every connected platform with nothing left to identify it
 * by. So it becomes a cancellation, and the nights are released through the
 * outbox. Every list in the app hides cancelled rows, so it still disappears
 * from view.
 *
 * The guest record goes either way. It is a separate document, created
 * alongside the booking, and until now only the group editor ever removed
 * one - so every booking deleted through the app left its guest behind, and
 * Guest Details, which lists guests without joining to bookings, went on
 * showing people whose stay had gone. Removed on the cancel path too: the
 * booking row survives there because Nestiz needs the handle, but the person
 * pressed Delete, and Guest Details is a directory of stays rather than a
 * record of intentions.
 */

export type Removal =
    | { kind: "cancelled"; guestsRemoved: number; nestiz: unknown }
    | { kind: "deleted"; guestsRemoved: number };

export async function removeBooking(booking: {
    _id: Types.ObjectId;
    nestizBookingId?: string | null;
    status?: string | null;
    save: () => Promise<unknown>;
}): Promise<Removal> {
    const forgetTheGuest = async () => (await Guest.deleteMany({ bookingId: booking._id })).deletedCount ?? 0;

    if (booking.nestizBookingId) {
        const doc = booking as typeof booking & { status?: string; cancelledAt?: Date };
        doc.status = "Cancelled";
        doc.cancelledAt = new Date();
        await booking.save();
        const guestsRemoved = await forgetTheGuest();
        // After the save, so the row the hook reads is already cancelled.
        const nestiz = await onBookingCancelled(booking as never);
        return { kind: "cancelled", guestsRemoved, nestiz };
    }

    await Booking.findByIdAndDelete(booking._id);
    const guestsRemoved = await forgetTheGuest();
    return { kind: "deleted", guestsRemoved };
}
