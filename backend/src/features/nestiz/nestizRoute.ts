import { Router, type Request, type Response } from 'express';
import mongoose from 'mongoose';
import NestizRoomType from './NestizRoomType';
import { NestizError, nestizClientFromEnv } from './nestizClient';
import {
    NestizSyncError, enqueueCalendarPush, extendCalendarWindows, getNestizStatus,
    reconcileUnitCounts, syncPropertyToNestiz, validateRateUSD,
} from './nestizSync';
import { runNestizOutbox } from './nestizOutboxWorker';
import { pollNestizBookings } from './nestizPoller';
import { backfillProperty } from './nestizOutbound';
import { authenticate, requireAdmin } from '../auth/auth';

const router = Router();

/**
 * The external-pinger route is mounted BEFORE the auth middleware, because the
 * pinger has no user session - the shared secret is what protects it, exactly
 * as it does for the existing iCal sync tick. Everything below it is admin-only.
 */
router.post('/tick', async (req: Request, res: Response) => {
    const expectedSecret = process.env.ICAL_SYNC_SECRET;
    const provided = req.query.secret ?? req.get('X-Sync-Secret');
    if (!expectedSecret || provided !== expectedSecret) {
        res.status(401).json({ message: 'Invalid sync secret' });
        return;
    }
    try {
        const client = nestizClientFromEnv();
        // Extend first, then drain: a window extended this tick goes out in
        // the same tick rather than waiting for the next one.
        // Inbound first: a booking that arrived while the process was asleep
        // should be in Lemas before anything recalculates availability from it.
        const polled = await pollNestizBookings(client);
        const extended = await extendCalendarWindows();
        const reconciled = await reconcileUnitCounts();
        const outbox = await runNestizOutbox(client);
        res.json({ polled, extended: extended.length, reconciled, outbox });
    } catch (error) {
        res.status(500).json({ message: (error as Error).message });
    }
});

router.use(authenticate, requireAdmin);

/** Maps a thrown error onto a status code. */
function fail(error: unknown, res: Response): void {
    if (error instanceof NestizSyncError) {
        // A configuration problem the admin can fix, not a server fault.
        res.status(400).json({ message: error.message });
        return;
    }
    if (error instanceof NestizError) {
        res.status(502).json({
            message: error.message,
            code: error.code,
            ...(error.details ? { details: error.details } : {}),
            ...(error.requestId ? { requestId: error.requestId } : {}),
        });
        return;
    }
    console.error('[nestiz] route failed:', error);
    res.status(500).json({ message: (error as Error)?.message ?? 'Unexpected error' });
}

/**
 * @swagger
 * /api/nestiz/properties/{id}/sync:
 *  post:
 *    summary: Create or update this property and one Nestiz listing per room type. Idempotent - safe to run repeatedly, and the way a half-finished create is repaired.
 */
