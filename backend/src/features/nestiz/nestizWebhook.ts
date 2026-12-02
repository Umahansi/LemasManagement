// The Nestiz webhook: signature verification, fast acknowledgement, and
// asynchronous processing.
//
// Nestiz expects any 2xx within 10 seconds and retries on anything else (1
// min, 5 min, 30 min, 2 h, 6 h, 12 h, then disables the endpoint after 100
// consecutive failures). So the handler does the least possible work before
// replying: verify, record the event, answer 200, and process afterwards. A
// handler that did the Mongo work inline would start failing under exactly
// the conditions that matter - a slow database, a cold start - and a disabled
// endpoint is silent.
//
// Signature: HMAC-SHA256 of "<t>.<raw body>" against the whsec_ secret, hex,
// sent as `Nestiz-Signature: t=<unix>,v1=<hex>`. The RAW bytes matter: once
// express.json() has parsed and re-serialised the body, key order and
// whitespace can differ and the digest will never match. That is why the
// route is mounted with express.raw() ahead of the global JSON parser.

import { createHmac, timingSafeEqual } from 'crypto';
import type { Request, Response } from 'express';
import NestizWebhookEvent from './NestizWebhookEvent';
import NestizRoomType from './NestizRoomType';
import Property from '../properties/property';
import { sendPushToAllUsers } from '../notifications/pushService';
import { processNestizBooking, type NestizBookingPayload } from './nestizInbound';
import { currentMode } from './nestizSync';
import { nestizClientFromEnv } from './nestizClient';

/** Anything older than this is refused, as the docs require. */
export const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

export type SignatureCheck =
    | { ok: true; timestamp: number }
    | { ok: false; reason: string };

export function parseSignatureHeader(header: string | undefined): { t?: number; v1?: string } {
    const out: { t?: number; v1?: string } = {};
    for (const part of String(header ?? '').split(',')) {
        const [key, value] = part.split('=', 2);
        if (!key || value === undefined) continue;
        if (key.trim() === 't') {
            const t = Number(value.trim());
            if (Number.isFinite(t)) out.t = t;
        }
        if (key.trim() === 'v1') out.v1 = value.trim();
    }
    return out;
}

/**
 * Verifies a webhook signature. Pure, so every branch is testable without a
 * server.
 */
export function verifySignature(
    rawBody: Buffer | string,
    header: string | undefined,
    secret: string,
    now: Date = new Date()
): SignatureCheck {
    if (!secret) return { ok: false, reason: 'NESTIZ_WEBHOOK_SECRET is not set' };

    const { t, v1 } = parseSignatureHeader(header);
    if (t === undefined || !v1) return { ok: false, reason: 'malformed Nestiz-Signature header' };

    // Checked before the digest: an old-but-correctly-signed replay is exactly
    // what this window is for.
    const ageSeconds = Math.floor(now.getTime() / 1000) - t;
    if (ageSeconds > SIGNATURE_TOLERANCE_SECONDS) {
        return { ok: false, reason: `timestamp is ${ageSeconds}s old, over the ${SIGNATURE_TOLERANCE_SECONDS}s tolerance` };
    }
    // A timestamp far in the future is not documented but is equally a sign of
    // something wrong, and allowing it would widen the replay window forever.
    if (ageSeconds < -SIGNATURE_TOLERANCE_SECONDS) {
        return { ok: false, reason: 'timestamp is in the future' };
    }

    const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
    const expected = createHmac('sha256', secret)
        .update(Buffer.concat([Buffer.from(`${t}.`, 'utf8'), body]))
        .digest('hex');

    const given = Buffer.from(v1, 'utf8');
    const want = Buffer.from(expected, 'utf8');
    // Length check first: timingSafeEqual throws on a mismatch rather than
    // returning false.
    if (given.length !== want.length || !timingSafeEqual(given, want)) {
        return { ok: false, reason: 'signature does not match' };
    }
    return { ok: true, timestamp: t };
}

const BOOKING_EVENTS = new Set(['booking.created', 'booking.updated', 'booking.cancelled']);

/**
 * Events about the connection itself rather than a booking. All opt-in, so
 * they only arrive because the registration script asks for them by name.
 *
 * Each of these is a way for a channel to stop working without anything
 * obviously breaking - a rate the platform rejected, a listing it dropped, a
 * reservation for a room type nobody mapped. They are recorded on the room
 * type and pushed to staff, because the alternative is finding out from a
 * guest.
 */
const CHANNEL_EVENTS: Record<string, string> = {
    'channel.updated': 'Connection status changed',
    'channel.warning': 'The platform raised a warning',
    'channel.rate_error': 'The platform rejected a rate update',
    'channel.listing_disconnected': 'The platform disconnected this listing',
    'booking.unmapped': 'A booking arrived for a room type that is not mapped',
};

/**
 * Records a channel event against the room type it concerns and tells staff.
 *
 * `channel.rate_error` matters most: Nestiz answering 200 only means Nestiz
 * saved the update, and the platform can reject it afterwards - rejecting the
 * whole update, prices included. Without this the calendar would look pushed
 * while the platform still held the old rates.
 */
