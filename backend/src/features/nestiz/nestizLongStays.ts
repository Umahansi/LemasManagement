// What to do with a stay Nestiz cannot hold as a single booking.
//
// Nestiz refuses a booking longer than 90 nights ("At most 90 nights."), and
// a push that fails is a night left open on every platform. Two shapes solve
// it, and which one applies turns on whether there is actually a guest:
//
//   a block with no guest   -> closed nights on the calendar
//   a real stay             -> several consecutive bookings
//
// The distinction matters beyond the length limit. A maintenance week or an
// owner stay is not a reservation: nobody is arriving, there is no name worth
// sending to a third party, and Nestiz's own booking endpoints would have us
// invent a guest. Closing the nights says exactly what is true - the room
// cannot be sold - and nothing more.
//
// Everything here is pure so the decisions can be tested without a database
// or a network.

export const MAX_NESTIZ_NIGHTS = 90;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type StayShape = 'booking' | 'split' | 'closed';

export type BlockLike = {
    checkIn: Date;
    checkOut: Date;
    guestName?: string | null;
    guestEmail?: string | null;
    guestPhone?: string | null;
};

export const nightsBetween = (checkIn: Date, checkOut: Date): number =>
    Math.max(0, Math.round((checkOut.getTime() - checkIn.getTime()) / MS_PER_DAY));

/**
 * Names the syncs give a stay when the platform did not disclose a guest, and
 * the words staff use for a block they are entering by hand.
 *
 * Matched loosely on purpose: nobody types these consistently, and the cost of
 * a false positive is small (the nights close either way) while the cost of a
 * miss is a fabricated guest sent to a channel manager.
 */
const BLOCK_WORDS = /^(maintenance|owner|owner stay|blocked|block|closed|not available|unavailable|repair|renovation|cleaning|out of service)\b/i;
const PLACEHOLDER_GUEST = /\bguest$/i;   // "Booking.com Guest", "Airbnb Guest", ...

/**
 * Whether this is a block rather than somebody's stay.
 *
 * Contact details are the strongest signal: a real reservation almost always
 * carries an email or a phone, and a maintenance block never does. The name is
 * the fallback for hand-entered blocks and for the placeholder names the iCal
 * syncs assign when a platform withholds the guest.
 */
export function isBlockWithoutGuest(booking: BlockLike): boolean {
    if (booking.guestEmail || booking.guestPhone) return false;
    const name = String(booking.guestName ?? '').trim();
    if (!name) return true;
    return BLOCK_WORDS.test(name) || PLACEHOLDER_GUEST.test(name);
}

/**
 * Which shape a stay has to take.
 *
 * Anything Nestiz can hold as one booking stays one booking, block or not - a
 * two-night maintenance stop already works as a booking today and there is no
 * reason to change it. Only the over-long ones need deciding.
 */
export function shapeFor(booking: BlockLike): StayShape {
    const nights = nightsBetween(booking.checkIn, booking.checkOut);
    if (nights <= MAX_NESTIZ_NIGHTS) return 'booking';
    return isBlockWithoutGuest(booking) ? 'closed' : 'split';
}

export type DateRange = { arrival: string; departure: string; nights: number };

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Cuts a stay into consecutive pieces of at most `max` nights.
 *
 * Each piece ends where the next begins, so the nights stay contiguous with no
 * gap a platform could sell into. `from` lets the caller drop nights that have
 * already passed - Nestiz rejects a range ending before yesterday, and a stay
 * that began in the past still has its remaining nights to protect.
 */
export function splitStay(
    checkIn: Date,
    checkOut: Date,
    options: { max?: number; from?: Date } = {}
): DateRange[] {
    const max = options.max ?? MAX_NESTIZ_NIGHTS;
    const floor = options.from && options.from > checkIn ? options.from : checkIn;
    if (checkOut <= floor) return [];

    const pieces: DateRange[] = [];
    let cursor = new Date(floor.getTime());
    while (cursor < checkOut) {
        const end = new Date(Math.min(cursor.getTime() + max * MS_PER_DAY, checkOut.getTime()));
        pieces.push({
            arrival: isoDay(cursor),
            departure: isoDay(end),
            nights: nightsBetween(cursor, end),
        });
        cursor = end;
    }
    return pieces;
}

/**
 * The calendar ranges that close a block's nights, or reopen them.
 *
 * Reopening only clears the closed flag; it never claims a night is free.
 * Availability is units minus bookings, so a night still held by a real
 * reservation stays unsellable - which means releasing a block cannot
 * accidentally resell an occupied room.
 *
 * Capped at 730 nights from `from`, the furthest Nestiz accepts, and split
 * across calls by the caller if it ever needed more than 500 ranges - it never
 * does here, because a block is one contiguous range.
 */
export function closedRangesFor(
    checkIn: Date,
    checkOut: Date,
    options: { closed: boolean; from?: Date; horizonDays?: number }
): { from: string; to: string; closed: boolean }[] {
    const floor = options.from && options.from > checkIn ? options.from : checkIn;
    if (checkOut <= floor) return [];

    const horizon = new Date(floor.getTime() + (options.horizonDays ?? 730) * MS_PER_DAY);
    const end = checkOut > horizon ? horizon : checkOut;
    if (end <= floor) return [];

    // `to` is inclusive in Nestiz's calendar, but checkOut is the morning the
    // guest leaves - that night is not occupied - so the last closed night is
    // the day before.
    const lastNight = new Date(end.getTime() - MS_PER_DAY);
    if (lastNight < floor) return [];

    return [{ from: isoDay(floor), to: isoDay(lastNight), closed: options.closed }];
}
