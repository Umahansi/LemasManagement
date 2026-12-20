// Tests for resolving a base rate plus dated overrides into Nestiz ranges.
// Run via `npm run test:nestiz`.
import {
    MAX_NIGHTS_PER_CALL, effectiveRateUSD, hasAnyPrice, occupancyLadder, rateForNight,
    resolveRateCalendar, validateOverride,
} from './nestizRateCalendar';

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) { failures++; console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`); }
    else console.log(`ok   ${name}`);
};
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const USD = { min: 3, max: 2000 };

console.log('--- one night at a time ---');
check('no override means the base rate', rateForNight(day('2027-03-05'), 400, []), { rate: 400, closed: false });
const season = [{ from: day('2027-12-20'), to: day('2028-01-05'), rateUSD: 650 }];
check('inside an override', rateForNight(day('2027-12-25'), 400, season), { rate: 650, closed: false });
check('the first night of an override is included', rateForNight(day('2027-12-20'), 400, season), { rate: 650, closed: false });
check('the last night of an override is included', rateForNight(day('2028-01-05'), 400, season), { rate: 650, closed: false });
check('the night after is back to base', rateForNight(day('2028-01-06'), 400, season), { rate: 400, closed: false });
// A narrower rule entered later is what someone means by an exception.
const stacked = [
    { from: day('2027-12-01'), to: day('2027-12-31'), rateUSD: 500 },
    { from: day('2027-12-24'), to: day('2027-12-26'), rateUSD: 900 },
];
check('a later, narrower override wins', rateForNight(day('2027-12-25'), 400, stacked), { rate: 900, closed: false });
check('and the wider one still applies either side', rateForNight(day('2027-12-10'), 400, stacked), { rate: 500, closed: false });
check('min stay rides along',
    rateForNight(day('2027-12-25'), 400, [{ from: day('2027-12-20'), to: day('2027-12-28'), rateUSD: 650, minStay: 3 }]),
    { rate: 650, closed: false, minStay: 3 });

// Shutting nights. The rate stays on the range: Nestiz carries price and
// availability together, and reopening should give back the price the nights
// were closed at rather than quietly reverting to the standard one.
const shut = [{ from: day('2027-12-24'), to: day('2027-12-26'), rateUSD: 650, closed: true }];
check('a closed override shuts the night', rateForNight(day('2027-12-25'), 400, shut), { rate: 650, closed: true });
check('and leaves its neighbours open', rateForNight(day('2027-12-27'), 400, shut), { rate: 400, closed: false });
check('reopening is a later override that says so',
    rateForNight(day('2027-12-25'), 400, [...shut, { from: day('2027-12-25'), to: day('2027-12-25'), rateUSD: 650, closed: false }]),
    { rate: 650, closed: false });

console.log('\n--- resolving a span into ranges ---');
check('a flat rate is one range',
    resolveRateCalendar(400, [], day('2027-01-01'), day('2027-01-10')),
    [{ from: '2027-01-01', to: '2027-01-10', rate: 400, closed: false }]);
{
    const r = resolveRateCalendar(400, [{ from: day('2027-01-04'), to: day('2027-01-06'), rateUSD: 650 }],
        day('2027-01-01'), day('2027-01-10'));
    check('an override splits it into three', r.length, 3);
    check('  before', r[0], { from: '2027-01-01', to: '2027-01-03', rate: 400, closed: false });
    check('  during', r[1], { from: '2027-01-04', to: '2027-01-06', rate: 650, closed: false });
    check('  after', r[2], { from: '2027-01-07', to: '2027-01-10', rate: 400, closed: false });
}
{
    // Adjacent nights at the same price are one range, not many - 365 daily
    // ranges would blow the 500-range limit for no reason.
    const r = resolveRateCalendar(400, [], day('2027-01-01'), day('2027-12-31'));
    check('a whole year at one price is a single range', r.length, 1);
    check('  covering all of it', [r[0]!.from, r[0]!.to], ['2027-01-01', '2027-12-31']);
}
{
    const r = resolveRateCalendar(400, [
        { from: day('2027-01-04'), to: day('2027-01-05'), rateUSD: 650 },
        { from: day('2027-01-06'), to: day('2027-01-07'), rateUSD: 650 },
    ], day('2027-01-01'), day('2027-01-10'));
    check('two touching overrides at the same price coalesce', r.length, 3);
    check('  into one block', r[1], { from: '2027-01-04', to: '2027-01-07', rate: 650, closed: false });
}
check('a single night override',
    resolveRateCalendar(400, [{ from: day('2027-01-05'), to: day('2027-01-05'), rateUSD: 900 }],
        day('2027-01-05'), day('2027-01-05')),
    [{ from: '2027-01-05', to: '2027-01-05', rate: 900, closed: false }]);
check('min stay comes through on its own range',
    resolveRateCalendar(400, [{ from: day('2027-01-02'), to: day('2027-01-03'), rateUSD: 400, minStay: 2 }],
        day('2027-01-01'), day('2027-01-04')).map((r) => r.min_stay ?? null),
    [null, 2, null]);

console.log('\n--- nights with no price are sent CLOSED, not omitted and not zero ---');
// They used to be left out. That was silently wrong: Nestiz only changes the
// nights it is told about, so an omitted night keeps whatever the platforms
// last had and carries on selling at it. Sending 0 would be worse - zero is
// a price, and a platform will take a booking at it.
check('no base rate and no override shuts the whole span',
    resolveRateCalendar(undefined, [], day('2027-01-01'), day('2027-01-10')),
    [{ from: '2027-01-01', to: '2027-01-10', closed: true }]);
{
    const r = resolveRateCalendar(0, [{ from: day('2027-01-04'), to: day('2027-01-06'), rateUSD: 650 }],
        day('2027-01-01'), day('2027-01-10'));
    check('the priced nights sell and the rest are shut', r, [
        { from: '2027-01-01', to: '2027-01-03', closed: true },
        { from: '2027-01-04', to: '2027-01-06', rate: 650, closed: false },
        { from: '2027-01-07', to: '2027-01-10', closed: true },
    ]);
    check('and not one of them carries a rate of zero', r.every((x) => x.rate !== 0), true);
}

console.log('\n--- the limits Nestiz imposes ---');
check('730 nights is allowed',
    resolveRateCalendar(400, [], day('2027-01-01'), new Date(day('2027-01-01').getTime() + (MAX_NIGHTS_PER_CALL - 1) * 864e5)).length, 1);
try {
    resolveRateCalendar(400, [], day('2027-01-01'), day('2030-01-01'));
    failures++; console.log('FAIL an over-long span should be refused');
} catch (e) {
    check('an over-long span is refused', /at most 730/.test((e as Error).message), true);
}
try {
    // A different price every night is the pathological case for the range cap.
    const daily = Array.from({ length: 600 }, (_, i) => ({
        from: new Date(day('2027-01-01').getTime() + i * 864e5),
        to: new Date(day('2027-01-01').getTime() + i * 864e5),
        rateUSD: 300 + i,
    }));
    resolveRateCalendar(400, daily, day('2027-01-01'), new Date(day('2027-01-01').getTime() + 599 * 864e5));
    failures++; console.log('FAIL too many ranges should be refused');
} catch (e) {
    check('too many ranges is refused', /at most 500/.test((e as Error).message), true);
}

console.log('\n--- validating an override before it is stored ---');
// Checked on the way in: the push is all-or-nothing, so one bad figure would
// reject a whole year from a background job hours later.
check('a good override', validateOverride({ from: day('2027-01-01'), to: day('2027-01-05'), rateUSD: 650 }, USD), null);
check('reversed dates', validateOverride({ from: day('2027-01-05'), to: day('2027-01-01'), rateUSD: 650 }, USD),
    'The last night cannot be before the first');
check('a single night is fine', validateOverride({ from: day('2027-01-01'), to: day('2027-01-01'), rateUSD: 650 }, USD), null);
check('zero rate', validateOverride({ from: day('2027-01-01'), to: day('2027-01-05'), rateUSD: 0 }, USD),
    'A rate above zero is needed');
check('below the Nestiz minimum',
    validateOverride({ from: day('2027-01-01'), to: day('2027-01-05'), rateUSD: 2 }, USD),
    'The rate must be between 3 and 2000 USD (Nestiz\'s own bounds)');
check('above the Nestiz maximum',
    validateOverride({ from: day('2027-01-01'), to: day('2027-01-05'), rateUSD: 5000 }, USD),
    'The rate must be between 3 and 2000 USD (Nestiz\'s own bounds)');
check('a bad min stay',
    validateOverride({ from: day('2027-01-01'), to: day('2027-01-05'), rateUSD: 650, minStay: 0 }, USD),
    'Minimum stay must be a whole number of nights between 1 and 90');
check('no min stay is fine', validateOverride({ from: day('2027-01-01'), to: day('2027-01-05'), rateUSD: 650, minStay: null }, USD), null);

console.log('\n--- closed nights in a resolved span ---');
// A closed stretch is its own range, so the open nights either side are not
// dragged shut with it, and so Nestiz is told which nights changed.
check('a closed stretch splits the span',
    resolveRateCalendar(400, [{ from: day('2027-02-03'), to: day('2027-02-04'), rateUSD: 400, closed: true }],
        day('2027-02-01'), day('2027-02-06')),
    [
        { from: '2027-02-01', to: '2027-02-02', rate: 400, closed: false },
        { from: '2027-02-03', to: '2027-02-04', rate: 400, closed: true },
        { from: '2027-02-05', to: '2027-02-06', rate: 400, closed: false },
    ]);
// Same price either side of the shut nights, which is exactly the case a
// coalescer that ignored `closed` would quietly merge back into one open range.
check('closing does not merge away',
    resolveRateCalendar(400, [{ from: day('2027-02-02'), to: day('2027-02-02'), rateUSD: 400, closed: true }],
        day('2027-02-01'), day('2027-02-03')).map((r) => r.closed),
    [false, true, false]);
check('a closed night still carries its price',
    resolveRateCalendar(400, [{ from: day('2027-02-02'), to: day('2027-02-02'), rateUSD: 900, closed: true }],
        day('2027-02-02'), day('2027-02-02')),
    [{ from: '2027-02-02', to: '2027-02-02', rate: 900, closed: true }]);

console.log('\n--- a room type with no base price ---');
// Nature Luxe's Deluxe Family room: $280 on its dates, nothing in the base
// rate. It was treated as unpriced everywhere, which kept it off the
// platforms entirely and printed "$0 per night" in the room list.
const datedOnly = { otaRateUSD: null, rateRanges: [{ rateUSD: 280 }, { rateUSD: 340 }] };
check('dated prices count as a price', hasAnyPrice(datedOnly), true);
check('and the lowest of them stands for the room type',
    effectiveRateUSD(datedOnly), { rate: 280, source: 'dated' });
check('a base price wins over the dated ones',
    effectiveRateUSD({ otaRateUSD: 400, rateRanges: [{ rateUSD: 280 }] }), { rate: 400, source: 'base' });
check('nothing anywhere is nothing',
    effectiveRateUSD({ otaRateUSD: null, rateRanges: [] }), { rate: null, source: null });
check('and that is the only case hasAnyPrice refuses',
    hasAnyPrice({ otaRateUSD: null, rateRanges: [] }), false);
// Zero is not a price. A room type sitting at 0 must read as unpriced, or it
// goes to the platforms at nothing and sells at nothing.
check('zero is not a price', effectiveRateUSD({ otaRateUSD: 0, rateRanges: [] }), { rate: null, source: null });
check('and a zero dated range is ignored too',
    effectiveRateUSD({ otaRateUSD: null, rateRanges: [{ rateUSD: 0 }, { rateUSD: 150 }] }), { rate: 150, source: 'dated' });

console.log('\n--- nights nothing prices are sent CLOSED, never at zero ---');
// The old behaviour left them out of the payload. Nestiz only changes the
// nights it is told about, so an omitted night keeps whatever the platforms
// last had and goes on selling at it.
check('no base and no override: every night closed, no rate',
    resolveRateCalendar(undefined, [], day('2027-03-01'), day('2027-03-03')),
    [{ from: '2027-03-01', to: '2027-03-03', closed: true }]);
check('the dated nights are priced, the rest are shut',
    resolveRateCalendar(undefined, [{ from: day('2027-03-02'), to: day('2027-03-02'), rateUSD: 280 }],
        day('2027-03-01'), day('2027-03-03')),
    [
        { from: '2027-03-01', to: '2027-03-01', closed: true },
        { from: '2027-03-02', to: '2027-03-02', rate: 280, closed: false },
        { from: '2027-03-03', to: '2027-03-03', closed: true },
    ]);
check('no night is ever sent at zero',
    resolveRateCalendar(0, [], day('2027-03-01'), day('2027-03-02')).every((r) => r.rate !== 0), true);
check('and a closed unpriced night carries no rate key at all',
    Object.prototype.hasOwnProperty.call(
        resolveRateCalendar(undefined, [], day('2027-03-01'), day('2027-03-01'))[0]!, 'rate'), false);
// Shut-for-no-price and shut-on-purpose look the same on the wire, which is
// right: both are "not for sale". They still must not merge with open nights.
check('an unpriced run does not swallow its priced neighbours',
    resolveRateCalendar(undefined, [
        { from: day('2027-03-01'), to: day('2027-03-02'), rateUSD: 280 },
    ], day('2027-03-01'), day('2027-03-04')).length, 2);

console.log('\n--- the dated-price fallback is for reading, never for selling ---');
// effectiveRateUSD answers "what does this room charge?" for the preflight
// check, the channel options list and the connect banner. It is a DISPLAY
// figure. The danger is that someone later reaches for it when building the
// calendar, because it is right there and it is never null when the room
// sells at all - and then every undated night quietly goes on sale at the
// cheapest price the room has ever charged.
//
// $280 on two nights in March, nothing anywhere else.
const marchOnly = [
    { from: day('2027-03-10'), to: day('2027-03-11'), rateUSD: 280 },
    { from: day('2027-03-20'), to: day('2027-03-21'), rateUSD: 450 },
];
check('what the screens are told this room charges',
    effectiveRateUSD({ rateRanges: [{ rateUSD: 280 }, { rateUSD: 450 }] }),
    { rate: 280, source: 'dated' });

const spanned = resolveRateCalendar(undefined, marchOnly, day('2027-03-08'), day('2027-03-23'));
// The nights that have a price of their own keep it, exactly.
check('the dated nights go out at their own prices',
    spanned.filter((r) => r.rate !== undefined).map((r) => [r.from, r.to, r.rate]),
    [['2027-03-10', '2027-03-11', 280], ['2027-03-20', '2027-03-21', 450]]);
// And the rest carry no price at all - not 280, not the lowest of anything.
check('not one undated night is sent at the lowest dated price',
    spanned.every((r) => r.closed === false || r.rate === undefined), true);
check('no range anywhere in the span quotes 280 except the two it belongs to',
    spanned.filter((r) => r.rate === 280).map((r) => r.from), ['2027-03-10']);
check('the undated nights are closed and priceless',
    spanned.filter((r) => r.closed).map((r) => ({ ...r, has: Object.prototype.hasOwnProperty.call(r, 'rate') })),
    [
        { from: '2027-03-08', to: '2027-03-09', closed: true, has: false },
        { from: '2027-03-12', to: '2027-03-19', closed: true, has: false },
        { from: '2027-03-22', to: '2027-03-23', closed: true, has: false },
    ]);
// The whole point, stated as one assertion: the figure the screens show is
// never the figure the wire carries for a night that has no price.
check('the display figure never leaks onto an unpriced night',
    spanned.some((r) => r.closed && r.rate === effectiveRateUSD({ rateRanges: [{ rateUSD: 280 }] }).rate),
    false);

console.log('\n--- what a per-guest platform will quote ---');
// Nestiz carries one rate plus guests_included and extra_guest_fee, so the
// ladder it can express rises by the same step each time.
check('everyone included means one price for any party',
    occupancyLadder(400, 4, 4, 0).map((r) => r.price), [400, 400, 400, 400]);
check('two included, then $50 a head',
    occupancyLadder(400, 5, 2, 50).map((r) => r.price), [400, 400, 450, 500, 550]);
check('one included, then $60 a head',
    occupancyLadder(180, 4, 1, 60).map((r) => r.price), [180, 240, 300, 360]);
check('the ladder is as long as max guests', occupancyLadder(400, 10, 10, 0).length, 10);

// Below the included count the other figure applies. Lemas sells whole units
// with everyone included, so this is the only way a smaller party is quoted
// anything but the full price.
check('a discount a head below the included count',
    occupancyLadder(400, 4, 4, 0, 50).map((r) => r.price), [250, 300, 350, 400]);
check('no discount means one price for any party',
    occupancyLadder(400, 4, 4, 0, 0).map((r) => r.price), [400, 400, 400, 400]);
check('both slopes at once', occupancyLadder(400, 5, 3, 60, 40).map((r) => r.price),
    [320, 360, 400, 460, 520]);
// The step is the same every guest down, so a big one runs out of room. The
// route refuses this before it is stored; the ladder itself just says so.
check('a discount can run the price into the ground',
    occupancyLadder(425, 10, 10, 0, 50)[0]?.price, -25);

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
