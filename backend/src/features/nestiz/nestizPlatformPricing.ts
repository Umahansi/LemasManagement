// What each platform is quoted, once Lemas stops sending every platform the
// same figure.
//
// Nestiz's model, checked against https://nestiz.fr/editeurs/docs and
// https://nestiz.fr/api/v1/openapi.json on 2026-12-20:
//
//   - The listing has one calendar. That is the `standard` rate plan.
//   - A `derived` rate plan is the parent's rate with an `adjustment`
//     ({type: 'percent'|'amount', value}), "applied in chain, each step
//     rounded to the cent", inheriting the parent's restrictions.
//   - `PUT /listings/{id}/channels/{channel}/rate_plan` decides which plan
//     feeds that platform's MAIN rate. `standard` is the default.
//   - `POST .../rate_mappings` feeds the platform's OTHER rates (Booking's
//     non-refundable, breakfast-included) from further derived plans.
//   - Occupancy is on the LISTING, not the plan: `guests_included`,
//     `extra_guest_fee` "per additional guest, per night",
//     `fewer_guest_discount` "per guest below guests_included, per night".
//   - A per-person platform receives "one price for each number of guests,
//     computed by Nestiz, derived plans included". A per-room platform
//     receives only "the price for the guests included".
//
// Everything here is pure arithmetic over those rules, so the preview the
// admin confirms can be tested without a key, a listing or a network. The
// figures are checked against Nestiz's own `GET /rate_plans/{plan}/calendar`
// in nestizPlatformPricing.test.ts rather than merely asserted.

import { occupancyLadder, type ResolvedRange } from './nestizRateCalendar';

/** Lemas only ever sends flat USD adjustments; percent is Nestiz's, not ours. */
export type Adjustment = { type: 'amount'; value: number };

/** One plan feeding one platform rate. */
export type PlanSpec = {
    /** 'main' for the platform's main rate, else the platform option's id. */
    key: string;
    /** How the admin will see it named. */
    label: string;
    /** USD per night on top of the standard calendar. Negative sells cheaper. */
    adjustmentUSD: number;
};

/**
 * How a party size's figure was arrived at.
 *
 *  - `exact`   the calendar's own rate: this is `guests_included`, the one
 *              number anybody actually typed.
 *  - `derived` computed from extra_guest_fee or fewer_guest_discount. Real
 *              arithmetic, but nobody has checked it against the platform.
 *  - `flat`    no discount is set, so a smaller party is quoted the full
 *              price. Rarely what anyone means on a per-person platform,
 *              and the usual sign of a missing fewer_guest_discount.
 */
export type GuestBasis = 'exact' | 'derived' | 'flat';

export type GuestPrice = { guests: number; price: number; basis: GuestBasis };

export type PreviewNight = {
    from: string;
    to: string;
    closed: boolean;
    /** The Lemas calendar's own figure, before this plan's adjustment. */
    standardRate?: number;
    /** What this plan sends. Absent when the night has no price at all. */
    rate?: number;
    /**
     * What each party size is quoted. Empty on a per-room platform, which is
     * sent one figure and works the rest out in its own extranet.
     */
    perGuest: GuestPrice[];
};

export type PlanPreview = {
    key: string;
    label: string;
    adjustmentUSD: number;
    /** per_room or per_person, as the platform's own option reported it. */
    pricing: string;
    nights: PreviewNight[];
};

/** Nestiz rounds each step to the cent; so does this, the same way. */
export const toCents = (n: number): number => Math.round(n * 100) / 100;

/**
 * A derived plan's rate for one night.
 *
 * Returns undefined for a night the Lemas calendar does not price. Such a
 * night is sent closed and without a rate, and a plan derived from it has
 * nothing to adjust - adding $15 to "no price" is still no price, not $15.
 */
export function adjustedRate(standard: number | undefined, adjustmentUSD: number): number | undefined {
    if (standard === undefined) return undefined;
    return toCents(standard + adjustmentUSD);
}

/**
 * Every figure a platform will be given, per night, per party size, per plan.
 *
 * This is what the admin confirms before anything is sent. It is deliberately
 * computed from the same resolved ranges the calendar push uses, so a night
 * that is closed here is closed there.
 */
