import { roundToDay } from '../channels/calendarDays';

export type ExportableBooking = {
    _id: unknown;
    checkIn: Date;
    checkOut: Date;
};

function pad(value: number): string {
    return String(value).padStart(2, '0');
}

// Whole-day (VALUE=DATE) formatting, read via UTC getters so the output
// doesn't depend on the server's local timezone - checkIn/checkOut are stored
// as UTC midnight of the intended calendar day (matching how `new Date("YYYY-MM-DD")`
// parses a plain date string), so UTC getters recover that date exactly.
export function formatIcsDate(raw: Date): string {
    // Nearest UTC midnight - a booking saved by a server on Sri Lanka time
    // (5 Jan stored as 4 Jan 18:30 UTC) must still go out as 5 Jan.
    const date = roundToDay(raw);
    return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;
}

export function formatIcsTimestamp(date: Date): string {
    return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

/**
 * Builds a plain-text iCal feed blocking each booking's date range, for a
 * property owner to paste into Booking.com's Extranet "Sync calendars" /
 * "Import calendar" feature so it closes those dates there too. Deliberately
 * generic (no guest name/contact details) since this URL is handed to a
 * third party. Callers must exclude bookings whose source is already
 * 'booking.com' - re-exporting Booking.com's own reservations back to itself
 * is redundant (it already has those dates blocked).
 */
export function buildIcsFeed(bookings: ExportableBooking[]): string {
    const now = formatIcsTimestamp(new Date());
    const lines: string[] = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Lemas Management//Booking Export//EN',
        'CALSCALE:GREGORIAN',
    ];

    for (const booking of bookings) {
        lines.push(
            'BEGIN:VEVENT',
            `UID:${String(booking._id)}@lemasmanagement`,
            `DTSTAMP:${now}`,
            `DTSTART;VALUE=DATE:${formatIcsDate(booking.checkIn)}`,
            `DTEND;VALUE=DATE:${formatIcsDate(booking.checkOut)}`,
            'SUMMARY:Closed - Not available',
            'END:VEVENT'
        );
    }

    lines.push('END:VCALENDAR');
    return lines.join('\r\n');
}
