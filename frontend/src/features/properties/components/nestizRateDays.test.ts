import assert from 'node:assert/strict'
import {
    collapse, daysBetween, expand, iso, prettyDay,
    type Night, type RateRangeLike,
} from './nestizRateDays.js'

// The night arithmetic behind the rate calendar.
//
// Worth testing for one reason above the rest: every figure here ends up on
// Booking.com. A night priced one day out, or an exception that silently
// swallows the night after it, is a wrong price on a live listing - and the
// calendar push is all-or-nothing, so a bad range rejects the whole year from
// a background job nobody is watching.

let checks = 0
const check = (what: string, actual: unknown, expected: unknown) => {
    checks++
    assert.deepStrictEqual(actual, expected, what)
}

const nightsOf = (pairs: [string, Night][]) => new Map<string, Night>(pairs)

// ---- days -----------------------------------------------------------------

check('a single night is one day, not zero',
    daysBetween('2027-03-10', '2027-03-10'), ['2027-03-10'])
check('both ends count - a guest sleeps the last night too',
    daysBetween('2027-03-10', '2027-03-12'), ['2027-03-10', '2027-03-11', '2027-03-12'])
check('a backwards drag reads the same as a forwards one',
    daysBetween('2027-03-12', '2027-03-10'), ['2027-03-10', '2027-03-11', '2027-03-12'])
check('a selection crosses a month boundary',
    daysBetween('2027-01-30', '2027-02-02'),
    ['2027-01-30', '2027-01-31', '2027-02-01', '2027-02-02'])
check('and a leap day', daysBetween('2028-02-28', '2028-03-01'),
    ['2028-02-28', '2028-02-29', '2028-03-01'])

// Dates are built from local parts, never parsed as UTC. Sri Lanka is +5:30,
// so a UTC round trip would move every date here back by a day.
check('a date survives the round trip in a +5:30 timezone',
    iso(new Date(2027, 0, 1)), '2027-01-01')
check('a day reads back as a person would write it', prettyDay('2027-12-25'), '25 Dec')

// ---- expand ---------------------------------------------------------------

check('a range becomes one entry per night',
    [...expand([{ from: '2027-04-01', to: '2027-04-03', rateUSD: 500 }]).keys()],
    ['2027-04-01', '2027-04-02', '2027-04-03'])
check('the minimum stay rides along',
    expand([{ from: '2027-04-01', to: '2027-04-01', rateUSD: 500, minStay: 3 }]).get('2027-04-01'),
    { rate: 500, minStay: 3 })
check('a null minimum stay leaves the night without one',
    expand([{ from: '2027-04-01', to: '2027-04-01', rateUSD: 500, minStay: null }]).get('2027-04-01'),
    { rate: 500 })
// A later range wins, the same way the server resolves overlaps.
check('a narrower range entered later wins the night',
    expand([
        { from: '2027-04-01', to: '2027-04-30', rateUSD: 400 },
        { from: '2027-04-10', to: '2027-04-11', rateUSD: 650 },
    ]).get('2027-04-10'),
    { rate: 650 })

// ---- collapse -------------------------------------------------------------

check('consecutive nights at one price become one range',
    collapse(nightsOf([
        ['2027-05-01', { rate: 650 }],
        ['2027-05-02', { rate: 650 }],
        ['2027-05-03', { rate: 650 }],
    ]), 400, undefined),
    [{ from: '2027-05-01', to: '2027-05-03', rateUSD: 650, minStay: null, closed: false, label: null }])

check('a gap splits them, so the night between keeps the standard rate',
    collapse(nightsOf([
        ['2027-05-01', { rate: 650 }],
        ['2027-05-03', { rate: 650 }],
    ]), 400, undefined),
    [
        { from: '2027-05-01', to: '2027-05-01', rateUSD: 650, minStay: null, closed: false, label: null },
        { from: '2027-05-03', to: '2027-05-03', rateUSD: 650, minStay: null, closed: false, label: null },
    ])

check('a different price splits them',
    collapse(nightsOf([
        ['2027-05-01', { rate: 650 }],
        ['2027-05-02', { rate: 700 }],
    ]), 400, undefined),
    [
        { from: '2027-05-01', to: '2027-05-01', rateUSD: 650, minStay: null, closed: false, label: null },
        { from: '2027-05-02', to: '2027-05-02', rateUSD: 700, minStay: null, closed: false, label: null },
    ])

// Same price, different minimum stay: one range would lose the rule on half
// the nights.
check('a different minimum stay splits them too',
    collapse(nightsOf([
        ['2027-05-01', { rate: 650, minStay: 2 }],
        ['2027-05-02', { rate: 650 }],
    ]), 400, undefined),
    [
        { from: '2027-05-01', to: '2027-05-01', rateUSD: 650, minStay: 2, closed: false, label: null },
        { from: '2027-05-02', to: '2027-05-02', rateUSD: 650, minStay: null, closed: false, label: null },
    ])

