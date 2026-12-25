import cron from "node-cron";
import Booking from "../bookings/Booking";
import Property from "../properties/property";
import BookingReminder from "./BookingReminder";
import { sendPushToAllUsers } from "./pushService";

// Every date here is a calendar day in the properties' own timezone, not an
// instant. The server runs on UTC (Render), so "tomorrow" worked out from
// Date.now() + 24h would be the wrong day for 5.5 hours of every day.
const TIMEZONE = "Asia/Colombo";
const DAY_MS = 24 * 60 * 60 * 1000;

type ReminderKind = "checkin-today" | "checkin-tomorrow";

/** The calendar date in TIMEZONE, as YYYY-MM-DD. */
function localDateString(instant: Date): string {
    // en-CA formats as YYYY-MM-DD, which is also how the markers below parse.
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: TIMEZONE,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(instant);
}

/**
 * checkIn is stored as a calendar-date marker at UTC midnight (both manually
 * entered bookings and iCal all-day events land on T00:00:00.000Z), so a day
 * is matched as the UTC-midnight range starting at that date.
 */
function dayRange(dateString: string): { start: Date; end: Date } {
    const start = new Date(`${dateString}T00:00:00.000Z`);
    return { start, end: new Date(start.getTime() + DAY_MS) };
}

function addDays(dateString: string, days: number): string {
    const shifted = new Date(new Date(`${dateString}T00:00:00.000Z`).getTime() + days * DAY_MS);
    return shifted.toISOString().slice(0, 10);
}

/**
 * Sends check-in reminders for today and tomorrow.
 *
 * Safe to call as often as you like - every reminder is claimed in the
 * BookingReminder ledger before it is sent, so repeat runs, overlapping runs
 * and restarts can't produce a second notification. That is what makes it
 * reasonable to run hourly: a missed run (the host asleep all morning) still
 * catches up, and a booking entered this evening for tomorrow is still
 * reminded rather than waiting for a once-a-day scan that already happened.
 */
export async function sendBookingReminders(): Promise<void> {
    const today = localDateString(new Date());
    const tomorrow = addDays(today, 1);

    const todayRange = dayRange(today);
    const tomorrowRange = dayRange(tomorrow);

    const bookings = await Booking.find({
        status: { $not: /^cancelled$/i },
        checkIn: { $gte: todayRange.start, $lt: tomorrowRange.end },
    });

    if (bookings.length === 0) {
        console.log(`[Reminders] nothing checking in on ${today} or ${tomorrow}`);
        return;
    }

    const properties = await Property.find();
    const propertyTitleById = new Map(properties.map((p) => [String(p._id), p.title]));

    // One reservation can be several booking rows - a group booking is one
    // row per unit sharing a groupId - and should produce one reminder, not
    // one per unit.
    const byReservation = new Map<string, typeof bookings>();
    for (const booking of bookings) {
        const key = booking.groupId ?? booking.icalUid ?? String(booking._id);
        const existing = byReservation.get(key);
        if (existing) existing.push(booking);
        else byReservation.set(key, [booking]);
    }

    let sent = 0;
    for (const [reminderKey, rows] of byReservation) {
        const booking = rows[0]!;
        const targetDate = localDateString(booking.checkIn);
        const arrivesToday = booking.checkIn >= todayRange.start && booking.checkIn < todayRange.end;

        // Only the most urgent reminder for a stay is sent. Without this, a
        // day-before reminder that was missed (and so is only going out now,
        // on the day itself) would land alongside the same-day one, two
        // near-identical notifications minutes apart.
        const kind: ReminderKind = arrivesToday ? "checkin-today" : "checkin-tomorrow";

        if (!(await claim(reminderKey, kind, targetDate, "sent"))) continue;

        // Claimed so it can never fire later, now that it has been overtaken.
        if (arrivesToday) await claim(reminderKey, "checkin-tomorrow", targetDate, "superseded");

        const propertyTitle = propertyTitleById.get(String(booking.propertyId)) ?? "Booking reminder";
        const unitSuffix = rows.length > 1 ? ` (${rows.length} units)` : "";

        await sendPushToAllUsers({
            title: propertyTitle,
            body: `Arrives ${arrivesToday ? "today" : "tomorrow"} — ${booking.guestName}${unitSuffix}, until ${booking.checkOut.toDateString()}`,
            url: `/bookings/${booking._id}/edit`,
        }).catch((err) => console.error("[Reminders] send failed", err));
        sent++;
    }

    console.log(`[Reminders] ${today}/${tomorrow}: ${byReservation.size} reservation(s) due, ${sent} reminder(s) sent`);
}

/**
 * Claims a reminder slot. Returns false when another run already holds it -
 * the unique index, not this function's own checking, is what rules out a
 * second notification.
 */
async function claim(reminderKey: string, kind: ReminderKind, targetDate: string, outcome: "sent" | "superseded"): Promise<boolean> {
    try {
        await BookingReminder.create({ reminderKey, kind, targetDate, outcome });
        return true;
    } catch (error: any) {
        if (error?.code === 11000) return false;
        throw error;
    }
}

// Hourly, but only during waking hours, and with the timezone pinned.
//
// The timezone matters because node-cron reads the host clock otherwise,
// which on Render is UTC - an 8am schedule would really fire at 2:30am local.
//
// The 07-21 window matters because a reminder goes out on the first scan that
// sees the stay, and "tomorrow" starts at midnight: running round the clock
// would deliver every day-before reminder at 00:15, and every same-day one at
// 00:15 the following night. Starting at 07:00 means the day's first scan is
// the one that notifies. Hourly within the window is still worth it (and
// costs nothing, since the ledger makes repeat runs no-ops) so a booking
// entered during the day for tomorrow is picked up within the hour instead of
// waiting for the next morning.
export const startBookingReminderCron = () => {
    cron.schedule(
        "15 7-21 * * *",
        () => {
            console.log("Running booking reminders...");
            sendBookingReminders().catch((err) => console.error("[Reminders] run failed", err));
        },
        { timezone: TIMEZONE }
    );
};
