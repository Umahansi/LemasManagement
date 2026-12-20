// Turning Lemas's rate settings into the dated ranges Nestiz takes.
//
// A room type has a base USD rate and any number of dated overrides - a
// Christmas rate, a low-season rate, a one-off weekend. Nestiz wants
// non-overlapping ranges, at most 500 of them and 730 nights, and treats the
// last of any overlapping pair as the winner. Rather than rely on that, this
// resolves the overlaps itself so what is sent says exactly what is meant.
//
// Resolved night by night and then coalesced, rather than by interval
// arithmetic. A year is 365 iterations, which costs nothing, and the
// alternative - splitting and merging intervals by hand - is where the bugs
// live. Two adjacent ranges at the same price come out as one range.
//
// Everything here is pure, so the arithmetic can be tested without a database
// or a network.

export const MAX_RANGES_PER_CALL = 500;
export const MAX_NIGHTS_PER_CALL = 730;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** An override the user entered: these dates cost this much. */
export type RateOverride = {
    /** Inclusive first night. */
    from: Date;
    /** Inclusive last night - the guest sleeps this night too. */
    to: Date;
    rateUSD: number;
    minStay?: number | null;
    /**
     * Shut for the dates it covers. The rate still travels with it, so
     * reopening the nights restores the price they were closed at rather
     * than silently falling back to the standard one.
     */
    closed?: boolean | null;
    label?: string | null;
};

export type ResolvedRange = {
    from: string;
    to: string;
    /** Left out for a night that has no price at all - see resolveRateCalendar. */
    rate?: number;
    closed: boolean;
    min_stay?: number;
};

/**
 * The one price that stands for a room type, and where it came from.
 *
 * A room type can be priced by its base rate, by dated ranges only, or not at
 * all. Screens that need to name a single figure - the channel options list,
 * the occupancy explanation - have to ask rather than reach for otaRateUSD,
 * which is how they ended up printing "$0 per night" for a room type that
 * sells perfectly well on its dates.
 *
 * Dated-only takes the lowest, so what is shown is a price the room really
 * charges on some night rather than an average of none of them.
 */
export function effectiveRateUSD(roomType: {
    otaRateUSD?: number | null | undefined;
    rateRanges?: { rateUSD: number }[] | null | undefined;
}): { rate: number | null; source: 'base' | 'dated' | null } {
    if (typeof roomType.otaRateUSD === 'number' && roomType.otaRateUSD > 0) {
        return { rate: roomType.otaRateUSD, source: 'base' };
    }
    const dated = (roomType.rateRanges ?? [])
        .map((r) => Number(r.rateUSD))
        .filter((r) => Number.isFinite(r) && r > 0);
    if (dated.length === 0) return { rate: null, source: null };
    return { rate: Math.min(...dated), source: 'dated' };
}

/** Whether anything at all would price a night of this room type. */
export const hasAnyPrice = (roomType: {
    otaRateUSD?: number | null | undefined;
    rateRanges?: { rateUSD: number }[] | null | undefined;
}): boolean => effectiveRateUSD(roomType).rate !== null;

const isoDay = (d: Date): string => d.toISOString().slice(0, 10);
const atMidnightUtc = (d: Date): Date =>
    new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/**
 * What one night costs, and its minimum stay.
 *
 * Later overrides win over earlier ones, so a specific weekend entered after
 * a broad season rate takes precedence - which is what someone means when
 * they add a narrower rule on top of a wider one.
 */
export function rateForNight(
    night: Date,
    base: number,
    overrides: RateOverride[]
): { rate: number; closed: boolean; minStay?: number } {
    const t = atMidnightUtc(night).getTime();
    let rate = base;
    let closed = false;
    let minStay: number | undefined;
    for (const o of overrides) {
        if (t >= atMidnightUtc(o.from).getTime() && t <= atMidnightUtc(o.to).getTime()) {
            rate = o.rateUSD;
            closed = o.closed === true;
            minStay = typeof o.minStay === 'number' && o.minStay > 0 ? o.minStay : undefined;
        }
    }
    return minStay === undefined ? { rate, closed } : { rate, closed, minStay };
}

/**
 * The ranges to send for every night in [from, to] inclusive.
 *
 * Nights that carry no price are sent closed and without a rate: not for
 * sale, and saying so, rather than omitted (which leaves the platforms
 * selling yesterday's price) or sent at 0 (which is a price, not an
 * absence).
 */
