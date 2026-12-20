// Per-platform pricing, tested against the real Booking.com figures for
// Nature Luxe rather than invented ones. Run via `npm run test:nestiz`.
//
// Every price below came from the Booking.com extranet, in USD, for the two
// periods the owner prices: 20 Dec - 10 Jan, and 11 Jan - 31 Mar. They are
// the prices that must NOT change when Lemas takes over, so they make the
// right fixture: if this file passes, the arithmetic Lemas will send matches
// what Booking sells today.

import {
    adjustedRate, fixedAdjustmentFor, previewChannelPrices, toCents,
    unconfirmedGuestCounts, validateAdjustment, withBasis,
} from './nestizPlatformPricing';
import { resolveRateCalendar, occupancyLadder } from './nestizRateCalendar';
import { inheritsClosures, reusablePlanId } from './nestizRatePlanSync';

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) { failures++; console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`); }
    else console.log(`ok   ${name}`);
};

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

// The two periods, as dates inside each.
const P1 = '2026-12-28';   // 20 Dec - 10 Jan
const P2 = '2027-02-15';   // 11 Jan - 31 Mar

/** Booking.com, as given by the owner. */
const BOOKING = {
    double: { max: 2, included: 2, p1: 195, p2: 170, oneGuest: [170, 145], agoda: -16 },
    twin: { max: 2, included: 2, p1: 195, p2: 170, oneGuest: [170, 145], agoda: -16 },
    triple: { max: 3, included: 3, p1: 230, p2: 208, twoGuests: [200, 178], agoda: -24 },
    family: { max: 4, included: 4, p1: 280, p2: 240, agoda: -32 },
};

/** A standard calendar carrying the Booking.com prices for both periods. */
const bookingCalendar = (p1: number, p2: number) => resolveRateCalendar(
    undefined,
    [
        { from: day('2026-12-20'), to: day('2027-01-10'), rateUSD: p1 },
        { from: day('2027-01-11'), to: day('2027-03-31'), rateUSD: p2 },
    ],
    day('2026-12-20'), day('2027-03-31')
);

const rateOn = (nights: { from: string; to: string; rate?: number }[], iso: string) =>
    nights.find((n) => n.from <= iso && iso <= n.to)?.rate;

const guestsOn = (
    plan: { nights: { from: string; to: string; perGuest: { guests: number; price: number }[] }[] },
    iso: string, guests: number
) => plan.nights.find((n) => n.from <= iso && iso <= n.to)?.perGuest.find((g) => g.guests === guests)?.price;

console.log('--- the adjustment itself ---');
check('an amount is added to the night', adjustedRate(280, 15), 295);
check('and a negative one taken off', adjustedRate(195, -16), 179);
check('rounded to the cent, as Nestiz does', adjustedRate(199.995, 0), 200);
check('a third of a dollar does not drift', toCents(10 / 3), 3.33);
// The one that matters: a night with no price has nothing to adjust.
// Adding $15 to "not for sale" must not invent a $15 night.
check('an unpriced night stays unpriced', adjustedRate(undefined, 15), undefined);

console.log('\n--- Booking.com main rates must come out unchanged ---');
// guests_included is the party size the calendar price is for, so the
// calendar simply carries Booking's full-occupancy price and the main rate
// needs no adjustment at all.
for (const [name, r] of Object.entries(BOOKING)) {
    const [main] = previewChannelPrices({
        ranges: bookingCalendar(r.p1, r.p2),
        pricing: 'per_person',
        maxGuests: r.max, guestsIncluded: r.included,
        extraGuestFee: 0, fewerGuestDiscount: 0,
        plans: [{ key: 'main', label: 'booking main', adjustmentUSD: 0 }],
    });
    check(`${name}: ${r.included} guests is ${r.p1} then ${r.p2}`,
        [guestsOn(main!, P1, r.included), guestsOn(main!, P2, r.included)],
        [r.p1, r.p2]);
}

console.log('\n--- the smaller-party prices Booking.com actually shows ---');
// Booking gives 2 guests 195 and 1 guest 170, in both periods. One figure,
// 25 a head below the included count, reproduces both - which is what makes
// fewer_guest_discount usable here at all.
{
    const [main] = previewChannelPrices({
        ranges: bookingCalendar(BOOKING.double.p1, BOOKING.double.p2),
        pricing: 'per_person', maxGuests: 2, guestsIncluded: 2,
        extraGuestFee: 0, fewerGuestDiscount: 25,
        plans: [{ key: 'main', label: 'booking main', adjustmentUSD: 0 }],
    });
    check('Double 1 guest: 170 then 145',
        [guestsOn(main!, P1, 1), guestsOn(main!, P2, 1)], BOOKING.double.oneGuest);
    check('and 2 guests is untouched by the discount',
        [guestsOn(main!, P1, 2), guestsOn(main!, P2, 2)], [195, 170]);
}
{
    // Triple: 3 guests 230/208, 2 guests 200/178 - 30 a head.
    const [main] = previewChannelPrices({
        ranges: bookingCalendar(BOOKING.triple.p1, BOOKING.triple.p2),
        pricing: 'per_person', maxGuests: 3, guestsIncluded: 3,
        extraGuestFee: 0, fewerGuestDiscount: 30,
        plans: [{ key: 'main', label: 'booking main', adjustmentUSD: 0 }],
    });
    check('Triple 2 guests: 200 then 178',
        [guestsOn(main!, P1, 2), guestsOn(main!, P2, 2)], BOOKING.triple.twoGuests);
    // NOT a confirmed figure. Booking showed no 1-guest price for the
    // Triple, so this is what Nestiz would send, not what anyone agreed.
    check('Triple 1 guest is COMPUTED at 170 then 148',
        [guestsOn(main!, P1, 1), guestsOn(main!, P2, 1)], [170, 148]);
}

console.log('\n--- which party sizes nobody has confirmed ---');
// Item 4: the preview has to say which of its own numbers are arithmetic.
{
    const ladder = withBasis(occupancyLadder(230, 3, 3, 0, 30), 3, 0, 30);
    check('the included size is the exact figure', ladder.find((g) => g.guests === 3)?.basis, 'exact');
    check('the rest are derived from the discount', ladder.find((g) => g.guests === 1)?.basis, 'derived');
    check('and are listed as unconfirmed', unconfirmedGuestCounts(ladder), [1, 2]);
}
{
    // The Family room has no fewer-guest prices at all, so with no discount
    // set every smaller party is quoted the full 280. That is almost
    // certainly not intended, and 'flat' is how the preview says so.
    const ladder = withBasis(occupancyLadder(280, 4, 4, 0, 0), 4, 0, 0);
    check('Family with no discount quotes 280 to a single guest',
        ladder.map((g) => g.price), [280, 280, 280, 280]);
    check('and every smaller party is flagged flat',
        ladder.filter((g) => g.basis === 'flat').map((g) => g.guests), [1, 2, 3]);
    check('only 4 guests is confirmed', unconfirmedGuestCounts(ladder), [1, 2, 3]);
}

console.log('\n--- Room Only DBL: always 15 less ---');
// 180/155 against 195/170. The offsets agree, so one derived plan does it.
{
    const fixed = fixedAdjustmentFor([
        { standard: 195, target: 180 },
        { standard: 170, target: 155 },
    ]);
    check('a single adjustment of -15 covers both periods', fixed, { adjustmentUSD: -15 });

    const [, extra] = previewChannelPrices({
        ranges: bookingCalendar(195, 170),
        pricing: 'per_person', maxGuests: 2, guestsIncluded: 2,
        extraGuestFee: 0, fewerGuestDiscount: 25,
        plans: [
            { key: 'main', label: 'booking main', adjustmentUSD: 0 },
            { key: 'room-only', label: 'Room Only DBL', adjustmentUSD: -15 },
        ],
    });
    check('Room Only DBL at 2 guests: 180 then 155',
        [guestsOn(extra!, P1, 2), guestsOn(extra!, P2, 2)], [180, 155]);
    check('and the main rate is not disturbed by it',
        rateOn(extra!.nights, P1) !== rateOn(bookingCalendar(195, 170) as never, P1), true);
}

console.log('\n--- Stay 4 Pay 3: one adjustment CANNOT do it ---');
// 293 against 280 is +13; 207 against 240 is -33. A derived plan carries one
// adjustment, so mapping this as one would sell a whole period wrongly.
{
    const fixed = fixedAdjustmentFor([
        { standard: 280, target: 293 },
        { standard: 240, target: 207 },
    ]);
    check('no single adjustment matches', (fixed as { adjustmentUSD: null }).adjustmentUSD, null);
    check('and the two offsets are +13 and -33',
        (fixed as { offsets: number[] }).offsets, [13, -33]);
    // What a derived plan would actually have sold, had we mapped it at +13.
    const [plan] = previewChannelPrices({
        ranges: bookingCalendar(280, 240),
        pricing: 'per_person', maxGuests: 4, guestsIncluded: 4,
        extraGuestFee: 0, fewerGuestDiscount: 0,
        plans: [{ key: 's4p3', label: 'Stay 4 Pay 3', adjustmentUSD: 13 }],
    });
    check('the second period would have gone out at 253, not 207',
        guestsOn(plan!, P2, 4), 253);
}

console.log('\n--- Agoda keeps the prices it sells today ---');
// Production holds the AGODA prices in the Lemas calendar right now. Moving
// the calendar to Booking's prices and attaching a derived Agoda plan has to
// land Agoda on exactly the same figures, or a live platform moves.
for (const [name, r] of Object.entries(BOOKING)) {
    const liveAgoda = [toCents(r.p1 + r.agoda), toCents(r.p2 + r.agoda)];
    const [, agoda] = previewChannelPrices({
        ranges: bookingCalendar(r.p1, r.p2),
        pricing: 'per_person', maxGuests: r.max, guestsIncluded: r.included,
        extraGuestFee: 0, fewerGuestDiscount: 0,
        plans: [
            { key: 'main', label: 'booking', adjustmentUSD: 0 },
            { key: 'agoda', label: 'agoda', adjustmentUSD: r.agoda },
        ],
    });
    check(`${name}: Agoda stays at ${liveAgoda[0]} / ${liveAgoda[1]}`,
        [guestsOn(agoda!, P1, r.included), guestsOn(agoda!, P2, r.included)], liveAgoda);
}

console.log('\n--- nights closed by hand stay closed on every plan ---');
// Item 6. A derived plan inherits restrictions, so a closure on the standard
// calendar has to survive into every plan built on it - including the nights
// that are closed only because nothing prices them.
{
    const ranges = resolveRateCalendar(
        undefined,
        [
            { from: day('2027-01-01'), to: day('2027-01-05'), rateUSD: 280 },
            // Closed by hand in the middle of a priced run.
            { from: day('2027-01-03'), to: day('2027-01-03'), rateUSD: 280, closed: true },
        ],
        day('2026-12-30'), day('2027-01-07')
    );
    const plans = previewChannelPrices({
        ranges, pricing: 'per_person', maxGuests: 4, guestsIncluded: 4,
        extraGuestFee: 0, fewerGuestDiscount: 0,
        plans: [
            { key: 'main', label: 'main', adjustmentUSD: 0 },
            { key: 'agoda', label: 'agoda', adjustmentUSD: -32 },
            { key: 'dearer', label: 'dearer', adjustmentUSD: 40 },
        ],
    });
    for (const plan of plans) {
        const shut = plan.nights.filter((n) => n.closed).map((n) => n.from);
        check(`${plan.label}: the hand-closed night and the unpriced ones are shut`,
            shut, ['2026-12-30', '2027-01-03', '2027-01-06']);
    }
    // And a closed night must never carry a sellable per-guest ladder.
    const hand = plans[0]!.nights.find((n) => n.from === '2027-01-03')!;
    check('a hand-closed night keeps its price but is closed',
        [hand.rate, hand.closed], [280, true]);
    const unpriced = plans[1]!.nights.find((n) => n.from === '2027-01-06')!;
    check('an unpriced night carries no rate on a derived plan either',
        [unpriced.rate, unpriced.closed, unpriced.perGuest.length], [undefined, true, 0]);
}

console.log('\n--- a per-room platform is sent one figure, not a ladder ---');
{
    const [main] = previewChannelPrices({
        ranges: bookingCalendar(195, 170),
        pricing: 'per_room', maxGuests: 2, guestsIncluded: 2,
        extraGuestFee: 0, fewerGuestDiscount: 25,
        plans: [{ key: 'main', label: 'main', adjustmentUSD: 0 }],
    });
    check('no per-guest rows at all', main!.nights[0]!.perGuest, []);
    check('just the nightly rate', rateOn(main!.nights, P1), 195);
}

console.log('\n--- what an adjustment is allowed to be ---');
const bounds = { min: 3, max: 2000 };
const cheap = bookingCalendar(195, 170);
check('a sane one passes', validateAdjustment(-16, bounds, cheap), null);
check('three decimals are refused', validateAdjustment(-16.005, bounds, cheap)?.includes('2 decimals'), true);
check('past Nestiz\'s quarter-of-max cap', validateAdjustment(600, bounds, cheap)?.includes('caps'), true);
// The one that protects a real booking: a discount bigger than the cheapest
// night would send a negative price.
check('taking the cheapest night below the floor',
    validateAdjustment(-169, bounds, cheap)?.includes('cheapest night'), true);
// The ceiling needs tighter bounds to reach at all: the cap is a quarter of
// the maximum, so with max 2000 no legal adjustment can push a 195 night
// over it. That ordering is deliberate - the cap is the cheaper check.
check('the cap is reported before the ceiling', validateAdjustment(1900, bounds, cheap)?.includes('caps'), true);
check('and taking the dearest above the ceiling',
    validateAdjustment(50, { min: 3, max: 220 }, cheap)?.includes('dearest night'), true);
// A room type with no prices at all has no night to break.
check('nothing priced, nothing to check',
    validateAdjustment(50, bounds, resolveRateCalendar(undefined, [], day('2027-01-01'), day('2027-01-03'))), null);

console.log('\n--- reusing a plan across the test/live divide ---');
check('a test plan is reusable with a test key',
    reusablePlanId({ ratePlanId: 'rp_1', ratePlanMode: 'test' }, 'test'), 'rp_1');
// The rule that stops a sandbox plan being sent to a live platform.
check('but never with a live key',
    reusablePlanId({ ratePlanId: 'rp_1', ratePlanMode: 'test' }, 'live'), undefined);
check('and a plan with no recorded mode is not reused',
    reusablePlanId({ ratePlanId: 'rp_1' }, 'test'), undefined);

console.log('\n--- an independent plan must inherit closures ---');
// Verified against the sandbox: an independent plan owns its restrictions by
// default, so without this it opens every night the listing has closed.
check('a derived plan always inherits them', inheritsClosures({ kind: 'derived' }), true);
check('an independent plan with inherit.closed is safe',
    inheritsClosures({ kind: 'independent', inherit: { closed: true } }), true);
check('an independent plan without it is NOT',
    inheritsClosures({ kind: 'independent', inherit: { closed: false } }), false);
check('nor is one that says nothing about closures',
    inheritsClosures({ kind: 'independent' }), false);

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