router.post('/properties/:id/sync', async (req: Request, res: Response) => {
    try {
        const result = await syncPropertyToNestiz(nestizClientFromEnv(), String(req.params.id));
        res.json(result);
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/room-types/{id}/rate:
 *  put:
 *    summary: Set the explicit USD rate (and optional minimum stay) sent to the OTAs. Never derived from Unit.pricePerNight, which is LKR and internal.
 *    description: Stores the values; it does not send them. The rate reaches Nestiz on the next push-calendar, and maxGuestsOverride on the next sync - it is a listing attribute, not a calendar one. The frontend panel runs both, so the distinction only matters when calling the API directly.
 */
router.put('/room-types/:id/rate', async (req: Request, res: Response) => {
    try {
        const { otaRateUSD, otaMinStay, maxGuestsOverride } = req.body ?? {};
        if (!mongoose.Types.ObjectId.isValid(String(req.params.id))) {
            res.status(404).json({ message: 'Room type not found' });
            return;
        }

        const rate = Number(otaRateUSD);
        // Checked against Nestiz's published bounds now rather than when the
        // calendar push fails: the push is all-or-nothing, so one bad rate
        // would reject a whole year, hours later, from a background job.
        await validateRateUSD(nestizClientFromEnv(), rate);

        const update: Record<string, unknown> = { otaRateUSD: rate };
        const unset: Record<string, string> = {};

        if (otaMinStay === null || otaMinStay === '' || otaMinStay === undefined) {
            unset.otaMinStay = '';
        } else {
            const minStay = Number(otaMinStay);
            if (!Number.isInteger(minStay) || minStay < 1 || minStay > 90) {
                res.status(400).json({ message: 'otaMinStay must be a whole number of nights between 1 and 90' });
                return;
            }
            update.otaMinStay = minStay;
        }

        if (maxGuestsOverride !== undefined) {
            if (maxGuestsOverride === null || maxGuestsOverride === '') {
                unset.maxGuestsOverride = '';
            } else {
                const maxGuests = Number(maxGuestsOverride);
                if (!Number.isInteger(maxGuests) || maxGuests < 1 || maxGuests > 30) {
                    res.status(400).json({ message: 'maxGuestsOverride must be a whole number between 1 and 30' });
                    return;
                }
                update.maxGuestsOverride = maxGuests;
            }
        }

        const roomType = await NestizRoomType.findByIdAndUpdate(
            req.params.id,
            { $set: update, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
            { new: true }
        );
        if (!roomType) {
            res.status(404).json({ message: 'Room type not found' });
            return;
        }
        res.json(roomType);
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/properties/{id}/push-calendar:
 *  post:
 *    summary: Queue a calendar push for every priced room type - flat USD rate, open for sale, today to today+365. Pass full=true to rewrite the whole window instead of only the new nights.
 */
router.post('/properties/:id/push-calendar', async (req: Request, res: Response) => {
    try {
        const full = req.body?.full === true || req.query.full === 'true';
        const plans = await enqueueCalendarPush(String(req.params.id), { full });
        if (plans.length === 0) {
            res.json({ queued: 0, plans: [], message: 'Nothing to push - the window is already covered.' });
            return;
        }
        // Drained immediately so the admin sees the result rather than a
        // promise; the queue is still what guarantees delivery if this fails.
        const outbox = await runNestizOutbox(nestizClientFromEnv());
        res.json({ queued: plans.length, plans, outbox });
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/properties/{id}/status:
 *  get:
 *    summary: Mapping, mode, ids, unit drift, outbox health and Nestiz's own integration checklist.
 */
router.get('/properties/:id/status', async (req: Request, res: Response) => {
    try {
        res.json(await getNestizStatus(nestizClientFromEnv(), String(req.params.id)));
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/properties/{id}/reconcile-units:
 *  post:
 *    summary: Re-count active units per room type and queue a listing update where the count has drifted.
 */
router.post('/properties/:id/reconcile-units', async (req: Request, res: Response) => {
    try {
        const changes = await reconcileUnitCounts(String(req.params.id));
        const outbox = changes.length ? await runNestizOutbox(nestizClientFromEnv()) : undefined;
        res.json({ changes, ...(outbox ? { outbox } : {}) });
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/properties/{id}/backfill:
 *  post:
 *    summary: Send every current and future qualifying booking of this property to Nestiz. Idempotent - a booking that already has a nestizBookingId is skipped, so a second run sends nothing.
 *    description: MUST be run before a platform is activated at go-live. Activating first opens the whole calendar for sale with none of Lemas's existing reservations known to Nestiz, and the first hours would sell rooms that are already occupied. See docs/nestiz-go-live.md.
 */
router.post('/properties/:id/backfill', async (req: Request, res: Response) => {
    try {
        const client = nestizClientFromEnv();
        const mode = (await client.ping()).mode;
        const result = await backfillProperty(String(req.params.id), mode);
        // Drained straight away so the admin sees what Nestiz actually
        // accepted rather than a count of things queued.
        const outbox = result.queued > 0 ? await runNestizOutbox(client) : undefined;
        res.json({ ...result, ...(outbox ? { outbox } : {}) });
    } catch (error) { fail(error, res); }
});

export default router;