export function resolveRateCalendar(
    base: number | undefined,
    overrides: RateOverride[],
    from: Date,
    to: Date
): ResolvedRange[] {
    const start = atMidnightUtc(from);
    const end = atMidnightUtc(to);
    if (end < start) return [];

    const nights = Math.round((end.getTime() - start.getTime()) / MS_PER_DAY) + 1;
    if (nights > MAX_NIGHTS_PER_CALL) {
        throw new Error(`A calendar push covers ${nights} nights; Nestiz takes at most ${MAX_NIGHTS_PER_CALL}`);
    }

    const out: ResolvedRange[] = [];
    let open: { from: Date; to: Date; rate?: number; closed: boolean; minStay?: number } | undefined;

    for (let i = 0; i < nights; i++) {
        const night = new Date(start.getTime() + i * MS_PER_DAY);
        const { rate, closed, minStay } = rateForNight(night, base ?? 0, overrides);

        // A night nothing prices is not for sale, and it is SENT so, closed
        // and with no rate at all.
        //
        // Leaving it out was the old behaviour and it was silently wrong:
        // Nestiz only changes the nights it is told about, so an omitted
        // night keeps whatever the platforms last had and goes on selling.
        // Sending 0 would be worse still - zero is a price, not an absence,
        // and a platform will happily take a booking at it. Omitting `rate`
        // leaves whatever was there untouched while `closed` shuts the door.
        const priced = rate > 0;
        const shut = closed || !priced;
        const payRate = priced ? rate : undefined;
        const stay = priced ? minStay : undefined;

        const sameAsOpen = open
            && open.rate === payRate
            && open.closed === shut
            && open.minStay === stay
            && Math.round((night.getTime() - open.to.getTime()) / MS_PER_DAY) === 1;

        if (sameAsOpen) {
            open!.to = night;
        } else {
            if (open) out.push(finish(open));
            open = {
                from: night, to: night, closed: shut,
                ...(payRate === undefined ? {} : { rate: payRate }),
                ...(stay === undefined ? {} : { minStay: stay }),
            };
        }
    }
    if (open) out.push(finish(open));

    if (out.length > MAX_RANGES_PER_CALL) {
        throw new Error(`That works out as ${out.length} ranges; Nestiz takes at most ${MAX_RANGES_PER_CALL} in one call`);
    }
    return out;
}

function finish(open: { from: Date; to: Date; rate?: number; closed: boolean; minStay?: number }): ResolvedRange {
    return {
        from: isoDay(open.from),
        to: isoDay(open.to),
        ...(open.rate === undefined ? {} : { rate: open.rate }),
        closed: open.closed,
        ...(open.minStay === undefined ? {} : { min_stay: open.minStay }),
    };
}

/**
 * Rejects an override before it is stored.
 *
 * Checked on the way in rather than on the way out: the calendar push is
 * all-or-nothing, so one bad figure would reject a whole year, hours later,
 * from a background job nobody is watching.
 */
export function validateOverride(
    o: { from?: unknown; to?: unknown; rateUSD?: unknown; minStay?: unknown },
    bounds: { min: number; max: number }
): string | null {
    const from = o.from instanceof Date ? o.from : new Date(String(o.from ?? ''));
    const to = o.to instanceof Date ? o.to : new Date(String(o.to ?? ''));
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return 'Both dates are needed';
    if (to < from) return 'The last night cannot be before the first';

    const rate = Number(o.rateUSD);
    if (!Number.isFinite(rate) || rate <= 0) return 'A rate above zero is needed';
    if (rate < bounds.min || rate > bounds.max) {
        return `The rate must be between ${bounds.min} and ${bounds.max} USD (Nestiz's own bounds)`;
    }

    if (o.minStay !== undefined && o.minStay !== null && o.minStay !== '') {
        const ms = Number(o.minStay);
        if (!Number.isInteger(ms) || ms < 1 || ms > 90) return 'Minimum stay must be a whole number of nights between 1 and 90';
    }
    return null;
}

/**
 * What a platform that prices per guest will quote, so the figures can be
 * shown before they are sent.
 *
 * Nestiz carries one rate per night plus three figures on the listing:
 * guests_included, extra_guest_fee for every guest above it, and
 * fewer_guest_discount for every guest below. So the ladder it can express
 * has one slope each way and no steps of its own. Booking's own table sets a
 * separate percentage per occupancy; that shape cannot be sent through this
 * route, and the extranet keeps it.
 */
export function occupancyLadder(
    rate: number,
    maxGuests: number,
    guestsIncluded: number,
    extraGuestFee: number,
    fewerGuestDiscount: number = 0
): { guests: number; price: number }[] {
    const out: { guests: number; price: number }[] = [];
    for (let guests = 1; guests <= maxGuests; guests++) {
        const extra = Math.max(0, guests - guestsIncluded);
        const fewer = Math.max(0, guestsIncluded - guests);
        const price = rate + extra * extraGuestFee - fewer * fewerGuestDiscount;
        out.push({ guests, price: Math.round(price * 100) / 100 });
    }
    return out;
}
