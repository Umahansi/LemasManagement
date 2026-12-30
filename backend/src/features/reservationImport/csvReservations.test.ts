// Tests for reading a platform's reservation list exported as CSV.
// Run via `npm run test:import`. Made-up guests throughout.
import { csvRows, parseReservationCsv } from './csvReservations';

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) { failures++; console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`); }
    else console.log(`ok   ${name}`);
};

console.log('--- CSV cells ---');
check('quotes, doubled quotes, commas inside quotes',
    csvRows('a,"b, c","say ""hi"""\n1,2,3'), [['a', 'b, c', 'say "hi"'], ['1', '2', '3']]);
check('line break inside quotes, CRLF, blank lines, BOM',
    csvRows('\uFEFFa;b\r\n"x\ny";z\r\n\r\n'), [['a', 'b'], ['x\ny', 'z']]);
check('tab separated', csvRows('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);

console.log('\n--- Booking.com download ---');
const bcom = parseReservationCsv([
    'Book number,Booked by,Guest name(s),Check-in,Check-out,Booked on,Status,Rooms,People,Adults,Children,Price,Commission %,Commission amount,Unit type',
    '5100000001,Ann Example,Ann Example,2027-01-12,2027-01-13,2026-12-01 10:22:13,ok,1,1,1,0,45.39 USD,15,6.81 USD,Double Room with Lake View',
    '5100000002,Bo Sample,"Sample, Bo",2027-01-27,2027-01-29,2026-12-02 08:01:00,cancelled_by_guest,2,4,3,1,0 USD,15,0 USD,Double Room with Lake View',
    ',,,,,,,,,,,45.39 USD,,,',
].join('\n'));
check('two reservations, total row dropped', bcom.rows.map((r) => r.bookingNumber), ['5100000001', '5100000002']);
check('first row', bcom.rows[0], {
    guestName: 'Ann Example', adults: 1, children: null, checkIn: '2027-01-12', checkOut: '2027-01-13',
    rooms: 1, roomName: 'Double Room with Lake View', bookedOn: '2026-12-01', status: 'ok', statusText: 'ok',
    price: 45.39, commission: 6.81, currency: 'USD', bookingNumber: '5100000001',
});
check('quoted name with a comma, room count, children', [bcom.rows[1]!.guestName, bcom.rows[1]!.rooms, bcom.rows[1]!.children], ['Sample, Bo', 2, 1]);
check('cancelled', bcom.rows[1]!.status, 'cancelled');
check('no problems', bcom.problems, []);

console.log('\n--- Agoda-style export ---');
const agoda = parseReservationCsv([
    'Booking ID,Customer Name,Arrival,Departure,Room Type,No. of Rooms,Guests,Status,Total Amount,Currency,Booking Date',
    '987654321,Cy Placeholder,15/02/2027,18/02/2027,Deluxe Double,1,2,Confirmed,"1,250.00",USD,03/01/2027',
    '987654322,Di Placeholder,01/03/2027,04/03/2027,Deluxe Double,1,2,Cancelled,0,USD,04/01/2027',
].join('\n'), 'Agoda');
check('day first, told by 15/02', [agoda.rows[0]!.checkIn, agoda.rows[0]!.checkOut, agoda.rows[0]!.bookedOn], ['2027-02-15', '2027-02-18', '2027-01-03']);
check('people as adults, confirmed is ok', [agoda.rows[0]!.adults, agoda.rows[0]!.status], [2, 'ok']);
check('thousands and currency column', [agoda.rows[0]!.price, agoda.rows[0]!.currency], [1250, 'USD']);
check('nothing assumed', agoda.problems, []);

console.log('\n--- month-first dates, semicolons, comma decimals ---');
const us = parseReservationCsv([
    'Reservation Number;Guest;Check In;Check Out;Room;Total',
    '123456789;Ed Example;02/15/2027;02/16/2027;Twin;"1.045,39 €"',
].join('\n'));
check('month first, told by 02/15', [us.rows[0]!.checkIn, us.rows[0]!.checkOut], ['2027-02-15', '2027-02-16']);
check('euro amount with comma decimals', [us.rows[0]!.price, us.rows[0]!.currency], [1045.39, 'EUR']);

const unsure = parseReservationCsv('Booking number,Name,Check-in,Check-out\n123456789,Fi,03/04/2027,05/04/2027');
check('ambiguous dates read day first, and said so', [unsure.rows[0]!.checkIn, unsure.problems.some((p) => /day first/.test(p))], ['2027-04-03', true]);
check('no room column is said too', unsure.problems.some((p) => /room-type column/.test(p)), true);
check('missing name gets the platform', parseReservationCsv('Booking number,Check-in,Check-out\n123456789,2027-01-01,2027-01-02', 'Expedia').rows[0]!.guestName, 'Expedia Guest');

console.log('\n--- the sale, not the payout ---');
const both = parseReservationCsv('Booking ID,Check-in,Check-out,Net Amount,Selling Amount\n123456789,2027-01-01,2027-01-03,170.00,200.00');
check('selling amount over net', both.rows[0]!.price, 200);
const netPlus = parseReservationCsv('Booking ID,Check-in,Check-out,Net Amount,Commission Amount,Currency\n123456789,2027-01-01,2027-01-03,170.10,30.02,USD');
check('net + commission when there is no sale column', [netPlus.rows[0]!.price, netPlus.rows[0]!.commission, netPlus.rows[0]!.currency], [200.12, 30.02, 'USD']);
check('and no payout warning then', netPlus.problems.some((p) => /payout/.test(p)), false);
const netOnly = parseReservationCsv('Booking ID,Check-in,Check-out,Payout\n123456789,2027-01-01,2027-01-03,170');
check('payout only: used, and said so', [netOnly.rows[0]!.price, netOnly.problems.some((p) => /payout, not the sale/.test(p))], [170, true]);
check('Booking.com price already includes its commission', bcom.rows[0]!.price, 45.39);
// Agoda's own words, as on its booking pages: sell inclusive = base rate + compensation.
const agodaTerms = parseReservationCsv('Booking ID,Check-in,Check-out,Base rate,Compensation,Reference sell inclusive\n1806225482,2027-01-01,2027-01-03,162.18,28.62,190.80');
check('Agoda: reference sell inclusive is the price, compensation the commission', [agodaTerms.rows[0]!.price, agodaTerms.rows[0]!.commission], [190.8, 28.62]);
const agodaNoSell = parseReservationCsv('Booking ID,Check-in,Check-out,Base rate,Compensation\n1806225482,2027-01-01,2027-01-03,162.18,28.62');
check('Agoda without the sell column: base rate + compensation', agodaNoSell.rows[0]!.price, 190.8);

console.log('\n--- not a reservation list ---');
const none = parseReservationCsv('Date,Amount\n2027-01-01,100');
check('says so rather than inventing rows', [none.rows.length, none.problems.length > 0], [0, true]);
const bad = parseReservationCsv('Booking number,Check-in,Check-out\n123456789,soon,later');
check('unreadable dates are reported', [bad.rows[0]!.checkIn, bad.problems.some((p) => /could not read its dates/.test(p))], ['', true]);

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
