import mongoose from "mongoose";

// One row per individual push send attempt - the audit trail for "was this
// notification actually delivered". userId/endpoint are captured directly
// rather than as a ref to PushSubscription: that document can be deleted by
// pushCleanup.ts's own independent 90-day window while a receipt naming it is
// still inside its own, so a hard ref would end up dangling.
const pushDeliveryReceipt = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    endpoint: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, required: true },
    status: { type: String, required: true, enum: ["sent", "failed"] },
    // The push service's own HTTP status for this attempt (e.g. 410 Gone) -
    // kept separate from errorMessage so it can be filtered/queried directly.
    statusCode: { type: Number, default: null },
    errorMessage: { type: String, default: null },
    sentAt: { type: Date, default: Date.now, index: true },
});

const PushDeliveryReceipt = mongoose.model("PushDeliveryReceipt", pushDeliveryReceipt);

export default PushDeliveryReceipt;
