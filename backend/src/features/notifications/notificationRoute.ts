import { Router, Request, Response } from "express";
import PushSubscription from "./PushSubscription";
import PushDeliveryReceipt from "./PushDeliveryReceipt";
import { authenticate, requireAdmin, requireStaff } from "../auth/auth";
import { sendBookingReminders } from "./bookingReminders";

const router = Router();

/**
 * @swagger
 * /api/notifications/run-reminders:
 *  get:
 *    summary: Trigger the check-in reminder scan (normally hourly via cron). Meant for an external scheduler, same reasoning as /api/properties/sync-ical - node-cron can't fire while a sleeping free-tier host is asleep, but an HTTP ping wakes it up. Safe to call repeatedly; already-sent reminders are never re-sent.
 *    parameters:
 *      - in: query
 *        name: secret
 *        required: true
 *        schema:
 *          type: string
 *        description: Must match ICAL_SYNC_SECRET - this endpoint is public (an external pinger has no user session), so the secret is what keeps it from being triggered by anyone who finds the URL.
 *    responses:
 *      200:
 *        description: Reminder scan complete - see server logs for what was sent
 *      401:
 *        description: Missing or wrong secret
 *      500:
 *        description: Error running the scan
 */
router.get("/run-reminders", async (req: Request, res: Response) => {
    const expectedSecret = process.env.ICAL_SYNC_SECRET;
    if (!expectedSecret || req.query.secret !== expectedSecret) {
        res.status(401).json({ message: "Missing or invalid secret" });
        return;
    }

    try {
        await sendBookingReminders();
        res.json({ message: "Booking reminder scan complete" });
    } catch (error) {
        res.status(500).json({ message: "Error running booking reminders" });
    }
});

/**
 * @swagger
 * /api/notifications/vapid-public-key:
 *  get:
 *    summary: Get the VAPID public key the frontend needs to create a push subscription. Public - no auth required.
 *    responses:
 *      200:
 *        description: The VAPID public key
 *      503:
 *        description: Push notifications are not configured on this server
 */
router.get("/vapid-public-key", (_req: Request, res: Response) => {
    if (!process.env.VAPID_PUBLIC_KEY) {
        res.status(503).json({ message: "Push notifications are not configured" });
        return;
    }
    res.json({ publicKey: process.env.VAPID_PUBLIC_KEY });
});

// Registering THIS browser for notifications is the one thing on this router
// that is not staff-only: it writes nothing but the caller's own
// subscription, keyed to the id in their own token, and reads nothing at
// all. Property owners need it for the same reason staff do.
router.use(authenticate);

/**
 * @swagger
 * /api/notifications/subscribe:
 *  post:
 *    summary: Register (or re-register) this browser's push subscription for the current user.
 *    requestBody:
 *      required: true
 *      content:
 *        application/json:
 *          schema:
 *            type: object
 *            properties:
 *              endpoint:
 *                type: string
 *              keys:
 *                type: object
 *                properties:
 *                  p256dh:
 *                    type: string
 *                  auth:
 *                    type: string
 *              userAgent:
 *                type: string
 *    responses:
 *      200:
 *        description: Subscription saved
 *      400:
 *        description: Missing endpoint or keys
 *      500:
 *        description: Error saving subscription
 */
router.post("/subscribe", async (req: Request, res: Response) => {
    try {
        const { endpoint, keys, userAgent } = req.body as any;
        if (!endpoint || !keys?.p256dh || !keys?.auth) {
            res.status(400).json({ message: "endpoint and keys are required" });
            return;
        }

        // Upsert by endpoint - one browser/device registration, whoever
        // subscribes it most recently on shared hardware "owns" it going
        // forward. invalidatedAt is reset here since a subscribe call means
        // the endpoint is live again even if it was previously marked gone.
        const update = { userId: req.user!.id, keys, userAgent: userAgent ?? null, invalidatedAt: null };
        let subscription;
        try {
            subscription = await PushSubscription.findOneAndUpdate(
                { endpoint },
                update,
                { upsert: true, new: true, setDefaultsOnInsert: true }
            );
        } catch (error: any) {
            // Two tabs subscribing the same new endpoint at once can both
            // miss the findOneAndUpdate match and race on the unique index -
            // same defensive retry icalSync.ts uses for its own upserts.
            if (error?.code !== 11000) throw error;
            subscription = await PushSubscription.findOneAndUpdate({ endpoint }, update, { new: true });
        }

        res.json(subscription);
    } catch (error) {
        res.status(500).json({ message: "Error saving subscription" });
    }
});

/**
 * @swagger
 * /api/notifications/unsubscribe:
 *  post:
 *    summary: Remove this browser's push subscription for the current user. Idempotent.
 *    requestBody:
 *      required: true
 *      content:
 *        application/json:
 *          schema:
 *            type: object
 *            properties:
 *              endpoint:
 *                type: string
 *    responses:
 *      200:
 *        description: Unsubscribed
 *      400:
 *        description: Missing endpoint
 */
router.post("/unsubscribe", async (req: Request, res: Response) => {
    const { endpoint } = req.body as any;
    if (!endpoint) {
        res.status(400).json({ message: "endpoint is required" });
        return;
    }
    // Scoped to the current user, not just endpoint, so one user can't tear
    // down another's registration even if they somehow learned the string.
    await PushSubscription.deleteOne({ endpoint, userId: req.user!.id });
    res.json({ message: "Unsubscribed" });
});

/**
 * Everything below reads push history, which spans users. Kept behind the
 * same whole-router gate the rest of the staff API uses, and kept BELOW the
 * two routes above rather than listed per route: a reader added here later
 * is staff-only without anyone having to remember, which is the property
 * worth having.
 */
router.use(requireStaff);

/**
 * @swagger
 * /api/notifications/receipts:
 *  get:
 *    summary: List the current user's own push delivery receipts, most recent first.
 *    responses:
 *      200:
 *        description: Up to 100 most recent receipts
 */
router.get("/receipts", async (req: Request, res: Response) => {
    const receipts = await PushDeliveryReceipt.find({ userId: req.user!.id }).sort({ sentAt: -1 }).limit(100);
    res.json(receipts);
});

/**
 * @swagger
 * /api/notifications/receipts/all:
 *  get:
 *    summary: List every push delivery receipt across all users, admin only. Supports optional status and userId filters plus limit/skip pagination.
 *    parameters:
 *      - in: query
 *        name: status
 *        schema:
 *          type: string
 *      - in: query
 *        name: userId
 *        schema:
 *          type: string
 *      - in: query
 *        name: limit
 *        schema:
 *          type: number
 *      - in: query
 *        name: skip
 *        schema:
 *          type: number
 *    responses:
 *      200:
 *        description: Matching receipts, most recent first
 */
router.get("/receipts/all", requireAdmin, async (req: Request, res: Response) => {
    const { status, userId } = req.query;
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    const skip = Number(req.query.skip) || 0;

    const filter: Record<string, unknown> = {};
    if (status === "sent" || status === "failed") filter.status = status;
    if (typeof userId === "string" && userId) filter.userId = userId;

    const receipts = await PushDeliveryReceipt.find(filter).sort({ sentAt: -1 }).skip(skip).limit(limit);
    res.json(receipts);
});

export default router;
