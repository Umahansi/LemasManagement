import mongoose from "mongoose";

// One document per browser/device push registration. endpoint is unique
// because it IS the device registration - a user re-enabling notifications
// on the same browser must repoint userId on the existing row (see
// notificationRoute.ts's upsert-by-endpoint), not create a duplicate.
const pushSubscription = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    endpoint: { type: String, required: true, unique: true },
    keys: {
        p256dh: { type: String, required: true },
        auth: { type: String, required: true },
    },
    userAgent: { type: String, default: null },
    createdAt: { type: Date, default: Date.now },
    lastSuccessAt: { type: Date, default: null },
    // Transient send failures only (e.g. a momentary push-service outage) -
    // never incremented for a 404/410, which sets invalidatedAt instead.
    failureCount: { type: Number, default: 0 },
    // Set once, the first time the push service reports this endpoint as
    // permanently gone (404/410) - e.g. the browser was reinstalled or the
    // user revoked permission. Left in place (not deleted) for 90 days so
    // there's a grace window before pushCleanup.ts sweeps it, rather than
    // losing the record the moment it goes stale.
    invalidatedAt: { type: Date, default: null },
});

const PushSubscription = mongoose.model("PushSubscription", pushSubscription);

export default PushSubscription;