async function handleChannelEvent(type: string, data: any): Promise<void> {
    const listingId = data?.listing_id ?? data?.listing?.id;
    const channel = data?.channel ?? data?.platform ?? 'a platform';
    const status = data?.status;
    const detail = data?.error ?? data?.message ?? data?.reason ?? undefined;
    const label = CHANNEL_EVENTS[type] ?? type;

    let roomType = listingId ? await NestizRoomType.findOne({ nestizListingId: listingId }) : null;

    if (roomType) {
        // Written onto the matching channel entry so the panel can show it
        // next to the connection it belongs to.
        const update: Record<string, unknown> = { 'channels.$[c].lastSyncAt': new Date() };
        if (status) update['channels.$[c].status'] = String(status);
        if (type !== 'channel.updated' || detail) {
            update['channels.$[c].lastError'] = `${label}${detail ? `: ${detail}` : ''}`.slice(0, 300);
        }
        await NestizRoomType.updateOne(
            { _id: roomType._id },
            { $set: update },
            { arrayFilters: [{ 'c.channel': channel }] }
        ).catch(async () => {
            // No entry for that channel yet - record it rather than drop it.
            await NestizRoomType.updateOne({ _id: roomType!._id }, {
                $push: { channels: { channel, ...(status ? { status: String(status) } : {}), lastError: label, lastSyncAt: new Date() } },
            });
        });
    }

    // channel.updated carrying a healthy status is routine; everything else
    // is worth interrupting someone for.
    const routine = type === 'channel.updated' && ['connected', 'authorized'].includes(String(status));
    if (routine) return;

    const property = roomType ? await Property.findById(roomType.propertyId).select('title').lean<any>() : null;
    await sendPushToAllUsers({
        title: `${property?.title ?? 'Lemas'}: ${channel}`,
        body: `${label}${detail ? ` - ${detail}` : ''}`,
        url: property ? `/properties/${roomType!.propertyId}/settings` : '/',
    }).catch((err) => console.error('[push] send failed', err));
}

/**
 * Processes one recorded event. Called after the response has been sent, and
 * also by the retry path, so it must be safe to run twice.
 */
export async function processWebhookEvent(eventId: string, type: string, data: unknown): Promise<void> {
    try {
        if (type in CHANNEL_EVENTS) {
            await handleChannelEvent(type, data);
            console.log(`[nestiz webhook] ${type} ${eventId} -> recorded and alerted`);
            await NestizWebhookEvent.updateOne({ eventId }, { $set: { processedAt: new Date() } });
            return;
        }

        if (!BOOKING_EVENTS.has(type)) {
            // Everything else is logged rather than handled: messages,
            // reviews, Airbnb requests. Recorded so the gap is visible if one
            // turns out to matter.
            console.log(`[nestiz webhook] ${type} received and logged (no handler)`);
            await NestizWebhookEvent.updateOne({ eventId }, { $set: { processedAt: new Date() } });
            return;
        }

        const mode = await currentMode(nestizClientFromEnv());
        const result = await processNestizBooking(data as NestizBookingPayload, { mode });
        console.log(`[nestiz webhook] ${type} ${eventId} -> ${result.action}`
            + (result.bookingId ? ` booking=${result.bookingId}` : '')
            + (result.message ? ` (${result.message})` : ''));
        await NestizWebhookEvent.updateOne({ eventId }, {
            $set: { processedAt: new Date() },
            $unset: { lastError: '' },
        });
    } catch (error) {
        // The event row keeps the error and no processedAt, so it is visible
        // as unprocessed rather than silently lost. Nestiz already had its
        // 200, so it will not redeliver - this is ours to notice, and the
        // poller is the backstop that will bring the booking in anyway.
        const message = (error as Error)?.message ?? String(error);
        console.error(`[nestiz webhook] processing ${eventId} failed:`, message);
        await NestizWebhookEvent.updateOne({ eventId }, { $set: { lastError: message.slice(0, 500) } });
    }
}

/**
 * The Express handler. Mounted with express.raw(), so req.body is a Buffer.
 */
export async function handleNestizWebhook(req: Request, res: Response): Promise<void> {
    const raw: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body ?? ''), 'utf8');

    const check = verifySignature(raw, req.get('Nestiz-Signature'), process.env.NESTIZ_WEBHOOK_SECRET ?? '');
    if (!check.ok) {
        console.warn(`[nestiz webhook] rejected: ${check.reason}`);
        // 401 rather than 400: Nestiz retries non-2xx, and a genuine secret
        // mismatch should keep being retried while it is fixed.
        res.status(401).json({ message: 'Invalid signature' });
        return;
    }

    let envelope: any;
    try {
        envelope = JSON.parse(raw.toString('utf8'));
    } catch {
        res.status(400).json({ message: 'Body is not JSON' });
        return;
    }

    const eventId = String(envelope?.id ?? req.get('Nestiz-Event-Id') ?? '');
    const type = String(envelope?.type ?? req.get('Nestiz-Event-Type') ?? 'unknown');
    if (!eventId) {
        res.status(400).json({ message: 'Event has no id' });
        return;
    }

    // Dedupe on the event id, which is what the docs prescribe. The unique
    // index does the work: a duplicate insert throws, and that is the signal.
    let duplicate = false;
    try {
        await NestizWebhookEvent.create({ eventId, type, receivedAt: new Date() });
    } catch (error: any) {
        if (error?.code === 11000) duplicate = true;
        else throw error;
    }

    // Reply before doing anything slow. Nestiz wants 2xx inside 10 seconds and
    // treats a timeout as a failure worth retrying 100 times.
    res.status(200).json({ received: true, ...(duplicate ? { duplicate: true } : {}) });

    if (duplicate) {
        console.log(`[nestiz webhook] ${type} ${eventId} already seen, ignored`);
        return;
    }

    // Deliberately not awaited: the response has already gone.
    void processWebhookEvent(eventId, type, envelope?.data);
}
