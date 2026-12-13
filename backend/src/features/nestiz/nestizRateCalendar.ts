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
    rate: number;
    closed: boolean;
    min_stay?: number;
};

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
 * Nights that would carry no price are skipped rather than sent at zero: a
 * night without a price is simply not for sale, and sending 0 would be a
 * rate, not an absence.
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
    let open: { from: Date; to: Date; rate: number; closed: boolean; minStay?: number } | undefined;

    for (let i = 0; i < nights; i++) {
        const night = new Date(start.getTime() + i * MS_PER_DAY);
        const { rate, closed, minStay } = rateForNight(night, base ?? 0, overrides);

        if (!(rate > 0)) {
            // No price means not for sale. Close the run and leave the night
            // out entirely rather than sending a zero.
            if (open) { out.push(finish(open)); open = undefined; }
            continue;
        }

        const sameAsOpen = open
            && open.rate === rate
            && open.closed === closed
            && open.minStay === minStay
            && Math.round((night.getTime() - open.to.getTime()) / MS_PER_DAY) === 1;

        if (sameAsOpen) {
            open!.to = night;
        } else {
            if (open) out.push(finish(open));
            open = minStay === undefined
                ? { from: night, to: night, rate, closed }
                : { from: night, to: night, rate, closed, minStay };
        }
    }
    if (open) out.push(finish(open));

    if (out.length > MAX_RANGES_PER_CALL) {
        throw new Error(`That works out as ${out.length} ranges; Nestiz takes at most ${MAX_RANGES_PER_CALL} in one call`);
    }
    return out;
}

function finish(open: { from: Date; to: Date; rate: number; closed: boolean; minStay?: number }): ResolvedRange {
    return {
        from: isoDay(open.from),
        to: isoDay(open.to),
        rate: open.rate,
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
