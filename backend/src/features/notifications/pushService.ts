import webpush from "web-push";
import PushSubscription from "./PushSubscription";
import PushDeliveryReceipt from "./PushDeliveryReceipt";
import User from "../auth/User";

type PushSubscriptionDoc = Awaited<ReturnType<typeof PushSubscription.find>>[number];

export type PushPayload = {
    title: string;
    body: string;
    url?: string;
};

// Every send function below no-ops when this is false, so a deployment
// missing VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY (e.g. a fresh local .env) never
// crashes booking creation - it just silently skips notifications.
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY;
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;
export const isConfigured = Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);

if (isConfigured) {
    webpush.setVapidDetails(
        process.env.VAPID_SUBJECT ?? "mailto:admin@example.com",
        VAPID_PUBLIC_KEY as string,
        VAPID_PRIVATE_KEY as string
    );
} else {
    console.warn("[push] VAPID keys not configured - push notifications disabled");
}

async function sendToSubscription(sub: PushSubscriptionDoc, payload: PushPayload): Promise<void> {
    try {
        await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: sub.keys as { p256dh: string; auth: string } },
            JSON.stringify(payload),
            {
                // Without this the push goes out at the protocol's default
                // "normal" urgency, which Android treats as deferrable: once
                // the screen is off and the phone is in Doze, the message
                // waits for the next maintenance window instead of arriving,
                // so it only shows up when the phone is next picked up.
                // These are arrival and check-in alerts that are worthless
                // late, which is exactly what "high" is for - it wakes the
                // device. Apple's push service reads the same header.
                urgency: "high",
                // A phone that is off or out of signal should still get the
                // alert when it comes back, but a day-old "arrives tomorrow"
                // is just confusing, so let it expire instead.
                TTL: 12 * 60 * 60,
            }
        );
        sub.lastSuccessAt = new Date();
        sub.failureCount = 0;
        await sub.save();
        await PushDeliveryReceipt.create({
            userId: sub.userId,
            endpoint: sub.endpoint,
            title: payload.title,
            body: payload.body,
            status: "sent",
        });
    } catch (error: any) {
        const statusCode: number | undefined = error?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
            // Permanently gone - stop sending to it, but leave the row for
            // pushCleanup.ts's 90-day grace window rather than deleting now.
            sub.invalidatedAt = new Date();
        } else {
            sub.failureCount += 1;
        }
        await sub.save();
        await PushDeliveryReceipt.create({
            userId: sub.userId,
            endpoint: sub.endpoint,
            title: payload.title,
            body: payload.body,
            status: "failed",
            statusCode: statusCode ?? null,
            errorMessage: error?.message ?? String(error),
        });
    }
}

export async function sendPushToUser(userId: string, payload: PushPayload): Promise<void> {
    if (!isConfigured) return;
    const subs = await PushSubscription.find({ userId, invalidatedAt: null });
    await Promise.all(subs.map((sub) => sendToSubscription(sub, payload)));
}

/**
 * Every member of staff, and deliberately nobody else. These notifications
 * name guests and span every property, so they must never reach a property
 * owner. requireStaff already stops an owner subscribing in the first place;
 * resolving the audience by role here means a subscription that predates
 * that guard - or any later route that forgets it - still can't receive one.
 */
export async function sendPushToAllUsers(payload: PushPayload): Promise<void> {
    if (!isConfigured) return;
    const staff = await User.find({ role: { $in: ["admin", "staff"] } }).select("_id");
    const subs = await PushSubscription.find({
        invalidatedAt: null,
        userId: { $in: staff.map((u) => u._id) },
    });
    await Promise.all(subs.map((sub) => sendToSubscription(sub, payload)));
}
