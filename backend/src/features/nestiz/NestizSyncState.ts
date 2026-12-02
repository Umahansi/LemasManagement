import mongoose from 'mongoose';

// Where the bookings poller left off.
//
// The poller is the safety net under the webhooks, not a duplicate of them:
// webhooks can be missed (a deploy, a cold start, a 100-failure disable), and
// GET /bookings ordered by last change with a cursor is what guarantees
// nothing is lost in the gap. The cursor marks the last booking read, never
// expires and never comes back null, so it is stored as an opaque string and
// handed back exactly as received.
//
// Keyed rather than a singleton document so later concerns (a messages
// cursor, a reviews cursor) do not each need their own collection.

const nestizSyncState = new mongoose.Schema({
    key: { type: String, required: true, unique: true },
    // Nestiz's `next_cursor`. Opaque - never parsed, compared or constructed.
    cursor: { type: String },
    lastPolledAt: { type: Date },
    // When a poll last actually returned something, which distinguishes
    // "quiet" from "broken" when nothing has arrived for a while.
    lastEventAt: { type: Date },
    lastError: { type: String },
}, { timestamps: true });

const NestizSyncState = mongoose.model('NestizSyncState', nestizSyncState);

export default NestizSyncState;

export const BOOKINGS_CURSOR_KEY = 'bookings-cursor';
