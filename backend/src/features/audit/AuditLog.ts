import mongoose from 'mongoose';

// One row per change someone - or something - made to a property.
//
// Written after the change has been saved, never before, and never inside the
// request's own success path: a failed audit write must not turn a saved
// booking into an error the member of staff then retries. See recordAudit.
//
// Values in `changes` are stored already formatted for reading (dates as
// YYYY-MM-DD, rooms by name, money with its currency), because the log is a
// record of what a person saw and decided, and must still read correctly
// after the room is renamed or the booking is gone.

export const AUDIT_CATEGORIES = ['booking', 'rates', 'channel', 'property'] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

const change = new mongoose.Schema({
    field: { type: String, required: true },
    from: { type: String, default: null },
    to: { type: String, default: null },
}, { _id: false });

const auditLog = new mongoose.Schema({
    propertyId: { type: mongoose.Schema.Types.ObjectId, required: true },
    category: { type: String, enum: AUDIT_CATEGORIES, required: true },
    // Machine-readable, e.g. booking.created, rates.base-price, channel.activated.
    action: { type: String, required: true },
    // The line a person reads first.
    summary: { type: String, required: true },
    actor: {
        // 'user' for a signed-in person; 'system' for a platform, the channel
        // manager, a calendar feed or a background job.
        kind: { type: String, enum: ['user', 'system'], required: true },
        id: { type: String },
        name: { type: String },
        email: { type: String },
        role: { type: String },
        // For system actors: who it came from, e.g. "Booking.com via channel manager".
        source: { type: String },
    },
    target: {
        type: { type: String },
        id: { type: String },
        label: { type: String },
    },
    changes: { type: [change], default: undefined },
    meta: { type: mongoose.Schema.Types.Mixed },
}, { timestamps: { createdAt: true, updatedAt: false } });

// The only query the page makes: one property, newest first.
auditLog.index({ propertyId: 1, createdAt: -1 });

const AuditLog = mongoose.model('AuditLog', auditLog);

export default AuditLog;
