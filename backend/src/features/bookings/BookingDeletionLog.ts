import mongoose from "mongoose";

// A record of every booking deletion, kept separately from Booking itself so
// deleting a booking never destroys the only evidence that it existed. This
// exists because a deleted booking previously left literally no trace -
// there was no way to answer "who deleted this, and when" after the fact.
const bookingDeletionLog = new mongoose.Schema({
    // Full snapshot of the booking document as it was immediately before
    // deletion, so the record it describes can still be inspected/restored
    // later even though the original Booking document is gone.
    booking: { type: mongoose.Schema.Types.Mixed, required: true },
    // Email of the staff member who issued the delete request, from the JWT
    // - null when the deletion was made by a background process (e.g. the
    // iCal sync's cleanup pass) rather than a person.
    deletedBy: { type: String, default: null },
    // Where the delete came from - lets an audit trail distinguish "a staff
    // member clicked delete" from "removed from a group booking edit" from
    // "iCal sync cleanup pass".
    reason: { type: String, required: true, enum: ['manual-delete', 'group-edit-delete', 'ical-cleanup'] },
    deletedAt: { type: Date, default: Date.now },
})

const BookingDeletionLog = mongoose.model('BookingDeletionLog', bookingDeletionLog);

export default BookingDeletionLog;
