// The pure parts of the audit log: what counts as a change, how it reads,
// and what must never be written down. No database needed.
import { bookingLabel, diffFields, formatDay, BOOKING_FIELDS } from './audit';
import { rateRangeChanges } from './nestizAudit';
import { maskLink } from './propertyAudit';

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a === e) console.log(`  ok  ${name}`);
    else { failures++; console.log(`FAIL  ${name}\n      expected ${e}\n      actual   ${a}`); }
};

console.log('diffFields');
{
    // A form re-saved untouched sends dates as strings; the stored ones are
    // Dates. Same nights, so nothing to log.
    const stored = { guestName: 'Martin Gu', checkIn: new Date('2026-12-29T00:00:00Z'), checkOut: new Date('2027-01-01T00:00:00Z'), totalPrice: 506.22 };
    const resaved = { guestName: 'Martin Gu', checkIn: '2026-12-29', checkOut: '2027-01-01T00:00:00.000Z', totalPrice: 506.22 };
    check('an untouched re-save logs nothing', diffFields(stored, resaved, BOOKING_FIELDS), []);

    const moved = { ...stored, checkOut: new Date('2027-01-02T00:00:00Z'), totalPrice: 674.96 };
    check('changed dates and price are listed, formatted', diffFields(stored, moved, BOOKING_FIELDS), [
        { field: 'Check-out', from: '2027-01-01', to: '2027-01-02' },
        { field: 'Total price', from: '506.22', to: '674.96' },
    ]);

    check('empty and missing read the same', diffFields({ notes: '' }, { notes: undefined }, BOOKING_FIELDS), []);
    check('a new booking lists what it was created with', diffFields(null, { guestName: 'A', guests: 2 }, BOOKING_FIELDS), [
        { field: 'Guest', from: null, to: 'A' },
        { field: 'Guests', from: null, to: '2' },
    ]);
}

console.log('formatDay / bookingLabel');
check('a Date becomes its day', formatDay(new Date('2027-02-06T00:00:00Z')), '2027-02-06');
check('garbage is kept as-is rather than invented', formatDay('not a date'), 'not a date');
check('label reads like a sentence',
    bookingLabel({ guestName: 'Rathi Devi', checkIn: '2027-02-06', checkOut: '2027-02-08', unitName: 'Deluxe Family room' }),
    'Rathi Devi, 6 Feb 2027 - 8 Feb 2027, Deluxe Family room');

console.log('rateRangeChanges');
{
    const before = [
        { from: '2027-01-10', to: '2027-03-31', rateUSD: 170 },
    ];
    check('identical ranges: no change', rateRangeChanges(before, before), []);

    // Split differently, same price every night: nothing actually changed.
    const resplit = [
        { from: '2027-01-10', to: '2027-02-15', rateUSD: 170 },
        { from: '2027-02-16', to: '2027-03-31', rateUSD: 170 },
    ];
    check('a different split at the same prices is not a change', rateRangeChanges(before, resplit), []);

    const raised = [
        { from: '2027-01-10', to: '2027-03-31', rateUSD: 170 },
        { from: '2027-02-01', to: '2027-02-03', rateUSD: 190 },
    ];
    check('a raised stretch is reported as that stretch', rateRangeChanges(before, raised), [
        { field: 'Price 1 Feb 2027 - 3 Feb 2027', from: 'US$ 170', to: 'US$ 190' },
    ]);

    const closed = [...before, { from: '2027-03-01', to: '2027-03-01', rateUSD: 170, closed: true }];
    check('a closed night reads as Closed', rateRangeChanges(before, closed), [
        { field: 'Price 1 Mar 2027', from: 'US$ 170', to: 'Closed' },
    ]);

    check('removing dated prices falls back to the base price', rateRangeChanges(before, [])[0], {
        field: 'Price 10 Jan 2027 - 31 Mar 2027', from: 'US$ 170', to: 'Base price',
    });

    // Every other night changed: far more stretches than anyone reads.
    const busy = Array.from({ length: 40 }, (_, i) => {
        const d = new Date(Date.UTC(2027, 0, 10 + i * 2)).toISOString().slice(0, 10);
        return { from: d, to: d, rateUSD: 200 };
    });
    const capped = rateRangeChanges(before, [...before, ...busy], 15);
    check('long lists are capped', capped.length, 16);
    check('and say how many more', capped[15], { field: 'Dated prices', from: null, to: 'and 25 more changed stretches' });
}

console.log('maskLink');
check('a calendar link keeps only its site and tail',
    maskLink('https://ical.booking.com/v1/export?t=8f2a9c1e-secret-token-123456'), 'ical.booking.com/…123456');
check('nothing stays nothing', maskLink(''), null);

if (failures) {
    console.log(`\n${failures} failed`);
    process.exit(1);
}
console.log('\nall passed');
process.exit(0);