check('nights that match the standard rate are not exceptions at all',
    collapse(nightsOf([
        ['2027-05-01', { rate: 400 }],
        ['2027-05-02', { rate: 400 }],
    ]), 400, undefined),
    [])

check('and a night back at the standard rate breaks the run around it',
    collapse(nightsOf([
        ['2027-05-01', { rate: 650 }],
        ['2027-05-02', { rate: 400 }],
        ['2027-05-03', { rate: 650 }],
    ]), 400, undefined),
    [
        { from: '2027-05-01', to: '2027-05-01', rateUSD: 650, minStay: null, closed: false, label: null },
        { from: '2027-05-03', to: '2027-05-03', rateUSD: 650, minStay: null, closed: false, label: null },
    ])

// The standard rate carries a minimum stay of its own: matching the price but
// not the rule is still an exception worth sending.
check('matching the standard price but not its minimum stay stays an exception',
    collapse(nightsOf([['2027-05-01', { rate: 400, minStay: 5 }]]), 400, 2),
    [{ from: '2027-05-01', to: '2027-05-01', rateUSD: 400, minStay: 5, closed: false, label: null }])
check('matching both is dropped',
    collapse(nightsOf([['2027-05-01', { rate: 400, minStay: 2 }]]), 400, 2), [])

// With no standard rate set, nothing can be "the same as standard".
check('with no standard rate every night is an exception',
    collapse(nightsOf([['2027-05-01', { rate: 650 }]]), null, undefined),
    [{ from: '2027-05-01', to: '2027-05-01', rateUSD: 650, minStay: null, closed: false, label: null }])

check('an empty calendar sends nothing', collapse(new Map(), 400, undefined), [])

// Out-of-order keys: the map is written to as the user drags, in whatever
// direction they drag.
check('nights added backwards still coalesce',
    collapse(nightsOf([
        ['2027-05-03', { rate: 650 }],
        ['2027-05-01', { rate: 650 }],
        ['2027-05-02', { rate: 650 }],
    ]), 400, undefined),
    [{ from: '2027-05-01', to: '2027-05-03', rateUSD: 650, minStay: null, closed: false, label: null }])

check('a run across a month boundary is one range',
    collapse(nightsOf([
        ['2027-01-31', { rate: 650 }],
        ['2027-02-01', { rate: 650 }],
    ]), 400, undefined),
    [{ from: '2027-01-31', to: '2027-02-01', rateUSD: 650, minStay: null, closed: false, label: null }])

// ---- the round trip -------------------------------------------------------
// What the editor loads is what it would save back, untouched: otherwise
// opening the screen and pressing save would rewrite the calendar.

const stored: RateRangeLike[] = [
    { from: '2027-12-20', to: '2027-12-31', rateUSD: 650, minStay: 3, closed: false, label: null },
    { from: '2028-04-10', to: '2028-04-14', rateUSD: 550, minStay: null, closed: false, label: null },
]
check('load then save changes nothing', collapse(expand(stored), 400, undefined), stored)

// ---- shut nights ----------------------------------------------------------
// Closing a night is a dated exception like a price is, so it has to survive
// the same round trip - and survive being at the standard rate, which is the
// case that would otherwise be dropped as "nothing to say".

const shut: RateRangeLike[] = [
    { from: '2027-06-01', to: '2027-06-03', rateUSD: 400, minStay: null, closed: true, label: null },
]
check('a closed range at the standard rate is kept, not dropped',
    collapse(expand(shut), 400, undefined), shut)
check('expand carries the flag onto every night it covers',
    daysBetween('2027-06-01', '2027-06-03').map((d) => expand(shut).get(d)?.closed), [true, true, true])
check('an open night does not merge into a shut one',
    collapse(expand([
        { from: '2027-06-01', to: '2027-06-01', rateUSD: 650, minStay: null, closed: false, label: null },
        { from: '2027-06-02', to: '2027-06-02', rateUSD: 650, minStay: null, closed: true, label: null },
        { from: '2027-06-03', to: '2027-06-03', rateUSD: 650, minStay: null, closed: false, label: null },
    ]), 400, undefined).map((r) => [r.from, r.closed]),
    [['2027-06-01', false], ['2027-06-02', true], ['2027-06-03', false]])
// Reopening is the absence of the flag, so the range goes back to being an
// ordinary price - and at the standard price, back to being nothing at all.
check('reopening a night at the standard rate leaves no range behind',
    collapse(new Map([['2027-06-02', { rate: 400 }]]), 400, undefined), [])

// A year at one price is one range, not 365. Nestiz takes 500 per call, so the
// difference between those two numbers is the difference between working and
// a rejected push.
const wholeYear = new Map<string, Night>()
for (const day of daysBetween('2027-01-01', '2027-12-31')) wholeYear.set(day, { rate: 650 })
check('a whole year at one price is a single range', collapse(wholeYear, 400, undefined).length, 1)
check('and 365 nights at the standard rate are no ranges at all',
    collapse(expand([{ from: '2027-01-01', to: '2027-12-31', rateUSD: 400 }]), 400, undefined).length, 0)

console.log(`nestizRateDays: ${checks} checks passed`)
