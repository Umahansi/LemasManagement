// The "direct bookings only" iCal feed, for a channel manager (Nestiz) to
// import. Deliberately separate from icalExport.ts, which builds a different
// feed for a different reader:
//
//   icalExport.ts  - merged occupancy ranges, pasted into an OTA's own
//                    calendar-sync box. UIDs are positional ("closed-<ms>")
//                    because the ranges themselves are the unit of meaning.
//   this file      - one VEVENT per booking, UID derived from the booking's
//                    _id so it is stable across every regeneration. A channel
//                    manager tracks reservations by UID: a UID that changes
//                    reads as "old one cancelled, new one created".
//
// The loop this feed must never create: Lemas imports reservations from the
// OTAs (icalSync.ts, channelSync.ts). If an imported reservation were exported
// back out, the channel manager would close those nights, that closure would
// come back through the next import as fresh occupancy, and a night cancelled
// upstream could never reopen - each side would hold it closed on the other's
// authority. So only bookings that originated INSIDE Lemas go out.
//
// Nothing is missed by that, because Nestiz imports Airbnb's and Expedia's
// calendars from those platforms' own iCal links, and learns Booking.com's
// reservations through the channel connection itself. Every platform therefore
// reaches Nestiz by exactly one route, and this feed covers the one route
// nothing else can: the bookings that exist only in Lemas.
//
// This is why the filter below excludes a platform-sourced booking even when
// staff keyed it in by hand rather than a sync importing it. Widening it to
// carry other platforms' reservations would duplicate what Nestiz already has
// from them, not fill a gap.
//
// The feed URL is public and unauthenticated, so it carries dates and nothing
// else - no guest name, contact details, price or notes.

import { formatIcsDate, formatIcsTimestamp } from './icalExport';

export type DirectBookingLike = {
    _id: unknown;
    checkIn: Date;
    checkOut: Date;
    icalUid?: string | null;
    source?: string | null;
    status?: string | null;
};

export type DirectEvent = { uid: string; start: Date; end: Date; summary: string };

/**
 * Sources that mean "this reservation belongs to a platform", whether it was
 * synced in or typed in by staff who picked the platform's name.
 *
 * Compared case-insensitively on purpose: the live data holds both "airbnb"
 * and "Airbnb", and both "Confirmed" and "confirmed" (see the status list
 * below) - nothing has ever normalised either field, and a feed that is wrong
 * for half the rows because of letter case is worse than no feed.
 */
const PLATFORM_SOURCES = [
    'booking.com', 'booking', 'bookingcom', 'bookings.com',
    'airbnb', 'expedia', 'agoda', 'vrbo', 'google', 'nestiz', 'channex',
    'ical', 'tripadvisor', 'hostelworld', 'trip.com', 'ctrip',
];

// A booking in any of these states no longer occupies the room, so the night
// must stay open for the platforms to sell.
const INACTIVE_STATUSES = [
    'cancelled', 'canceled', 'cancel',
    'no-show', 'noshow', 'no show',
    'declined', 'rejected', 'deleted', 'void', 'voided', 'expired',
];

const normalise = (raw: unknown): string => String(raw ?? '').trim().toLowerCase();

/** True when this booking was created in Lemas rather than imported. */
export function isDirectBooking(booking: DirectBookingLike): boolean {
    // icalUid is the authoritative importer marker: every sync path sets it
    // (icalSync.ts uses the feed's own UID, channelSync.ts uses
    // "<channel>:<connectionId>:<first night>"), and nothing else ever does.
    // Checked first because it does not depend on how anyone spelled a source.
    if (normalise(booking.icalUid) !== '') return false;

    // Then the source, which catches a platform reservation keyed in by hand -
    // the live data has one booking.com booking with no icalUid at all. The
    // platform already holds those dates, so sending them back is at best
    // redundant and at worst a block sitting on top of a real reservation.
    if (PLATFORM_SOURCES.includes(normalise(booking.source))) return false;

    return !INACTIVE_STATUSES.includes(normalise(booking.status));
}

