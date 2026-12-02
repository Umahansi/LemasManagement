// The bookings poller: the backstop under the webhook.
//
// Webhooks are fast but lossy - a deploy, a cold start, a 100-failure disable,
// or simply a handler that threw after replying 200 all lose an event with no
// trace. GET /bookings is ordered by last change and carries a cursor, so
// anything missed is picked up on the next pass. The two paths share
// processNestizBooking, so a booking arriving by either route is treated
// identically and a booking arriving by both is processed once.

import NestizSyncState, { BOOKINGS_CURSOR_KEY } from './NestizSyncState';
import { processNestizBooking, type NestizBookingPayload } from './nestizInbound';
import { advanceCursor } from './nestizRules';
import { currentMode } from './nestizSync';
import type { NestizClient } from './nestizClient';

/** Pages to read in one run, so a large backlog cannot stall a request. */
const MAX_PAGES = 20;

export type PollResult = {
    pages: number;
    seen: number;
    actions: Record<string, number>;
    cursorAdvanced: boolean;
    needsAttention: string[];
    errors: string[];
};

export async function pollNestizBookings(client: NestizClient): Promise<PollResult> {
    const result: PollResult = {
        pages: 0, seen: 0, actions: {}, cursorAdvanced: false, needsAttention: [], errors: [],
    };

    const mode = await currentMode(client);
    const state = await NestizSyncState.findOne({ key: BOOKINGS_CURSOR_KEY }).lean<{ cursor?: string } | null>();
    let cursor = state?.cursor ?? undefined;
    const startingCursor = cursor;

    for (let page = 0; page < MAX_PAGES; page++) {
        const response = await client.listBookings({ cursor, limit: 100 });
        result.pages++;
        // Unvalidated JSON from the API either way - processNestizBooking
        // checks every field it actually relies on.
        const rows = (response?.data ?? []) as unknown as NestizBookingPayload[];

        for (const row of rows) {
            result.seen++;
            try {
                const outcome = await processNestizBooking(row, { mode });
                result.actions[outcome.action] = (result.actions[outcome.action] ?? 0) + 1;
                if (outcome.needsAttention && outcome.bookingId) result.needsAttention.push(outcome.bookingId);
                if (outcome.action === 'needs-review' && outcome.message) result.errors.push(outcome.message);
            } catch (error) {
                // One unprocessable booking must not stop the run, or the
                // cursor never advances and nothing after it is ever seen.
                const message = `booking ${row?.id}: ${(error as Error)?.message ?? error}`;
                console.error('[nestiz poll]', message);
                result.errors.push(message);
            }
        }

        // Only ever advance to a non-empty cursor. An empty page returns
        // next_cursor: null despite the documentation saying it never does,
        // and storing that would wipe our position and re-read history.
        const next = advanceCursor(cursor, response?.next_cursor);
        const moved = next !== cursor;
        cursor = next;
        if (!response?.has_more || !moved) break;
    }

    if (cursor && cursor !== startingCursor) result.cursorAdvanced = true;

    await NestizSyncState.updateOne(
        { key: BOOKINGS_CURSOR_KEY },
        {
            $set: {
                lastPolledAt: new Date(),
                ...(cursor ? { cursor } : {}),
                ...(result.seen > 0 ? { lastEventAt: new Date() } : {}),
                ...(result.errors.length ? { lastError: result.errors[0]!.slice(0, 500) } : {}),
            },
            ...(result.errors.length === 0 ? { $unset: { lastError: '' } } : {}),
        },
        { upsert: true }
    );

    if (result.seen > 0) {
        const summary = Object.entries(result.actions).map(([action, n]) => `${n} ${action}`).join(', ');
        console.log(`[nestiz poll] ${result.seen} booking(s) over ${result.pages} page(s): ${summary}`);
    }
    return result;
}
