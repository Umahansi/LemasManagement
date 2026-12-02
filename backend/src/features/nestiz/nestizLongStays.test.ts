// Tests for the >90-night shapes and the guards added after the Bungalow
// incident of 2 December 2026. Run via `npm run test:nestiz`.
import {
    MAX_NESTIZ_NIGHTS, closedRangesFor, isBlockWithoutGuest, nightsBetween, shapeFor, splitStay,
} from './nestizLongStays';
import { weOwnTheNestizBooking } from './nestizOutbound';
import { isImplausiblyLongStay } from '../properties/icalSync';

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) { failures++; console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`); }
    else console.log(`ok   ${name}`);
};

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const stay = (from: string, to: string, over: Record<string, unknown> = {}) =>
    ({ checkIn: day(from), checkOut: day(to), ...over }) as any;

console.log('--- telling a block from a guest ---');
// Contact details are the strongest signal a real person is arriving.
check('a guest with an email is not a block',
    isBlockWithoutGuest(stay('2027-01-01', '2027-01-03', { guestName: 'Aruna Perera', guestEmail: 'a@example.com' })), false);
check('a guest with only a phone is not a block',
    isBlockWithoutGuest(stay('2027-01-01', '2027-01-03', { guestName: 'Mr. Prabash', guestPhone: '+9477...' })), false);
// The placeholder names the syncs assign when a platform withholds the guest.
for (const name of ['Booking.com Guest', 'Airbnb Guest', 'Expedia Guest'])
    check(`"${name}" is a block`, isBlockWithoutGuest(stay('2027-01-01', '2027-01-03', { guestName: name })), true);
// What staff type for a block.
for (const name of ['Maintenance', 'Owner stay', 'Blocked', 'Closed', 'maintenance - roof', 'Renovation'])
    check(`"${name}" is a block`, isBlockWithoutGuest(stay('2027-01-01', '2027-01-03', { guestName: name })), true);
check('no name at all is a block', isBlockWithoutGuest(stay('2027-01-01', '2027-01-03', {})), true);
// A named walk-in with no contact details is still a guest.
check('a named walk-in is not a block',
    isBlockWithoutGuest(stay('2027-01-01', '2027-01-03', { guestName: 'Nilakshi' })), false);

console.log('\n--- which shape a stay takes ---');
check('a short stay is one booking', shapeFor(stay('2027-01-01', '2027-01-05', { guestName: 'A', guestEmail: 'a@b.c' })), 'booking');
check('exactly 90 nights is still one booking', shapeFor(stay('2027-01-01', '2027-04-01', { guestName: 'A', guestEmail: 'a@b.c' })), 'booking');
check('  (that is 90)', nightsBetween(day('2027-01-01'), day('2027-04-01')), 90);
// Nestiz refuses more than 90, so these cannot go as one booking.
check('91 nights with a real guest splits',
    shapeFor(stay('2027-01-01', '2027-04-02', { guestName: 'A', guestEmail: 'a@b.c' })), 'split');
check('91 nights with no guest closes the nights',
    shapeFor(stay('2027-01-01', '2027-04-02', { guestName: 'Maintenance' })), 'closed');
// A short block stays a booking - that already works and needs no change.
check('a two-night maintenance block is still a booking',
    shapeFor(stay('2027-01-01', '2027-01-03', { guestName: 'Maintenance' })), 'booking');

console.log('\n--- splitting a long stay ---');
{
    const pieces = splitStay(day('2027-01-01'), day('2027-06-01'));
    check('151 nights becomes 2 pieces', pieces.length, 2);
    check('first piece is the maximum', pieces[0]!.nights, MAX_NESTIZ_NIGHTS);
    // Contiguous: no gap a platform could sell into.
    check('the pieces join exactly', pieces[0]!.departure, pieces[1]!.arrival);
    check('the last piece ends at checkout', pieces[pieces.length - 1]!.departure, '2027-06-01');
    check('the nights add up',
        pieces.reduce((t, p) => t + p.nights, 0), nightsBetween(day('2027-01-01'), day('2027-06-01')));
}
{
    const pieces = splitStay(day('2027-01-01'), day('2027-01-05'));
    check('a short stay is one piece', pieces.length, 1);
    check('unchanged', [pieces[0]!.arrival, pieces[0]!.departure], ['2027-01-01', '2027-01-05']);
}
{
    // A stay already under way keeps only the nights still to come: Nestiz
    // rejects a range ending before yesterday, and past nights protect nothing.
    const pieces = splitStay(day('2026-11-01'), day('2027-06-01'), { from: day('2026-12-02') });
    check('a stay in progress starts from today', pieces[0]!.arrival, '2026-12-02');
    check('and still reaches checkout', pieces[pieces.length - 1]!.departure, '2027-06-01');
}
check('a stay entirely in the past yields nothing',
    splitStay(day('2026-01-01'), day('2026-02-01'), { from: day('2026-12-02') }), []);

console.log('\n--- closing and reopening a block ---');
{
    const close = closedRangesFor(day('2027-01-01'), day('2027-06-01'), { closed: true });
    // `to` is inclusive and checkOut is the morning of departure, so the last
    // closed night is the day before - the checkout day stays sellable.
    check('closes up to the night before checkout', close, [{ from: '2027-01-01', to: '2027-05-31', closed: true }]);
    const open = closedRangesFor(day('2027-01-01'), day('2027-06-01'), { closed: false });
    check('reopening covers the same nights', open, [{ from: '2027-01-01', to: '2027-05-31', closed: false }]);
}
check('a one-night block closes one night',
    closedRangesFor(day('2027-01-01'), day('2027-01-02'), { closed: true }),
    [{ from: '2027-01-01', to: '2027-01-01', closed: true }]);
check('a block in the past closes nothing',
    closedRangesFor(day('2026-01-01'), day('2026-02-01'), { closed: true, from: day('2026-12-02') }), []);
{
    // Nestiz will not take a range beyond 730 days, so a very long block is
    // clipped rather than rejected outright.
    const far = closedRangesFor(day('2027-01-01'), day('2032-01-01'), { closed: true, from: day('2027-01-01') });
    check('a block past the horizon is clipped', far.length, 1);
    check('and ends within 730 days', far[0]!.to <= '2028-12-31', true);
}

console.log('\n--- who owns the Nestiz record ---');
// source cannot answer this: a booking imported from Booking.com's iCal and
// then pushed up by us is held by Nestiz as ours, and judging by source
// refused exactly those - stranding 32 nights on 2 December 2026.
check('a booking we pushed is ours (listing id)',
    weOwnTheNestizBooking({ _id: 'x', nestizListingId: 'lst_1', source: 'booking.com' } as any), true);
check('a booking we pushed is ours (our id came back as the reference)',
    weOwnTheNestizBooking({ _id: 'abc123', otaReservationCode: 'abc123', source: 'booking.com' } as any), true);
check('a real platform reservation is not ours',
    weOwnTheNestizBooking({ _id: 'abc123', otaReservationCode: '5207940528', source: 'booking.com' } as any), false);
check('nothing recorded means not ours',
    weOwnTheNestizBooking({ _id: 'abc123', source: 'Manual' } as any), false);

console.log('\n--- the iCal duration guard ---');
// This guard only catches what Nestiz could never hold anyway. It is the
// backstop for the 508-night calendar-window block; the 31-night one that put
// the Bungalow's December into Lemas is caught by the overlap rule in
// isLikelySelfReflectedBooking instead, because it straddled two real stays
// on a feed belonging to a single room.
check('a 508-night event is not a stay', isImplausiblyLongStay(day('2027-01-11'), day('2028-06-02')), true);
check('a 31-night event is NOT caught by duration alone',
    isImplausiblyLongStay(day('2026-12-01'), day('2027-01-01')), false);
check('a fortnight is a plausible stay', isImplausiblyLongStay(day('2026-12-01'), day('2026-12-15')), false);
check('exactly 90 nights is still plausible', isImplausiblyLongStay(day('2027-01-01'), day('2027-04-01')), false);
check('91 nights is not', isImplausiblyLongStay(day('2027-01-01'), day('2027-04-02')), true);

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
