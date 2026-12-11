import webpush from "web-push";
import PushSubscription from "./PushSubscription";
import PushDeliveryReceipt from "./PushDeliveryReceipt";
import User from "../auth/User";
import AllowedEmail from "../auth/AllowedEmail";
import { DEFAULT_CLIENT_MODULES, type ClientModule } from "../auth/clientModules";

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

/**
 * The owners of one property, and nobody else.
 *
 * The counterpart to sendPushToAllUsers rather than a relaxation of it. That
 * one names guests across every property and must never reach an owner; this
 * one carries a single property's news to the people who own it. Keeping them
 * apart means neither can quietly grow into the other.
 *
 * `build` is given that owner's portal modules and returns what to send them,
 * or null to send nothing - because what an owner may be told, and where the
 * notification can land, both depend on the sections they hold. See
 * ownerNotifications.ts.
 *
 * Three things decide whether an owner hears about their own property, and
 * all three are read now rather than trusted from anything stored earlier:
 *
 *   - the property is still on their account (User.propertyIds),
 *   - their access has not been revoked (the AllowedEmail entry still
 *     exists - removing it is how revocation works), and
 *   - they still hold a section the notification could land in.
 *
 * The middle one is the one worth stating. resolveOwnerScope re-reads it on
 * every request precisely because a stale token must not outlive someone's
 * access; a push subscription outlives a token by a long way, so a revoked
 * owner whose phone is still subscribed would keep hearing about a property
 * they can no longer open. Checked here, they stop hearing immediately.
 */
export async function sendPushToPropertyOwners(
    propertyId: unknown,
    build: (modules: ClientModule[]) => PushPayload | null
): Promise<void> {
    if (!isConfigured || !propertyId) return;

    const owners = await User.find({ role: "owner", propertyIds: propertyId }).select("_id email");
    if (owners.length === 0) return;

    await Promise.all(owners.map(async (owner) => {
        const entry = await AllowedEmail.findOne({ email: owner.email }).select("modules");
        if (!entry) return;                       // access revoked
        const modules = (entry.modules as ClientModule[] | undefined) ?? [...DEFAULT_CLIENT_MODULES];

        const payload = build(modules);
        if (!payload) return;                     // nothing this owner may be told

        const subs = await PushSubscription.find({ userId: owner._id, invalidatedAt: null });
        await Promise.all(subs.map((sub) => sendToSubscription(sub, payload)));
    }));
}