export function previewChannelPrices(input: {
    ranges: ResolvedRange[];
    /** per_room | per_person, from GET .../options. */
    pricing: string;
    maxGuests: number;
    guestsIncluded: number;
    extraGuestFee: number;
    fewerGuestDiscount: number;
    plans: PlanSpec[];
}): PlanPreview[] {
    const perPerson = input.pricing === 'per_person';

    return input.plans.map((plan) => ({
        key: plan.key,
        label: plan.label,
        adjustmentUSD: plan.adjustmentUSD,
        pricing: input.pricing,
        nights: input.ranges.map((range) => {
            const rate = adjustedRate(range.rate, plan.adjustmentUSD);
            return {
                from: range.from,
                to: range.to,
                // Restrictions are inherited by a derived plan, so a night
                // closed on the standard calendar is closed on every plan.
                closed: range.closed,
                ...(range.rate === undefined ? {} : { standardRate: range.rate }),
                ...(rate === undefined ? {} : { rate }),
                perGuest: perPerson && rate !== undefined
                    ? withBasis(
                        occupancyLadder(
                            rate, input.maxGuests, input.guestsIncluded,
                            input.extraGuestFee, input.fewerGuestDiscount
                        ),
                        input.guestsIncluded, input.extraGuestFee, input.fewerGuestDiscount
                    )
                    : [],
            };
        }),
    }));
}

/**
 * Whether an adjustment can be sent at all.
 *
 * Two separate limits, and both bite in practice:
 *
 *  1. Nestiz caps an amount at "a quarter of the currency's maximum nightly
 *     rate". That is the field's own limit and a 422 if exceeded.
 *  2. The adjusted price still has to be a price Nestiz will carry. A -$300
 *     adjustment on a $280 night is -$20, which no platform should ever be
 *     offered and which Nestiz refuses anyway. Checked against the real
 *     nights rather than in the abstract, because whether it breaks depends
 *     on the cheapest night in the window.
 */
export function validateAdjustment(
    adjustmentUSD: number,
    bounds: { min: number; max: number },
    ranges: ResolvedRange[]
): string | null {
    if (!Number.isFinite(adjustmentUSD)) return 'The adjustment must be a number.';
    if (toCents(adjustmentUSD) !== adjustmentUSD) {
        return 'The adjustment can have at most 2 decimals.';
    }

    const cap = toCents(bounds.max / 4);
    if (Math.abs(adjustmentUSD) > cap) {
        return `Nestiz caps a per-platform adjustment at ${cap} USD either way.`;
    }

    // Only priced nights matter: an unpriced night is sent closed and
    // carries no rate for the adjustment to push out of bounds.
    const priced = ranges.filter((r) => r.rate !== undefined);
    if (priced.length === 0) return null;

    const lowest = Math.min(...priced.map((r) => r.rate!));
    const highest = Math.max(...priced.map((r) => r.rate!));

    const low = toCents(lowest + adjustmentUSD);
    if (low < bounds.min) {
        return `That would make the cheapest night ${low} USD, below the ${bounds.min} Nestiz allows.`;
    }
    const high = toCents(highest + adjustmentUSD);
    if (high > bounds.max) {
        return `That would make the dearest night ${high} USD, above the ${bounds.max} Nestiz allows.`;
    }
    return null;
}

/**
 * The name a plan is given in Nestiz.
 *
 * Nestiz shows these to nobody but us, but they show up in their dashboard
 * and in support threads, so they say which platform and which direction
 * rather than being a uuid with a number after it.
 */
export function ratePlanName(channel: string, adjustmentUSD: number, suffix?: string): string {
    const platform = channel.charAt(0).toUpperCase() + channel.slice(1);
    const sign = adjustmentUSD >= 0 ? '+' : '-';
    const money = `${sign}${Math.abs(adjustmentUSD)}`;
    return suffix
        ? `Lemas ${platform} ${money} (${suffix})`
        : `Lemas ${platform} ${money}`;
}

/**
 * Whether a saved adjustment still needs a plan at all.
 *
 * Zero means "feed this platform the standard calendar", which is a real
 * choice and not the absence of one: it is sent as `rate_plan_id: standard`
 * rather than by leaving the channel on whatever plan it had.
 */
export const needsDerivedPlan = (adjustmentUSD: number | null | undefined): boolean =>
    typeof adjustmentUSD === 'number' && adjustmentUSD !== 0;

/**
 * Labels each rung of the ladder with where its figure came from.
 *
 * The point is item 4's question: a preview that prints a price for every
 * party size looks authoritative, and most of those numbers are arithmetic
 * nobody has checked against the platform. Saying which is which is the
 * difference between a preview and a guess with a table around it.
 */
export function withBasis(
    ladder: { guests: number; price: number }[],
    guestsIncluded: number,
    extraGuestFee: number,
    fewerGuestDiscount: number
): GuestPrice[] {
    return ladder.map(({ guests, price }) => {
        if (guests === guestsIncluded) return { guests, price, basis: 'exact' as const };
        const step = guests > guestsIncluded ? extraGuestFee : fewerGuestDiscount;
        return { guests, price, basis: (step > 0 ? 'derived' : 'flat') as GuestBasis };
    });
}

