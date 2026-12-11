import assert from 'node:assert/strict';
import {
    ownerBookingArrived, ownerBookingCancelled, ownerLandingUrl, ownerSyncChanged,
} from './ownerNotifications';
import type { ClientModule } from '../auth/clientModules';

// What a property owner is told, and what they are not.
//
// Worth testing more than most of this codebase, because the failure is
// silent and lands on somebody's phone. A notification goes out whether or
// not anyone has the app open; there is no screen to review it on, no
// permission check between the send and the lock screen, and nothing to
// notice afterwards that the wrong person read it. The portal's own guards -
// requireModule, resolveOwnerScope - do not run here at all. These functions
// are the whole of that judgement, so they are the ones to pin down.

let checks = 0;
const check = (what: string, actual: unknown, expected: unknown) => {
    checks++;
    assert.deepStrictEqual(actual, expected, what);
};
const section = (name: string) => console.log(`\n--- ${name} ---`);
const ok = (what: string) => console.log(`ok   ${what}`);

const ALL: ClientModule[] = ['calendar', 'overview', 'bookings', 'finance'];
const stay = {
    propertyId: '507f1f77bcf86cd799439011',
    propertyTitle: 'Lemas Holiday Bungalow',
    guestName: 'Aruna Perera',
    checkIn: new Date(Date.UTC(2027, 0, 2)),
    checkOut: new Date(Date.UTC(2027, 0, 5)),
};

// ---- where a notification can land ---------------------------------------
section('the landing page');

check('bookings is preferred, being where a booking lives',
    ownerLandingUrl('p1', ['calendar', 'bookings']), '/properties/p1/bookings');
check('the calendar will do when that is all they have',
    ownerLandingUrl('p1', ['calendar']), '/properties/p1/calendar');
// Overview and Finance are real sections, but neither shows a stay, so a
// notification about one would land on a page that does not mention it.
check('overview and finance alone are not somewhere to land',
    ownerLandingUrl('p1', ['overview', 'finance']), null);
check('and no modules at all is nowhere', ownerLandingUrl('p1', []), null);
ok('a link an owner can actually open');

// ---- an owner is told nothing about a section they lack ------------------
section('silence where there is no access');

check('no bookings notification without somewhere to read it',
    ownerBookingArrived(stay, ['finance']), null);
check('nor a cancellation', ownerBookingCancelled(stay, ['finance']), null);
check('nor a sync change',
    ownerSyncChanged({ propertyId: 'p1', propertyTitle: 'X', created: 2, cancelled: 0 }, ['finance']), null);
check('and an owner with nothing hears nothing at all',
    ownerBookingArrived(stay, []), null);
ok('null, not a notification to a page that would refuse them');

// ---- a booking arrives ----------------------------------------------------
section('a booking arrives');

const arrived = ownerBookingArrived(stay, ALL);
assert.ok(arrived, 'an owner with the modules is told');
check('the property is the title', arrived.title, 'Lemas Holiday Bungalow');
check('the guest and the nights are the body',
    arrived.body, 'New booking: Aruna Perera — 2 Jan to 5 Jan');
check('and it lands on their bookings', arrived.url, '/properties/507f1f77bcf86cd799439011/bookings');
checks++;

// Dates are formatted in UTC on purpose. Rendered in the server's local zone
// a stay starting at midnight UTC reads as the day before to anyone west of
// Greenwich, so an owner would be told the wrong arrival date.
check('midnight UTC is not dragged back a day',
    ownerBookingArrived({ ...stay, checkIn: new Date('2027-01-02T00:00:00Z') }, ALL)?.body,
    'New booking: Aruna Perera — 2 Jan to 5 Jan');

// One guest taking three rooms is one event, not three notifications.
check('a group says how many rooms',
    ownerBookingArrived({ ...stay, units: 3 }, ALL)?.body,
    'New booking: Aruna Perera — 3 rooms, 2 Jan to 5 Jan');
check('and a single room does not labour the point',
    ownerBookingArrived({ ...stay, units: 1 }, ALL)?.body,
    'New booking: Aruna Perera — 2 Jan to 5 Jan');

// An owner holding only the calendar still hears - it is the news that
// matters, and the calendar is somewhere to see it.
check('a calendar-only owner is still told, on their calendar',
    ownerBookingArrived(stay, ['calendar'])?.url, '/properties/507f1f77bcf86cd799439011/calendar');
ok('a new booking, named and dated');

// ---- a cancellation -------------------------------------------------------
section('a cancellation');

check('says so plainly',
    ownerBookingCancelled(stay, ALL)?.body, 'Cancelled: Aruna Perera — 2 Jan to 5 Jan');
ok('a cancellation reads as one');

// ---- the calendar sync ----------------------------------------------------
section('the calendar sync');

const synced = ownerSyncChanged({ propertyId: 'p1', propertyTitle: 'Bungalow', created: 2, cancelled: 1 }, ALL);
assert.ok(synced, 'a change is reported');
check('both halves are counted', synced.body, 'Calendar updated: 2 new bookings · 1 cancelled');
// The calendar, even for an owner who also has Bookings: this is a change to
// the shape of the month rather than one booking to go and read.
check('and it lands on the calendar', synced.url, '/properties/p1/calendar');
checks++;

check('one booking reads as one',
    ownerSyncChanged({ propertyId: 'p1', propertyTitle: 'B', created: 1, cancelled: 0 }, ALL)?.body,
    'Calendar updated: 1 new booking');
check('cancellations alone are reported too',
    ownerSyncChanged({ propertyId: 'p1', propertyTitle: 'B', created: 0, cancelled: 2 }, ALL)?.body,
    'Calendar updated: 2 cancelled');
// A sync run that changed nothing must not buzz anyone's phone.
check('a run that changed nothing says nothing',
    ownerSyncChanged({ propertyId: 'p1', propertyTitle: 'B', created: 0, cancelled: 0 }, ALL), null);
// A bookings-only owner has no calendar to land on, but the news still holds.
check('a bookings-only owner falls back to their list',
    ownerSyncChanged({ propertyId: 'p1', propertyTitle: 'B', created: 1, cancelled: 0 }, ['bookings'])?.url,
    '/properties/p1/bookings');
ok('a calendar change, without naming the plumbing');

// ---- what is deliberately absent -----------------------------------------
section('what never appears');

// The staff version of each of these carries things the owner portal hides
// on purpose: the platform that moved, and a link to the staff edit form.
// Neither may ride in on a notification.
for (const [what, payload] of [
    ['a new booking', ownerBookingArrived(stay, ALL)],
    ['a cancellation', ownerBookingCancelled(stay, ALL)],
    ['a sync change', ownerSyncChanged({ propertyId: 'p1', propertyTitle: 'B', created: 1, cancelled: 0 }, ALL)],
] as const) {
    assert.ok(payload, `${what} exists`);
    // url is optional on PushPayload, but an owner's notification without
    // one would open the app root - a client's root is whatever module they
    // happen to have, which may say nothing about what just happened.
    assert.ok(payload.url, `${what} always carries a link`);
    assert.ok(!payload.url.includes('/edit'), `${what} never links to the staff edit form`);
    assert.ok(!/expedia|booking\.com|airbnb|agoda/i.test(payload.body), `${what} never names a platform`);
    checks += 4;
}
ok('no staff edit links, no platform names');

console.log(`\nALL PASS (${checks} checks)`);
