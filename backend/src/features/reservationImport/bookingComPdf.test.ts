// Tests for reading Booking.com's Reservations page saved as a PDF.
// Run via `npm run test:import`.
//
// The positions below copy the layout of a real export (browser "Save as
// PDF" of the extranet page, December 2026), with made-up guests.
import { parseBookingComItems, parseDay, parseMoney, type PdfItem } from './bookingComPdf';

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) { failures++; console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`); }
    else console.log(`ok   ${name}`);
};

console.log('--- values ---');
check('Booking.com date', parseDay('Jan 12, 2027'), '2027-01-12');
check('day-first date', parseDay('12 Jan 2027'), '2027-01-12');
check('not a date', parseDay('OK'), null);
check('impossible date', parseDay('Feb 30, 2027'), null);
check('US dollars', parseMoney('US$45.39'), { amount: 45.39, currency: 'USD' });
check('thousands', parseMoney('US$1,045.00'), { amount: 1045, currency: 'USD' });
check('zero', parseMoney('US$0'), { amount: 0, currency: 'USD' });

const at = (x: number, y: number, text: string, page = 1): PdfItem => ({ page, x, y, text });
const header = (y: number, page = 1) => [
    at(37, y, 'Guest Name', page), at(141, y, 'Check-in', page), at(190, y, 'Check-out', page), at(239, y, 'Rooms', page),
    at(343, y, 'Booked on', page), at(393, y, 'Status', page), at(434, y, 'Price', page), at(472, y, 'Commission', page),
    at(517, y, 'Booking number', page),
];
const row = (y: number, o: { name: string; guests: string; ci: string; co: string; room: string; room2?: string; booked: string; status: string; price: string; comm: string; no: string; nameGap?: number }, page = 1) => [
    at(36, y, o.name, page), at(36, y - (o.nameGap ?? 12), o.guests, page),
    at(140, y, o.ci, page), at(190, y, o.co, page), at(239, y, o.room, page),
    ...(o.room2 ? [at(239, y - 10, o.room2, page)] : []),
    at(343, y, o.booked, page), at(393, y, o.status, page), at(434, y, o.price, page), at(472, y, o.comm, page), at(517, y, o.no, page),
];

const sample: PdfItem[] = [
    // What the browser and the page add around the table.
    at(24, 770, '12/30/26, 12:41 PM'), at(286, 770, 'Some Hotel · Reservations'),
    at(36, 731, 'Some Hotel'), at(121, 731, '1234567'), at(36, 692, 'Reservations'),
    at(49, 676, 'Download'), at(101, 676, 'Print reservation list'),
    at(36, 660, 'Date of'), at(65, 660, 'Check-in'), at(137, 660, 'From'), at(159, 660, 'December 30, 2026'),
    ...header(639),
    ...row(622, { name: 'Ana Silva', guests: '1 adult', ci: 'Jan 12, 2027', co: 'Jan 13, 2027', room: 'Double Room with Lake View', booked: 'Oct 28, 2026', status: 'OK', price: 'US$45.39', comm: 'US$8.17', no: '5000000001' }),
    // A long name wraps, pushing "2 adults" further down.
    ...row(596, { name: 'Marie-Hélène Vandenberghe', guests: '2 adults, 1 child', ci: 'Jan 27, 2027', co: 'Jan 29, 2027', room: 'Double Room with Lake View', booked: 'Oct 27, 2026', status: 'OK', price: 'US$97.72', comm: 'US$17.58', no: '5000000002', nameGap: 21 }),
    // Two rooms, and the room name wraps onto a second line.
    ...row(561, { name: 'Tom Reed', guests: '2 adults', ci: 'Feb 16, 2027', co: 'Feb 18, 2027', room: '2 x Double Room with Lake', room2: 'View', booked: 'Dec 16, 2026', status: 'Canceled', price: 'US$0', comm: 'US$0', no: '5000000003' }),
    // The pager and the totals under the table.
    at(92, 528, 'Page 1'), at(54, 528, 'Back'), at(136, 528, 'Next'), at(525, 528, 'Show 50'),
    at(404, 487, 'Commission:'), at(451, 487, 'US$25.75'), at(486, 487, 'Total Price:'), at(525, 487, 'US$143.11'),
    at(330, 80, 'Advice'), at(359, 80, 'New'), at(560, 80, '3'),
    at(24, 17, 'https://admin.booking.com/hotel/hoteladmin/extranet_ng/manage/search_reservations.html?...'), at(577, 17, '1/1'),
];

console.log('\n--- one page ---');
const one = parseBookingComItems(sample);
check('three reservations', one.rows.map((r) => r.bookingNumber), ['5000000001', '5000000002', '5000000003']);
check('nothing reported wrong', one.problems, []);
check('first: everything read', one.rows[0], {
    guestName: 'Ana Silva', adults: 1, children: null, checkIn: '2027-01-12', checkOut: '2027-01-13', rooms: 1,
    roomName: 'Double Room with Lake View', bookedOn: '2026-10-28', status: 'ok', statusText: 'OK',
    price: 45.39, commission: 8.17, currency: 'USD', bookingNumber: '5000000001',
});
check('a wrapped name keeps its guests', [one.rows[1]!.guestName, one.rows[1]!.adults, one.rows[1]!.children], ['Marie-Hélène Vandenberghe', 2, 1]);
check('"2 x" is two rooms, and the wrapped room name is joined', [one.rows[2]!.rooms, one.rows[2]!.roomName], [2, 'Double Room with Lake View']);
check('cancelled is cancelled', one.rows[2]!.status, 'cancelled');
check('the pager is not part of the last guest', one.rows[2]!.guestName, 'Tom Reed');

console.log('\n--- across pages ---');
const two = parseBookingComItems([
    ...header(639, 1),
    ...row(622, { name: 'Page One Guest', guests: '2 adults', ci: 'Mar 1, 2027', co: 'Mar 3, 2027', room: 'Twin Room', booked: 'Jan 1, 2027', status: 'OK', price: 'US$80', comm: 'US$12', no: '5000000010' }, 1),
    // Page 2 printed without the header row.
    ...row(700, { name: 'Page Two Guest', guests: '1 adult', ci: 'Mar 5, 2027', co: 'Mar 6, 2027', room: 'Twin Room', booked: 'Jan 2, 2027', status: 'OK', price: 'US$40', comm: 'US$6', no: '5000000011' }, 2),
]);
check('reads every page, with the first page\'s columns', two.rows.map((r) => r.guestName), ['Page One Guest', 'Page Two Guest']);

console.log('\n--- not a reservation list ---');
const none = parseBookingComItems([at(50, 700, 'Invoice'), at(50, 680, 'Total US$100')]);
check('says so rather than inventing rows', [none.rows.length, none.problems.length > 0], [0, true]);

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
