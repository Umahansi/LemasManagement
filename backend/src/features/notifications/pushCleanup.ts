import cron from "node-cron";
import PushSubscription from "./PushSubscription";
import PushDeliveryReceipt from "./PushDeliveryReceipt";

const SUBSCRIPTION_RETENTION_DAYS = 90;
const RECEIPT_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export async function cleanupExpiredSubscriptions(): Promise<void> {
    const cutoff = new Date(Date.now() - SUBSCRIPTION_RETENTION_DAYS * DAY_MS);
    const result = await PushSubscription.deleteMany({ invalidatedAt: { $ne: null, $lt: cutoff } });
    console.log(`[Push Cleanup] removed ${result.deletedCount ?? 0} expired subscriptions`);
}

export async function cleanupOldReceipts(): Promise<void> {
    const cutoff = new Date(Date.now() - RECEIPT_RETENTION_DAYS * DAY_MS);
    const result = await PushDeliveryReceipt.deleteMany({ sentAt: { $lt: cutoff } });
    console.log(`[Push Cleanup] removed ${result.deletedCount ?? 0} old delivery receipts`);
}

// Two separate jobs (staggered 30 min apart) rather than one doing both, and
// daily rather than hourly like the iCal sync - a 90-day retention window
// doesn't need frequent polling, and running overnight avoids any contention
// with the hourly iCal sync.
export const startPushCleanupCrons = () => {
    cron.schedule("0 3 * * *", () => {
        console.log("Running expired push subscription cleanup...");
        cleanupExpiredSubscriptions();
    });
    cron.schedule("30 3 * * *", () => {
        console.log("Running push delivery receipt cleanup...");
        cleanupOldReceipts();
    });
};
