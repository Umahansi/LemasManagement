import mongoose from 'mongoose';

// Webhook event ids already processed, so a redelivery is a no-op.
//
// Nestiz explicitly warns that duplicates happen and says to dedupe on the
// event id. Its retry ladder is 1 min, 5 min, 30 min, 2 h, 6 h, 12 h, and an
// endpoint disabled after 100 consecutive failures sends everything pending
// once re-enabled - which can be days later. Hence a 30-day TTL rather than
// hours: the record has to outlive the longest redelivery that can realistically
// arrive, while still not growing without bound.
//
// Dedupe by id is necessary but not sufficient on its own. The booking's
// `revision` is the second guard: a redelivery that arrives after a newer
// change has already been applied would otherwise write stale data back, so
// an event is applied only when its revision is strictly higher than the one
// held. Both checks are needed - the id catches exact repeats, the revision
// catches out-of-order delivery.

const nestizWebhookEvent = new mongoose.Schema({
    // Nestiz's envelope id ("evt_..."), also sent as the Nestiz-Event-Id header.
    eventId: { type: String, required: true, unique: true },
    type: { type: String },
    // Set once the event has been acted on, as opposed to merely received -
    // an event recorded but not yet applied is visible as a gap.
    processedAt: { type: Date },
    lastError: { type: String },
    receivedAt: { type: Date, default: Date.now },
}, { timestamps: true });

// Mongo drops these documents automatically 30 days after receivedAt.
nestizWebhookEvent.index({ receivedAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

const NestizWebhookEvent = mongoose.model('NestizWebhookEvent', nestizWebhookEvent);

export default NestizWebhookEvent;