/**
 * The party sizes in a preview that nobody has confirmed against the
 * platform - everything except the one figure that was actually typed.
 */
export const unconfirmedGuestCounts = (perGuest: GuestPrice[]): number[] =>
    perGuest.filter((g) => g.basis !== 'exact').map((g) => g.guests);

/**
 * Whether a single fixed adjustment can reproduce a set of target prices.
 *
 * Booking's "Stay 4 Pay 3" is the case this exists for: 293 against a 280
 * period and 207 against a 240 one, which is +13 and -33. A derived plan
 * carries ONE adjustment, so it cannot be both, and mapping it anyway would
 * sell one of the two periods at the wrong price. Returns the adjustment
 * when the offsets agree, and null when they do not.
 */
export function fixedAdjustmentFor(
    pairs: { standard: number; target: number }[]
): { adjustmentUSD: number } | { adjustmentUSD: null; offsets: number[] } {
    const offsets = pairs.map((p) => toCents(p.target - p.standard));
    const first = offsets[0];
    if (first === undefined) return { adjustmentUSD: 0 };
    return offsets.every((o) => o === first)
        ? { adjustmentUSD: first }
        : { adjustmentUSD: null, offsets };
}

/**
 * One date, one party size, one figure: a preview flattened into the rows a
 * platform actually sells.
 *
 * Previews are ranges, and the whole point of the switch below is that the
 * ranges get re-cut in between - $195 for 20 Dec-10 Jan becomes two ranges
 * when a holiday is priced separately. Comparing ranges would call that a
 * change when no guest's price moved. Comparing dates cannot.
 */
export type QuotedRow = { date: string; guests: number; price?: number; closed: boolean };

const addDay = (iso: string): string => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
};

/**
 * Every date and party size a plan quotes.
 *
 * A per-room platform is quoted one figure, so it gets a single row per date
 * with `guests: 0` - not 1, which would read as "the price for one guest"
 * and is a different claim.
 */
export function flattenQuote(plan: PlanPreview): QuotedRow[] {
    const rows: QuotedRow[] = [];
    for (const night of plan.nights) {
        for (let date = night.from; date <= night.to; date = addDay(date)) {
            if (night.perGuest.length === 0) {
                rows.push({
                    date, guests: 0, closed: night.closed,
                    ...(night.rate === undefined ? {} : { price: night.rate }),
                });
            } else {
                for (const g of night.perGuest) {
                    rows.push({ date, guests: g.guests, price: g.price, closed: night.closed });
                }
            }
        }
    }
    return rows;
}

export type QuoteChange = {
    date: string;
    guests: number;
    before?: number;
    after?: number;
    beforeClosed: boolean;
    afterClosed: boolean;
};

/**
 * What changed between two flattened quotes.
 *
 * This is the gate on resuming a paused platform. The switch is only safe if
 * it is a no-op from the guest's side: the Lemas calendar goes up, the
 * platform's adjustment takes it back down, and the platform sells exactly
 * what it sold before. Anything in this list means it would not, and the
 * platform stays paused.
 *
 * A date that appears on one side and not the other counts as a change. It
 * usually means the window moved, which is a real difference in what is on
 * sale and not something to wave through.
 */
export function quoteDiff(before: QuotedRow[], after: QuotedRow[]): QuoteChange[] {
    const key = (r: QuotedRow) => `${r.date}|${r.guests}`;
    const was = new Map(before.map((r) => [key(r), r]));
    const now = new Map(after.map((r) => [key(r), r]));
    const changes: QuoteChange[] = [];

    for (const k of new Set([...was.keys(), ...now.keys()])) {
        const a = was.get(k);
        const b = now.get(k);
        const samePrice = a?.price === b?.price;
        const sameClosed = (a?.closed ?? false) === (b?.closed ?? false);
        // A closed night sells nothing, so its price is not a price anyone
        // can pay. Two closed nights are the same night whatever rate sits
        // behind them, and saying otherwise would block the switch over a
        // figure no guest can ever see.
        if (a?.closed === true && b?.closed === true) continue;
        if (samePrice && sameClosed && a && b) continue;
        const [date = '', guests = '0'] = k.split('|');
        changes.push({
            date,
            guests: Number(guests),
            ...(a?.price === undefined ? {} : { before: a.price }),
            ...(b?.price === undefined ? {} : { after: b.price }),
            beforeClosed: a?.closed ?? false,
            afterClosed: b?.closed ?? false,
        });
    }
    return changes.sort((x, y) => (x.date === y.date ? x.guests - y.guests : x.date < y.date ? -1 : 1));
}
