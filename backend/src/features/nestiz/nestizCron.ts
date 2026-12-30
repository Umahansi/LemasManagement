import cron from 'node-cron';
import { extendCalendarWindows, reconcileUnitCounts, todayInColombo } from './nestizSync';
import { syncAllOccupancy } from './nestizWholeUnit';
import { runNestizOutbox } from './nestizOutboxWorker';
import { pollNestizBookings } from './nestizPoller';
import { nestizClientFromEnv } from './nestizClient';
import Property from '../properties/property';

// Two schedules, for two different jobs.
//
// The outbox drains often, because it is what stands between a saved booking
// and an OTA that still thinks the room is free. The window extension runs
// once a day, because it only ever has one new night to add.
//
// Both are also reachable from POST /api/nestiz/tick, and that matters more
// than it looks: node-cron only fires while this process is awake, and on
// Render's free tier the service spins down when idle. The same external
// pinger that already drives the iCal sync is what makes these reliable - the
// cron is the convenience, not the guarantee.

let running = false;

/**
 * Whether any property is switched on.
 *
 * Checked before every tick so that deploying this integration changes
 * nothing until someone enables a property deliberately: no calls to Nestiz,
 * no writes, nothing in the log. One indexed count against Mongo is a cheap
 * price for that guarantee, and it also means a key left configured on a
 * staging box does not quietly poll a live account.
 */
async function anyPropertyEnabled(): Promise<boolean> {
    try {
        return await Property.countDocuments({ nestizEnabled: true }) > 0;
    } catch {
        return false;
    }
}

async function tick(label: string, work: () => Promise<unknown>): Promise<void> {
    if (running) {
        console.log(`[nestiz] ${label} skipped - a run is already in progress`);
        return;
    }
    running = true;
    try {
        await work();
    } catch (error) {
        console.error(`[nestiz] ${label} failed:`, (error as Error).message);
    } finally {
        running = false;
    }
}

export function startNestizCrons(): void {
    if (!process.env.NESTIZ_API_KEY) {
        // Not an error: a developer without a key should still be able to run
        // the app, and a cron that threw every five minutes would bury real
        // errors in the log.
        console.log('[nestiz] NESTIZ_API_KEY not set - channel manager jobs disabled');
        return;
    }

    // Poll for inbound bookings and drain the outbox every 5 minutes. The
    // poll is the backstop under the webhook: it catches anything the webhook
    // lost to a deploy, a cold start or a handler that threw after replying.
    cron.schedule('*/5 * * * *', () => {
        void tick('poll+outbox', async () => {
            if (!await anyPropertyEnabled()) return;
            const client = nestizClientFromEnv();
            await pollNestizBookings(client);
            const result = await runNestizOutbox(client);
            if (result.claimed > 0) {
                console.log(`[nestiz] outbox: ${result.succeeded} sent, ${result.retrying} retrying, ${result.failed} failed`);
            }
            // Safety net for villas sold whole: a booking change that reached
            // no hook (an iCal cancellation, a script) is caught here within
            // five minutes. Touches Nestiz only where something differs.
            for (const r of await syncAllOccupancy(client, todayInColombo())) {
                if (r.created || r.cancelled || r.released) {
                    console.log(`[nestiz] villa holds: ${r.created} added, ${r.cancelled} released, ${r.released} old holds replaced`);
                }
                if (r.conflicts.length) console.error('[nestiz] villa could not be closed for', JSON.stringify(r.conflicts));
            }
        });
    });

    // Extend the rolling window and check unit counts once a day, at 03:10
    // Colombo time (21:40 UTC) - a quiet hour, and before the business day
    // rather than during it.
    cron.schedule('40 21 * * *', () => {
        void tick('daily', async () => {
            if (!await anyPropertyEnabled()) return;
            const extended = await extendCalendarWindows();
            const reconciled = await reconcileUnitCounts();
            if (extended.length || reconciled.length) {
                console.log(`[nestiz] daily: extended ${extended.length} listing(s), ${reconciled.length} unit-count change(s)`);
            }
            const result = await runNestizOutbox(nestizClientFromEnv());
            if (result.claimed > 0) {
                console.log(`[nestiz] daily outbox: ${result.succeeded} sent, ${result.failed} failed`);
            }
        });
    });

    console.log('[nestiz] channel manager jobs started (poll + outbox every 5 min, window extension daily)');
}
