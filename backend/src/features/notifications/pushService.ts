import webpush from "web-push";
import PushSubscription from "./PushSubscription";
import PushDeliveryReceipt from "./PushDeliveryReceipt";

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
            JSON.stringify(payload)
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

export async function sendPushToAllUsers(payload: PushPayload): Promise<void> {
    if (!isConfigured) return;
    const subs = await PushSubscription.find({ invalidatedAt: null });
    await Promise.all(subs.map((sub) => sendToSubscription(sub, payload)));
}
