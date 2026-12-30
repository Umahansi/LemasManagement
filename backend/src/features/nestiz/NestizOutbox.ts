import mongoose from 'mongoose';

// Pending pushes to Nestiz, one row per logical operation.
//
// Why this exists: a booking is saved to Mongo and the HTTP response goes back
// to the member of staff immediately. If the Nestiz push then fails - a 502, a
// cold start, a deploy mid-request - Lemas and the OTAs diverge silently, and
// the first anyone hears of it is a double booking. Nestiz's own guidance is
// blunt about it: never drop an update. So the push is recorded in the same
// request that saves the booking, and a worker drains it until it succeeds.
//
// The idempotency key is the point of the whole design. It is generated ONCE,
// when the row is written, and reused on every attempt forever after. That is
// what makes retrying safe: if the first attempt actually reached Nestiz and
// only the response was lost, the retry replays the stored answer
// (Idempotent-Replayed: true) instead of creating a second booking. A key
// minted per attempt would do the opposite - it would guarantee duplicates
// exactly when the network is least reliable.

export const NESTIZ_OUTBOX_KINDS = [
    'booking.create', 'booking.update', 'booking.cancel',
    'listing.create', 'listing.update', 'calendar.put',
    // Re-works the holds of a room type sold whole from all its bookings
    // (nestizWholeUnit.ts). Carries only the room type; what to send is
    // decided when it runs, so a late run never sends a stale answer.
    'occupancy.sync',
] as const;
export type NestizOutboxKind = (typeof NESTIZ_OUTBOX_KINDS)[number];

export const NESTIZ_OUTBOX_STATUSES = ['pending', 'done', 'failed'] as const;

const nestizOutbox = new mongoose.Schema({
    kind: { type: String, enum: NESTIZ_OUTBOX_KINDS, required: true },
    // Generated once at write time and never regenerated. See the note above.
    idempotencyKey: { type: String, required: true, unique: true },
    // What to send, already shaped for the API.
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    // What this push is about, so the result can be written back and so the
    // queue can be inspected per booking.
    bookingId: { type: mongoose.Schema.Types.ObjectId },
    propertyId: { type: mongoose.Schema.Types.ObjectId },
    roomTypeId: { type: mongoose.Schema.Types.ObjectId },
    status: { type: String, enum: NESTIZ_OUTBOX_STATUSES, default: 'pending' },
    attempts: { type: Number, default: 0 },
    // Due time. A new row is due immediately; a failed one is pushed out by
    // the worker's backoff.
    nextAttemptAt: { type: Date, default: Date.now },
    lastError: { type: String },
    // Nestiz's request id from the last attempt - the handle their support
    // needs, and the only way to tie a failure here to a record there.
    nestizRequestId: { type: String },
    completedAt: { type: Date },
}, { timestamps: true });

// The worker's only query: what is pending and due, oldest first.
nestizOutbox.index({ status: 1, nextAttemptAt: 1 });
nestizOutbox.index({ bookingId: 1 });

const NestizOutbox = mongoose.model('NestizOutbox', nestizOutbox);

export default NestizOutbox;
