// Two rules that are easy to state, easy to get wrong, and expensive when
// they are wrong. Both are pure functions so they can be tested without a
// database or a network, and so there is exactly one place each rule lives.

import type { NestizMode } from './nestizClient';

// ---------------------------------------------------------------------------
// 1. Never mix test and live ids
// ---------------------------------------------------------------------------

/**
 * Whether an object we previously created in Nestiz is usable with the key we
 * are holding now.
 *
 * Test and live are completely separate worlds: a nz_live_ key cannot see a
 * listing created with a nz_test_ key, and the reverse. So a stored id is only
 * meaningful together with the mode it was created in. On go-live the key
 * changes, every stored id becomes unusable, and the right behaviour is to
 * treat the object as **not created** and make it again - which the
 * external_id convention makes safe, because a duplicate create returns 409
 * with the existing id.
 *
 * Getting this wrong is quiet and bad: without the mode check, the first live
 * push would send a real rate to a sandbox listing id and get a 404, or worse,
 * succeed against something unexpected. Nothing would look broken until a
 * guest booked a room at the wrong price.
 */
export function isUsableInMode(
    object: { nestizMode?: string | null | undefined },
    nestizId: string | null | undefined,
    currentMode: NestizMode
): boolean {
    if (!nestizId) return false;
    return object.nestizMode === currentMode;
}

/** The inverse, for readability at call sites that branch on "needs creating". */
export function needsCreating(
    object: { nestizMode?: string | null | undefined },
    nestizId: string | null | undefined,
    currentMode: NestizMode
): boolean {
    return !isUsableInMode(object, nestizId, currentMode);
}

// ---------------------------------------------------------------------------
// 2. Never overwrite a good cursor with a null one
// ---------------------------------------------------------------------------

/**
 * The cursor to persist after a page of GET /bookings.
 *
 * The documentation states the cursor "never expires and never becomes null".
 * That is not true, and it was verified against the sandbox on 2026-12-02:
 *
 *     GET /bookings?listing_id=<has bookings>   -> next_cursor: "MjAyNi0x..."
 *     GET /bookings?listing_id=<none>           -> next_cursor: null
 *
 * An empty page returns null. So a poller that stores whatever `next_cursor`
 * it was handed will, the first time it polls during a quiet moment, wipe its
 * position and re-read the whole history on the next run - re-applying old
 * revisions over newer ones, or re-importing cancelled stays as live bookings.
 *
 * Hence: only ever advance to a non-empty cursor, and keep the old one
 * otherwise.
 */
export function advanceCursor(
    stored: string | null | undefined,
    received: string | null | undefined
): string | undefined {
    if (typeof received === 'string' && received.length > 0) return received;
    return stored ?? undefined;
}

/**
 * Whether a booking we just pushed being absent from GET /bookings is a
 * problem. It is not.
 *
 * Verified against the sandbox on 2026-12-02: a booking created with
 * POST /bookings was absent from GET /bookings immediately afterwards and
 * present a few seconds later. The docs say changes in the last ~2 seconds
 * only appear on the next call.
 *
 * So "absent from the poll" never means "it did not happen" and must never be
 * used to decide whether to retry a create - that is what the stored
 * nestizBookingId and the idempotency key are for. A poller that treated
 * absence as failure would push the booking a second time.
 */
export const POLL_VISIBILITY_LAG_MS = 5_000;

export function isExpectedPollAbsence(writtenAt: Date, now: Date = new Date()): boolean {
    return now.getTime() - writtenAt.getTime() < POLL_VISIBILITY_LAG_MS;
}

// ---------------------------------------------------------------------------
// 3. A missing base price and a cleared base price are not the same request
// ---------------------------------------------------------------------------

/** What PUT /rates should do with the base price in a given request body. */
export type BaseRateWrite =
    | { action: 'keep' }
    | { action: 'set'; rate: number }
    | { action: 'clear' }
    | { action: 'reject'; message: string };

/**
 * Whether a request body is asking to change the base price, and how.
 *
 * The trap this closes: every frontend shipped before the editable base-price
 * field sends `otaRateUSD: <stored value>` on every grid save, which is
 * literally `null` whenever the room type has no base price. Those callers
 * mean "unchanged" - they are echoing back what they were given. If null were
 * read as "clear it", one grid save from an open tab or a cached PWA would
 * strip a live property's base price, and from then on every night without a
 * dated price of its own would go to the platforms CLOSED.
 *
 * So null and '' are ignored exactly as they were before, and clearing takes a
 * flag no old caller has ever heard of. A field cannot be cleared by accident
 * if clearing has its own word.
 *
 * `clearBaseRate` together with a price is a contradiction rather than a
 * precedence puzzle, so it is refused.
 */
export function planBaseRateWrite(body: {
    otaRateUSD?: unknown;
    clearBaseRate?: unknown;
}): BaseRateWrite {
    const given = body?.otaRateUSD;
    const named = given !== undefined && given !== null && given !== '';

    if (body?.clearBaseRate === true) {
        if (named) {
            return {
                action: 'reject',
                message: 'Send either a base price or clearBaseRate, not both.',
            };
        }
        return { action: 'clear' };
    }

    if (!named) return { action: 'keep' };

    const rate = Number(given);
    if (!Number.isFinite(rate)) {
        return { action: 'reject', message: 'The base price must be a number.' };
    }
    return { action: 'set', rate };
}
