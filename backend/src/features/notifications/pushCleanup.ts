import cron from "node-cron";
import PushSubscription from "./PushSubscription";
import PushDeliveryReceipt from "./PushDeliveryReceipt";
import BookingReminder from "./BookingReminder";

const SUBSCRIPTION_RETENTION_DAYS = 90;
const RECEIPT_RETENTION_DAYS = 90;
// Only has to outlive the stay it refers to - once the check-in date is well
// past, the ledger row can't suppress anything that would still be sent.
const REMINDER_RETENTION_DAYS = 90;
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

export async function cleanupOldReminders(): Promise<void> {
    const cutoff = new Date(Date.now() - REMINDER_RETENTION_DAYS * DAY_MS);
    const result = await BookingReminder.deleteMany({ sentAt: { $lt: cutoff } });
    console.log(`[Push Cleanup] removed ${result.deletedCount ?? 0} old booking reminders`);
}

// Separate jobs (staggered) rather than one doing all three, and daily rather
// than hourly like the iCal sync - a 90-day retention window doesn't need
// frequent polling, and running overnight avoids any contention with the
// hourly iCal sync and reminder scan.
export const startPushCleanupCrons = () => {
    cron.schedule("0 3 * * *", () => {
        console.log("Running expired push subscription cleanup...");
        cleanupExpiredSubscriptions();
    });
    cron.schedule("30 3 * * *", () => {
        console.log("Running push delivery receipt cleanup...");
        cleanupOldReceipts();
    });
    cron.schedule("45 3 * * *", () => {
        console.log("Running booking reminder cleanup...");
        cleanupOldReminders();
    });
};
