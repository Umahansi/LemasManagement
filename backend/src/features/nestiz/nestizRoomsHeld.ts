// Rooms held back from sale: capacity that exists but is deliberately not
// offered, on top of whatever is genuinely booked.
//
// Nestiz has no per-night "available" field to set directly - its own
// arithmetic is fixed: "available = units, minus the stays" (its docs,
// verbatim). units is the listing's total and cannot vary by night, and
// "stays" means real booking.create records. So a hold is not a number we
// send - it is a synthetic booking.create for the held quantity (the
// `rooms` field Nestiz already supports: "Units of this room type... 1 for
// a rental"), covering exactly the held nights, with no guest behind it.
// Pulling it back to 0 means cancelling that synthetic booking, nothing else.
//
// Default is 0 held everywhere: a room type with no heldRanges behaves
// exactly as it did before this file existed.
//
// Everything here is pure - no Nestiz call, no database - so the arithmetic
// and the diffing can be tested without either.

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** What the user entered: this many rooms held back, for these dates. */
export type HeldOverride = {
    from: Date;
    to: Date;
    held: number;
};

/** One night's held count, before coalescing into ranges. */
export type ResolvedHeld = {
    from: string;
    to: string;
    held: number;
};

const isoOf = (d: Date): string => d.toISOString().slice(0, 10);

/**
 * Night-by-night held count across the window, then coalesced into runs of
 * equal value - the same approach resolveRateCalendar uses for rates, for
 * the same reason: a year is 365 cheap iterations, and the bugs live in
 * interval-splitting arithmetic, not in a loop.
 *
 * Only runs with held > 0 are returned: a night nobody is holding back is not
 * something Nestiz needs to hear about.
 */
export function resolveHeldCalendar(
    overrides: HeldOverride[],
    from: Date,
    to: Date
): ResolvedHeld[] {
    const nights = Math.round((to.getTime() - from.getTime()) / MS_PER_DAY) + 1;
    if (nights <= 0) return [];

    const perNight: number[] = new Array(nights).fill(0);
    for (const o of overrides) {
        if (!(o.held > 0)) continue;
        const start = Math.max(0, Math.round((o.from.getTime() - from.getTime()) / MS_PER_DAY));
        const end = Math.min(nights - 1, Math.round((o.to.getTime() - from.getTime()) / MS_PER_DAY));
        // Later entries in the array win on an overlap, same rule as the
        // rate ranges: the user's most recent edit of a date is the one
        // that counts, not whichever happens to sort first.
        for (let i = start; i <= end; i++) if (i >= 0) perNight[i] = o.held;
    }

    const result: ResolvedHeld[] = [];
    let runStart = 0;
    for (let i = 1; i <= nights; i++) {
        if (i < nights && perNight[i] === perNight[runStart]) continue;
        if (perNight[runStart]! > 0) {
            result.push({
                from: isoOf(new Date(from.getTime() + runStart * MS_PER_DAY)),
                to: isoOf(new Date(from.getTime() + (i - 1) * MS_PER_DAY)),
                held: perNight[runStart]!,
            });
        }
        runStart = i;
    }
    return result;
}

/**
 * What a staff member sees on the Rates page: the same subtraction Nestiz
 * itself does, so the number shown here never disagrees with the "left" a
 * platform shows. Never negative - a typo that holds back more than exists
 * reads as "fully held", not as a negative room count.
 */
export const availableFor = (units: number, held: number, bookedInLemas: number): number =>
    Math.max(0, units - Math.max(0, held) - Math.max(0, bookedInLemas));

/** A held count that cannot be sent, and why. */
export function validateHeldOverride(
    raw: { from?: unknown; to?: unknown; held?: unknown },
    maxUnits: number
): string | null {
    const held = Number(raw?.held);
    if (!Number.isInteger(held) || held < 0) return 'Rooms held must be a whole number, 0 or more.';
    if (held > maxUnits) return `Only ${maxUnits} room(s) of this type exist - cannot hold ${held}.`;
    if (!raw?.from || !raw?.to) return 'Both dates are required.';
    return null;
}

/** One hold Nestiz already carries, as a booking.create we made. */
export type StoredHold = { from: string; to: string; held: number; nestizBookingId: string };

export type HoldSyncPlan = {
    /** Unchanged - same dates, same count. Nothing to send. */
    keep: StoredHold[];
    /** No longer wanted at that count or those dates - release on Nestiz. */
    cancel: StoredHold[];
    /** Not yet on Nestiz - create a booking.create for these. */
    create: ResolvedHeld[];
};

const holdKey = (r: { from: string; to: string; held: number }) => `${r.from}|${r.to}|${r.held}`;

/**
 * The diff between what should be held and what Nestiz currently has booked
 * on our behalf for holding. A changed range is a cancel-and-create rather
 * than a patch: Nestiz's own booking.update only ever touches a few fields,
 * and a hold that moved or changed size is simplest treated as a new one.
 */
export function planHeldSync(desired: ResolvedHeld[], existing: StoredHold[]): HoldSyncPlan {
    const desiredKeys = new Set(desired.map(holdKey));
    const existingKeys = new Set(existing.map(holdKey));
    return {
        keep: existing.filter((e) => desiredKeys.has(holdKey(e))),
        cancel: existing.filter((e) => !desiredKeys.has(holdKey(e))),
        create: desired.filter((d) => !existingKeys.has(holdKey(d))),
    };
}

/** One real booking whose dates fall inside a held range - a likely double-count. */
export type HoldConflict = {
    from: string;
    to: string;
    held: number;
    bookingId: string;
    checkIn: string;
    checkOut: string;
};

/**
 * Real bookings that landed on top of a hold.
 *
 * The hold was Lemas guessing a sale was coming; this is that sale actually
 * arriving as a booking (most often an OTA import through Nestiz). Nestiz
 * now has BOTH the synthetic hold and the real booking reducing availability,
 * so the same room is counted twice. This never reduces anything by itself -
 * a human decides whether to shrink or remove the hold - it only says where
 * to look.
 */
export function holdConflicts(
    heldRanges: ResolvedHeld[],
    bookings: { _id: string; checkIn: Date; checkOut: Date }[]
): HoldConflict[] {
    const conflicts: HoldConflict[] = [];
    for (const range of heldRanges) {
        const rangeFrom = new Date(`${range.from}T00:00:00Z`).getTime();
        // Exclusive like a checkout date: the night of `to` is the last one held.
        const rangeTo = new Date(`${range.to}T00:00:00Z`).getTime() + MS_PER_DAY;
        for (const b of bookings) {
            if (b.checkIn.getTime() < rangeTo && b.checkOut.getTime() > rangeFrom) {
                conflicts.push({
                    from: range.from, to: range.to, held: range.held,
                    bookingId: String(b._id),
                    checkIn: isoOf(b.checkIn), checkOut: isoOf(new Date(b.checkOut.getTime() - MS_PER_DAY)),
                });
            }
        }
    }
    return conflicts;
}
