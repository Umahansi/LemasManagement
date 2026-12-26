// Where a booking came from, as the Source dropdown shows it.
//
// The stored value and the displayed list disagree on capitalisation. Every
// synced booking stores its source lower-case - the iCal syncs write
// "booking.com" and "airbnb", and so does the channel manager - while this
// list is capitalised for people to read.
//
// That matters more than it looks. A <select> whose value matches none of its
// options renders as the first one, so a Booking.com reservation appeared as
// "Manual"; touching the dropdown would then have written "Manual" back,
// which decides whether Lemas treats the booking as its own and pushes it to
// the channel manager. A display quirk that quietly rewrites where a booking
// came from is not a display quirk.

export const SOURCES = ['Manual', 'Booking.com', 'Airbnb', 'Expedia', 'Agoda', 'Travel Agent', 'Walk-in'];

/** The canonical spelling of a stored source, so the select can match it. */
export function canonicalSource(current: string | null | undefined): string {
    const value = String(current ?? '').trim();
    if (!value) return 'Manual';
    return SOURCES.find((s) => s.toLowerCase() === value.toLowerCase()) ?? value;
}

/**
 * The options to offer for a booking whose source is `current`.
 *
 * A value that differs only in case is covered by the canonical option.
 * Anything genuinely unknown is added as its own option rather than being
 * silently turned into Manual - an unrecognised source is still a fact about
 * the booking, and losing it is worse than showing it.
 */
export function sourceOptionsFor(current: string | null | undefined): string[] {
    const value = String(current ?? '').trim();
    if (!value) return SOURCES;
    if (SOURCES.some((s) => s.toLowerCase() === value.toLowerCase())) return SOURCES;
    return [...SOURCES, value];
}

const PLATFORM = /^(booking(\.?com)?|airbnb|expedia(\.com)?|agoda(\.com)?)$/i;

/**
 * A platform reservation staff typed in themselves. Deleting it here only
 * removes it from Lemas; the guest is still booked on the platform.
 * Mirrors backend/src/features/bookings/notCancelled.ts.
 */
export const isTypedPlatformBooking = (b: { source?: string; createdBy?: string; icalUid?: string }): boolean =>
    PLATFORM.test((b.source ?? '').trim()) && Boolean(b.createdBy) && !b.icalUid;

/** The question to ask before cancelling, true to what will happen. */
export function cancelQuestion(what: string, rooms: number, typedPlatform: boolean, source: string): string {
    const covers = rooms > 1 ? ` It covers ${rooms} rooms, and all of them will be removed.` : '';
    return typedPlatform
        ? `Remove ${what} from Lemas?${covers}\n\nThis does NOT cancel it on ${source}. If the guest is still coming, keep it here: removing it can put the room back on sale.`
        : `Cancel ${what}?${covers} It leaves the calendar but stays in Bookings, marked Cancelled.`;
}
