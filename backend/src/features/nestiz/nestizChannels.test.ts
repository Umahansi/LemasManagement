import assert from 'node:assert/strict';
import {
    occupancyGap, optionMismatch, planOccupancy, platformMaxOccupancy, optionIdOf,
} from './nestizChannels';

// What Lemas sends a platform about party size, and what it cannot control.
//
// This is the part of the integration that fails silently. A rate rejected by
// Nestiz comes back as an error; a rate accepted and then applied to the wrong
// row of a platform's occupancy grid comes back as nothing at all. The only
// symptom is a price in that platform's extranet that nobody in Lemas chose -
// which is how the Bungalow ended up with a 12-guest party paying less on
// Expedia than an 11-guest one.

let checks = 0;
const check = (what: string, actual: unknown, expected: unknown) => {
    checks++;
    assert.deepStrictEqual(actual, expected, what);
};
const section = (name: string) => console.log(`\n--- ${name} ---`);
const ok = (what: string) => console.log(`ok   ${what}`);

// ---- what the platform itself prices for ----------------------------------
section('platform occupancy');

check('no occupancies means the platform did not say',
    platformMaxOccupancy({}), undefined);
check('an empty list is the same as not saying',
    platformMaxOccupancy({ occupancies: [] }), undefined);
check('the biggest party wins, whatever order they arrive in',
    platformMaxOccupancy({ occupancies: [2, 12, 4] }), 12);
// Nestiz hands these through from the platform, so a stray value is possible
// and must not become the answer.
check('rubbish in the list is ignored',
    platformMaxOccupancy({ occupancies: [0, -3, 10] as number[] }), 10);
ok('the top of a platform occupancy list');

// ---- the gap --------------------------------------------------------------
section('the gap between the platform and us');

check('matching numbers are not a gap', occupancyGap(10, 10), null);
check('a platform that sells to fewer is not a gap either', occupancyGap(8, 10), null);
check('and nothing is known when the platform did not say', occupancyGap(undefined, 10), null);

// The real one, from production: Expedia held the Bungalow at 12 while Lemas
// had it at 10.
const gap = occupancyGap(12, 10);
assert.ok(gap, 'a platform reaching past us is a gap');
assert.ok(gap.includes('12') && gap.includes('10'), 'the gap names both numbers');
assert.ok(gap.includes('Max guests'), 'and names the field that fixes it');
checks += 3;
ok('a platform that sells to bigger parties than Lemas admits');

// ---- what gets sent -------------------------------------------------------
section('the occupancy plan');

const perRoom = planOccupancy({ pricing: 'per_room' }, 10, 420);
check('a per-room rate needs no occupancy terms', perRoom.willSend, {});
check('and reports no gap when the platform said nothing', perRoom.warning, undefined);
ok('per room sends nothing extra');

// Lemas prices whole units: $420 is $420 for two people or for ten. Said to a
// per-person platform as "everyone is included", or Booking.com reads the flat
// rate as a one-guest price and quotes $4,200 for ten.
const perPerson = planOccupancy({ pricing: 'per_person', occupancies: [1, 2, 10] }, 10, 420);
check('per guest, everyone included by default',
    perPerson.willSend, { guests_included: 10, extra_guest_fee: 0 });
check('the platform top is reported', perPerson.platformMaxOccupancy, 10);
check('with no gap to warn about', perPerson.warning, undefined);
assert.ok(perPerson.explanation.includes('4200'), 'and says what the platform would otherwise quote');
checks++;
ok('per guest with no supplement');

const laddered = planOccupancy({ pricing: 'per_person' }, 5, 400, { guestsIncluded: 2, extraGuestFee: 50 });
check('an explicit supplement is passed through',
    laddered.willSend, { guests_included: 2, extra_guest_fee: 50 });
assert.ok(laddered.explanation.includes('550'), 'and the top of the ladder is spelled out');
checks++;
ok('per guest with a supplement');

// The Expedia shape: the platform prices to 12, we think 10. The plan must
// carry the warning rather than leaving it to be discovered on the site.
const mismatched = planOccupancy({ pricing: 'per_room', occupancies: [1, 6, 12] }, 10, 420);
check('the platform top is carried even for a per-room rate', mismatched.platformMaxOccupancy, 12);
assert.ok(mismatched.warning, 'the mismatch is a warning on the plan');
assert.ok(mismatched.explanation.includes('12'), 'and reaches the explanation the admin reads');
checks += 2;
ok('a per-room rate against a platform that prices to 12');

// ---- no price yet ---------------------------------------------------------
section('a room type with no price');

// The Agoda room list printed "$0 per night" because the route passed
// `otaRateUSD ?? 0`. Zero is a figure somebody chose; absent is not.
const unpriced = planOccupancy({ pricing: 'per_person', occupancies: [1, 4] }, 4, null);
check('nothing is sent for occupancy when there is no price', unpriced.willSend, {});
assert.ok(!unpriced.explanation.includes('$0'), 'and the explanation never says $0');
assert.ok(unpriced.explanation.toLowerCase().includes('no price'), 'it says there is no price');
checks += 2;
ok('a missing price is described, not quoted as zero');

const zeroPriced = planOccupancy({ pricing: 'per_room' }, 4, 0);
assert.ok(!zeroPriced.explanation.includes('$0'), 'a stored zero reads the same way');
checks++;
ok('zero is treated as absent, not as a price');

// The platform's own warning still has to survive the early return, or
// connecting an unpriced room type hides the occupancy gap as well.
const unpricedGap = planOccupancy({ pricing: 'per_room', occupancies: [1, 12] }, 10, null);
check('the occupancy gap is still reported', unpricedGap.platformMaxOccupancy, 12);
assert.ok(unpricedGap.warning, 'and still carries its warning');
checks++;
ok('no price does not hide the occupancy gap');

// ---- is this even the same room? ------------------------------------------
section('option mismatches');

check('an exact name and occupancy match says nothing',
    optionMismatch({ room_title: 'Deluxe Family room', occupancies: [1, 4] }, 'Deluxe Family room', 4), null);
check('punctuation and case are not a mismatch',
    optionMismatch({ room_title: 'deluxe-family room' }, 'Deluxe Family Room', 4), null);
// The one that caused the bug: a different room entirely, quietly preselected.
assert.ok(
    optionMismatch({ room_title: 'Deluxe Twin', occupancies: [1, 2] }, 'Deluxe Family room', 4)
        ?.includes('Deluxe Twin'),
    'a different room name is called out'
);
checks++;
ok('Deluxe Twin is not Deluxe Family room');
assert.ok(
    optionMismatch({ room_title: 'Deluxe Family room', occupancies: [1, 2] }, 'Deluxe Family room', 4)
        ?.includes('sleeps 2 there and 4 here'),
    'a different occupancy is called out even when the name matches'
);
checks++;
ok('the same name can still be the wrong size');
check('a platform that gives no occupancies is not a mismatch on its own',
    optionMismatch({ room_title: 'Deluxe Family room' }, 'Deluxe Family room', 4), null);
check('and one that gives no name either says nothing',
    optionMismatch({}, 'Deluxe Family room', 4), null);

// ---- option ids -----------------------------------------------------------
section('option ids');

check('option_id wins', optionIdOf({ option_id: 'a', id: 'b' }), 'a');
check('then id', optionIdOf({ id: 'b' }), 'b');
// Booking.com gives no single id, only the two halves.
check('then room and rate together', optionIdOf({ room_id: '12', rate_id: '34' }), '12-34');
check('and nothing when there is nothing', optionIdOf({}), undefined);
ok('an option is addressable however it arrives');

console.log(`\nALL PASS (${checks} checks)`);
