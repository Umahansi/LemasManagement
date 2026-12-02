// Tests for the Nestiz direct-only iCal export (directIcalExport.ts).
//
// Run with `npm test`. Deliberately a plain script with no test framework:
// this project has no runner installed, and adding one plus an in-memory
// MongoDB to run five assertions would be a bigger change than the feature.
// Everything here is a pure function, so nothing needs a database - the
// route's own DB round trip is checked by curling the running server (the
// URLs are in the @swagger blocks in propertyRoute.ts).
import {
    buildDirectIcsFeed, foldLine, isDirectBooking, roomTypeSlug,
    selectDirectBookings, todayInColombo, toDirectEvents,
    type DirectBookingLike,
} from './directIcalExport';

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) { failures++; console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`); }
    else console.log(`ok   ${name}`);
};

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const today = day('2026-12-02');

// A booking as the route selects it, with sensible defaults.
const bk = (over: Partial<DirectBookingLike> = {}): DirectBookingLike => ({
    _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', checkIn: day('2026-12-10'), checkOut: day('2026-12-12'),
    source: 'Manual', status: 'Confirmed', ...over,
});

console.log('--- what counts as direct ---');
check('manual booking is direct', isDirectBooking(bk()), true);
// Neither field is required by the schema, so both a null and a genuinely
// absent value have to read as "not a platform, not cancelled".
check('null source is direct', isDirectBooking(bk({ source: null })), true);
check('null status is direct', isDirectBooking(bk({ status: null })), true);
check('no source or status field at all is direct',
    isDirectBooking({ _id: 'x', checkIn: day('2026-12-10'), checkOut: day('2026-12-12') }), true);
// A staff-entered closure (maintenance, owner stay) is just a booking - there
// is no separate closure record in this data model - so it travels this path.
for (const source of ['Direct', 'Phone', 'Walk-in', 'Agent', 'Website', 'Manual', 'Maintenance', 'Owner stay'])
    check(`source "${source}" is direct`, isDirectBooking(bk({ source })), true);

console.log('\n--- imported bookings are excluded ---');
// Every sync path stamps icalUid; that alone must disqualify a booking
// whatever its source says.
for (const channel of ['booking.com', 'airbnb', 'expedia', 'agoda', 'nestiz'])
    check(`${channel} import (icalUid set) excluded`,
        isDirectBooking(bk({ source: channel, icalUid: `${channel}:abc:2026-12-10` })), false);
check('icalUid set but source looks manual: still excluded',
    isDirectBooking(bk({ source: 'Manual', icalUid: 'whatever-uid' })), false);
// The live data holds one booking.com row with no icalUid at all.
check('platform source with no icalUid excluded', isDirectBooking(bk({ source: 'booking.com' })), false);
check('platform source is matched case-insensitively', isDirectBooking(bk({ source: 'Airbnb' })), false);
check('platform source is matched with padding', isDirectBooking(bk({ source: '  EXPEDIA ' })), false);

console.log('\n--- inactive bookings are excluded ---');
for (const status of ['Cancelled', 'cancelled', 'CANCELED', 'No-show', 'no show', 'Declined', 'Deleted'])
    check(`status "${status}" excluded`, isDirectBooking(bk({ status })), false);

console.log('\n--- date window ---');
const rows = [
    bk({ _id: 'past', checkIn: day('2026-11-20'), checkOut: day('2026-11-25') }),
    bk({ _id: 'endsYesterday', checkIn: day('2026-11-28'), checkOut: day('2026-12-01') }),
    bk({ _id: 'endsToday', checkIn: day('2026-11-30'), checkOut: day('2026-12-02') }),
    bk({ _id: 'current', checkIn: day('2026-12-01'), checkOut: day('2026-12-05') }),
    bk({ _id: 'future', checkIn: day('2027-03-01'), checkOut: day('2027-03-04') }),
    bk({ _id: 'cancelledFuture', status: 'Cancelled', checkIn: day('2027-04-01'), checkOut: day('2027-04-03') }),
    bk({ _id: 'importedFuture', icalUid: 'x', source: 'booking.com', checkIn: day('2027-05-01'), checkOut: day('2027-05-03') }),
];
check('selection keeps only active, direct, not-yet-over stays',
    selectDirectBookings(rows, today).map((b) => b._id), ['endsToday', 'current', 'future']);

// Sri Lanka is UTC+5:30: at 19:00 UTC on the 1st it is already the 2nd there,
// and a stay checking out on the 2nd must still be in the feed.
check('today is decided in Colombo, not UTC',
    todayInColombo(new Date('2026-12-01T19:00:00Z')).toISOString().slice(0, 10), '2026-12-02');
check('and before 18:30 UTC it is still the same day',
    todayInColombo(new Date('2026-12-01T17:00:00Z')).toISOString().slice(0, 10), '2026-12-01');

console.log('\n--- feed format (RFC 5545) ---');
const feed = buildDirectIcsFeed(toDirectEvents([
    bk({ _id: '6a5d9f9f80122ccfb3ebe9c0', checkIn: day('2026-12-10'), checkOut: day('2026-12-12') }),
]), new Date('2026-12-02T08:30:00Z'));

check('every line ends CRLF, including the last', /^(?:[^\r\n]*\r\n)+$/.test(feed), true);
check('no bare LF anywhere', /[^\r]\n/.test(feed), false);
const lines = feed.split('\r\n').slice(0, -1);
check('header', lines.slice(0, 5), [
    'BEGIN:VCALENDAR', 'VERSION:2.0',
    'PRODID:-//Lemas Management//Direct Export//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
]);
check('event body', lines.slice(5, 12), [
    'BEGIN:VEVENT',
    'UID:booking-6a5d9f9f80122ccfb3ebe9c0@lemasmanagement',
    'DTSTAMP:20261202T083000Z',
    'DTSTART;VALUE=DATE:20261210',
    // DTEND is exclusive - the checkout day itself stays sellable.
    'DTEND;VALUE=DATE:20261212',
    'SUMMARY:Reserved',
    'END:VEVENT',
]);
check('closes the calendar', lines[lines.length - 1], 'END:VCALENDAR');
check('carries no guest name, phone, email or price',
    /guest|phone|mail|price|LKR|USD/i.test(feed.replace(/UID:[^\r\n]*/g, '')), false);

// A UID that changes between polls reads as "cancelled, then rebooked".
const again = buildDirectIcsFeed(
    toDirectEvents([bk({ _id: '6a5d9f9f80122ccfb3ebe9c0' })]), new Date('2027-01-01T00:00:00Z'));
check('UID is stable across regenerations',
    again.match(/UID:[^\r\n]+/)![0], feed.match(/UID:[^\r\n]+/)![0]);
check('only DTSTAMP differs between regenerations',
    again.replace(/DTSTAMP:[^\r\n]+/, 'X') === feed.replace(/DTSTAMP:[^\r\n]+/, 'X'), true);

const empty = buildDirectIcsFeed([]);
check('empty feed is still a valid calendar',
    empty.split('\r\n').filter(Boolean), [
        'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Lemas Management//Direct Export//EN',
        'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'END:VCALENDAR',
    ]);
check('empty feed has no VEVENT', empty.includes('VEVENT'), false);

console.log('\n--- line folding ---');
const short = 'UID:booking-6a5d9f9f80122ccfb3ebe9c0@lemasmanagement';
check('a short line is untouched', foldLine(short), short);
const long = `SUMMARY:${'a'.repeat(200)}`;
const folded = foldLine(long);
check('folded pieces all fit 75 octets',
    folded.split('\r\n').every((l) => Buffer.byteLength(l, 'utf8') <= 75), true);
check('continuations are marked by a leading space',
    folded.split('\r\n').slice(1).every((l) => l.startsWith(' ')), true);
check('unfolding restores the original', folded.replace(/\r\n /g, ''), long);
// A multi-byte character split across the fold would make the feed invalid.
const multibyte = `SUMMARY:${'é'.repeat(80)}`;
check('never splits a multi-byte character', foldLine(multibyte).replace(/\r\n /g, ''), multibyte);

console.log('\n--- room type slugs ---');
// Room types are the distinct Unit.type strings of a property, not records
// with ids - the slug of the name stands in for an id in the URL.
check('Deluxe Room', roomTypeSlug('Deluxe Room'), 'deluxe-room');
check('Deluxe Villa', roomTypeSlug('Deluxe Villa'), 'deluxe-villa');
check('slug is idempotent', roomTypeSlug(roomTypeSlug('Deluxe Room')), 'deluxe-room');
check('messy input', roomTypeSlug('  Superior / Deluxe  Suite! '), 'superior-deluxe-suite');
check('missing type', roomTypeSlug(undefined), '');

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