// Sri Lanka is a fixed UTC+5:30 with no daylight saving, so a plain offset is
// exact here - no timezone database needed. "Today" has to be decided in
// Colombo rather than UTC because between 18:30 and 24:00 local the UTC date
// is still yesterday, and a stay checking out today would otherwise be
// dropped from the feed half a day early.
const COLOMBO_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function todayInColombo(now: Date = new Date()): Date {
    const local = new Date(now.getTime() + COLOMBO_OFFSET_MS);
    return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
}

/**
 * The bookings this feed should carry: created in Lemas, still active, and not
 * already over. A stay checking out today is kept - its earlier nights are
 * still occupied, and DTEND is exclusive so the checkout day itself stays
 * sellable.
 */
export function selectDirectBookings<T extends DirectBookingLike>(bookings: T[], today: Date): T[] {
    return bookings.filter((b) => isDirectBooking(b) && b.checkOut.getTime() >= today.getTime());
}

export function toDirectEvents(bookings: DirectBookingLike[]): DirectEvent[] {
    return bookings.map((b) => ({
        uid: `booking-${String(b._id)}@lemasmanagement`,
        start: b.checkIn,
        end: b.checkOut,
        summary: 'Reserved',
    }));
}

// RFC 5545 3.1: escape before folding, since the escapes add octets.
const escapeText = (value: string): string =>
    value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

/**
 * RFC 5545 3.1 content-line folding: no line over 75 *octets*, continuations
 * marked by CRLF plus one leading space. Measured in UTF-8 bytes rather than
 * characters, and never split mid-sequence - a split multi-byte character
 * would make the feed invalid for any strict parser.
 */
export function foldLine(line: string): string {
    const bytes = Buffer.from(line, 'utf8');
    if (bytes.length <= 75) return line;

    const pieces: string[] = [];
    let start = 0;
    // The first line may use all 75 octets; every continuation spends one on
    // its leading space.
    let budget = 75;
    while (start < bytes.length) {
        let end = Math.min(start + budget, bytes.length);
        // 0b10xxxxxx is a UTF-8 continuation byte - back up off the middle of
        // a character.
        while (end > start + 1 && end < bytes.length && (bytes[end]! & 0xc0) === 0x80) end--;
        pieces.push(bytes.subarray(start, end).toString('utf8'));
        start = end;
        budget = 74;
    }
    return pieces.join('\r\n ');
}

/**
 * A complete iCal feed. Always valid, including with no events at all - a
 * channel manager polling this must get an empty calendar ("nothing is
 * blocked") rather than an error it might retry or misread.
 */
export function buildDirectIcsFeed(events: DirectEvent[], now: Date = new Date()): string {
    const stamp = formatIcsTimestamp(now);
    const lines: string[] = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Lemas Management//Direct Export//EN',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
    ];

    for (const event of events) {
        lines.push(
            'BEGIN:VEVENT',
            `UID:${event.uid}`,
            `DTSTAMP:${stamp}`,
            `DTSTART;VALUE=DATE:${formatIcsDate(event.start)}`,
            `DTEND;VALUE=DATE:${formatIcsDate(event.end)}`,
            `SUMMARY:${escapeText(event.summary)}`,
            'END:VEVENT'
        );
    }

    lines.push('END:VCALENDAR');
    // Trailing CRLF: RFC 5545 content lines are terminated, not separated.
    return lines.map(foldLine).join('\r\n') + '\r\n';
}

/**
 * Room types are not a table - they are the distinct `Unit.type` strings of a
 * property ("Deluxe Room", "Deluxe Villa"). There is therefore no room-type
 * id to put in a URL, so the slug of the name stands in for one.
 */
export const roomTypeSlug = (raw: unknown): string =>
    String(raw ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
