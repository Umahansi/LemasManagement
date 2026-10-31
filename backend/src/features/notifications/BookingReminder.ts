import mongoose from "mongoose";

// Ledger of reminders already dealt with, so a reminder is sent at most once
// no matter how often the scan runs, how many instances run it at the same
// time (a local dev run and the deployed one share this database - see the
// duplicate-key note in icalSync.ts), or how often the process restarts.
const bookingReminder = new mongoose.Schema({
    // Identifies the *reservation*, not the row: `groupId ?? icalUid ?? _id`.
    // A plain _id would be wrong on both counts - the per-unit rows of one
    // group booking would each remind separately, and iCal sync deletes and
    // recreates Booking.com rows with a fresh _id, which would re-remind for
    // a stay that was already covered.
    reminderKey: { type: String, required: true },
    kind: { type: String, required: true, enum: ["checkin-today", "checkin-tomorrow"] },
    // The check-in day this reminder is about (YYYY-MM-DD, in TIMEZONE), part
    // of the key so moving a booking to new dates legitimately reminds again
    // rather than being suppressed by the record of the old date.
    targetDate: { type: String, required: true },
    // 'superseded' marks a reminder deliberately not sent because a more
    // urgent one for the same stay went out instead (the day-before reminder
    // when the guest is already arriving today), claiming the slot so it can
    // never fire afterwards. Kept rather than silently skipped so the ledger
    // explains itself.
    outcome: { type: String, required: true, enum: ["sent", "superseded"] },
    sentAt: { type: Date, default: Date.now },
});

// What actually enforces at-most-once: the scan claims a slot by inserting
// here *before* sending, and treats a duplicate-key error as "another run
// already has this one". Correctness comes from the index, not from the
// scan's own bookkeeping being right.
bookingReminder.index({ reminderKey: 1, kind: 1, targetDate: 1 }, { unique: true });

const BookingReminder = mongoose.model("BookingReminder", bookingReminder);

export default BookingReminder;
