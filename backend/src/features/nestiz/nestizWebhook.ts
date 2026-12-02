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
 * Processes one recorded event. Called after the response has been sent, and
 * also by the retry path, so it must be safe to run twice.
 */
export async function processWebhookEvent(eventId: string, type: string, data: unknown): Promise<void> {
    try {
        if (!BOOKING_EVENTS.has(type)) {
            // Everything else is logged rather than handled: messages,
            // reviews, channel warnings. Recorded so the gap is visible if one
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
