// Tests for turning a platform's reservation list into Lemas bookings.
// Run via `npm run test:import`. Uses the DEV database.
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import Booking from '../bookings/Booking';
import Property from '../properties/property';
import Unit from '../properties/Unit';
import NestizRoomType from '../nestiz/NestizRoomType';
import NestizOutbox from '../nestiz/NestizOutbox';
import { processNestizBooking } from '../nestiz/nestizInbound';
import PlatformRoomName from './PlatformRoomName';
import { commitImport, previewImport } from './reservationImport';
import type { BookingComRow } from './bookingComPdf';

dotenv.config();

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) { failures++; console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`); }
    else console.log(`ok   ${name}`);
};
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const actor = { kind: 'user' as const, name: 'Test', role: 'admin' };

const r = (o: Partial<BookingComRow> & { bookingNumber: string }): BookingComRow => ({
    guestName: 'Guest', adults: 2, children: null, checkIn: '2027-05-01', checkOut: '2027-05-03', rooms: 1,
    roomName: 'Double Room with Lake View', bookedOn: '2026-12-01', status: 'ok', statusText: 'OK',
    price: 100, commission: 15, currency: 'USD', ...o,
});

(async () => {
await mongoose.connect(process.env.MONGO_URI!);
const dbName = mongoose.connection.db!.databaseName;
if (!dbName.endsWith('_dev')) { console.error(`REFUSING: "${dbName}" is not a _dev database`); process.exit(1); }
console.log(`(database: ${dbName})`);

const propertyId = new mongoose.Types.ObjectId();
const cleanup = async () => {
    await Property.deleteOne({ _id: propertyId });
    await Unit.deleteMany({ propertyId });
    await NestizRoomType.deleteMany({ propertyId });
    await Booking.deleteMany({ propertyId });
    await NestizOutbox.deleteMany({ propertyId });
    await PlatformRoomName.deleteMany({ propertyId });
};
await cleanup();

try {
    // On the channel manager in test mode, but with no Nestiz property yet:
    // nothing is pushed anywhere during the test.
    await Property.create({ _id: propertyId, title: 'ZZ Import Test', location: 'Nowhere', units: 6, nestizEnabled: true, nestizMode: 'test' });
    const [d1, d2, v1] = await Unit.create([
        { propertyId, name: 'ZZ Deluxe Room 1', type: 'ZZ Deluxe Room', status: 'Active' },
        { propertyId, name: 'ZZ Deluxe Room 2', type: 'ZZ Deluxe Room', status: 'Active' },
        { propertyId, name: 'ZZ Villa 1', type: 'ZZ Villa', status: 'Active' },
        { propertyId, name: 'ZZ Villa 2', type: 'ZZ Villa', status: 'Active' },
        { propertyId, name: 'ZZ Villa 3', type: 'ZZ Villa', status: 'Active' },
    ]);
    await NestizRoomType.create([
        { propertyId, unitTypeSlug: 'zz-deluxe-room', unitTypeLabel: 'ZZ Deluxe Room', externalId: `${propertyId}:zz-deluxe-room`, nestizListingId: `lst-imp-${Date.now()}`, nestizMode: 'test', units: 2 },
        { propertyId, unitTypeSlug: 'zz-villa', unitTypeLabel: 'ZZ Villa', externalId: `${propertyId}:zz-villa`, nestizMode: 'test', units: 1, soldWhole: true },
    ]);
    await Booking.create([
        // Already in Lemas, with its number.
        { propertyId, unitId: d1!._id, guestName: 'Known Guest', checkIn: day('2027-06-01'), checkOut: day('2027-06-02'), source: 'booking.com', status: 'Confirmed', otaReservationCode: '5000000003' },
        // From the old calendar feed: no name, no number.
        { propertyId, unitId: d2!._id, guestName: 'Booking.com Guest', checkIn: day('2027-07-01'), checkOut: day('2027-07-04'), source: 'booking.com', status: 'Confirmed', icalUid: 'ical-x' },
        // Still live here, but cancelled on Booking.com.
        { propertyId, unitId: d1!._id, guestName: 'Gone Guest', checkIn: day('2027-08-01'), checkOut: day('2027-08-02'), source: 'booking.com', status: 'Confirmed', otaReservationCode: '5000000009' },
    ]);

    const rows: BookingComRow[] = [
        r({ bookingNumber: '5000000001', guestName: 'New Guest', checkIn: '2027-05-01', checkOut: '2027-05-03', price: 120 }),
        r({ bookingNumber: '5000000002', status: 'cancelled', statusText: 'Canceled' }),
        r({ bookingNumber: '5000000003', checkIn: '2027-06-01', checkOut: '2027-06-02' }),
        r({ bookingNumber: '5000000004', guestName: 'Feed Guest', checkIn: '2027-07-01', checkOut: '2027-07-04', price: 300 }),
        r({ bookingNumber: '5000000005', guestName: 'Two Rooms', rooms: 2, checkIn: '2027-09-01', checkOut: '2027-09-03', price: 400 }),
        r({ bookingNumber: '5000000006', guestName: 'No Room Left', checkIn: '2027-09-02', checkOut: '2027-09-03' }),
        r({ bookingNumber: '5000000007', guestName: 'Villa Renter', roomName: 'ZZ Villa', checkIn: '2027-10-01', checkOut: '2027-10-04', price: 2340 }),
        r({ bookingNumber: '5000000008', checkIn: '2025-01-01', checkOut: '2025-01-02' }),
        r({ bookingNumber: '5000000009', status: 'cancelled', statusText: 'Canceled', checkIn: '2027-08-01', checkOut: '2027-08-02' }),
    ];
    const actions = (p: Awaited<ReturnType<typeof previewImport>>) => Object.fromEntries(p.rows.map((x) => [x.bookingNumber.slice(-1), x.action]));

    console.log('\n--- preview ---');
    let p = await previewImport(String(propertyId), 'booking.com', rows);
    check('an unknown room name has to be chosen first', actions(p)['1'], 'needs-room-type');
    check('an exact room type name needs no choosing', actions(p)['7'], 'add');
    check('nothing is saved by a preview', await Booking.countDocuments({ propertyId }), 3);

    p = await previewImport(String(propertyId), 'booking.com', rows, { 'Double Room with Lake View': 'ZZ Deluxe Room' });
    check('every row, once the room type is chosen', actions(p), {
        1: 'add', 2: 'cancelled', 3: 'exists', 4: 'fill-in', 5: 'add', 6: 'no-room', 7: 'add', 8: 'past', 9: 'cancelled-on-platform',
    });
    check('new one goes in the first free room', p.rows[0]!.rooms_planned, ['ZZ Deluxe Room 1']);
    check('two rooms get two rooms', p.rows[4]!.rooms_planned, ['ZZ Deluxe Room 1', 'ZZ Deluxe Room 2']);
    check('rows of the same import do not share a room', p.rows[5]!.message, 'Needs 1 ZZ Deluxe Room, 0 free for these dates');
    check('a villa sold whole needs all its rooms', p.rows[6]!.rooms_planned, ['ZZ Villa 1', 'ZZ Villa 2', 'ZZ Villa 3']);

    console.log('\n--- adding ---');
    const all = rows.map((x) => x.bookingNumber);
    const res = await commitImport(String(propertyId), 'booking.com', rows, { 'Double Room with Lake View': 'ZZ Deluxe Room' }, all, actor as never);
    check('added three reservations and filled in one', [res.added, res.filledIn], [3, 1]);
    const added = await Booking.findOne({ propertyId, otaReservationCode: '5000000001' }).lean<any>();
    check('the new booking is complete', [added.guestName, added.source, added.status, added.totalPrice, added.pricePerNight, added.guests, String(added.unitId)],
        ['New Guest', 'booking.com', 'Confirmed', 120, 60, 2, String(d1!._id)]);
    check('and says where it came from', /Imported from the Booking\.com reservation list/.test(added.notes), true);
    const pair = await Booking.find({ propertyId, otaReservationCode: '5000000005' }).lean<any[]>();
    check('two rooms: two bookings, one reservation, price shared', [pair.length, new Set(pair.map((x) => x.groupId)).size, pair.map((x) => x.totalPrice)], [2, 1, [200, 200]]);
    const fed = await Booking.findOne({ propertyId, icalUid: 'ical-x' }).lean<any>();
    check('the feed copy gets the guest and the number, not a twin', [fed.guestName, fed.otaReservationCode, fed.totalPrice, await Booking.countDocuments({ propertyId, checkIn: day('2027-07-01') })], ['Feed Guest', '5000000004', 300, 1]);
    const villa = await Booking.findOne({ propertyId, otaReservationCode: '5000000007', wholeUnitOf: null }).lean<any>();
    check('the villa renter is in Villa 1', String(villa.unitId), String(v1!._id));
    check('and the other villa rooms are blocked', await Booking.countDocuments({ wholeUnitOf: villa._id, status: 'Confirmed' }), 2);
    check('the cancelled-on-platform one is left for a person', (await Booking.findOne({ propertyId, otaReservationCode: '5000000009' }).lean<any>()).status, 'Confirmed');

    console.log('\n--- doing it again ---');
    p = await previewImport(String(propertyId), 'booking.com', rows);
    check('the room name was remembered', p.roomNames.find((x) => x.name === 'Double Room with Lake View'), { name: 'Double Room with Lake View', unitType: 'ZZ Deluxe Room', remembered: true });
    check('everything added is now "already in Lemas"', [actions(p)['1'], actions(p)['4'], actions(p)['5'], actions(p)['7']], ['exists', 'exists', 'exists', 'exists']);
    const before = await Booking.countDocuments({ propertyId });
    const again = await commitImport(String(propertyId), 'booking.com', rows, {}, all, actor as never);
    check('a second upload adds nothing', [again.added, again.filledIn, await Booking.countDocuments({ propertyId })], [0, 0, before]);

    console.log('\n--- removed in Lemas with the bin button, still booked on Booking.com ---');
    // The bin button keeps the row, marked Cancelled.
    await Booking.updateMany({ propertyId, otaReservationCode: '5000000005' }, { $set: { status: 'Cancelled' } });
    p = await previewImport(String(propertyId), 'booking.com', rows);
    const back = p.rows.find((r) => r.bookingNumber === '5000000005')!;
    check('offered again, not "already in Lemas"', [back.action, /Cancelled in Lemas earlier/.test(back.message), back.rooms_planned.length], ['add', true, 2]);
    const readd = await commitImport(String(propertyId), 'booking.com', rows, {}, ['5000000005'], actor as never);
    check('added back: two live rooms, the cancelled ones kept as the record',
        [readd.added, await Booking.countDocuments({ propertyId, otaReservationCode: '5000000005', status: 'Confirmed' }), await Booking.countDocuments({ propertyId, otaReservationCode: '5000000005', status: 'Cancelled' })],
        [1, 2, 2]);
    p = await previewImport(String(propertyId), 'booking.com', rows);
    check('and the next upload sees it as there', actions(p)['5'], 'exists');

    console.log('\n--- then Booking.com sends it through the channel manager ---');
    // As if Lemas had pushed it up as a hold of its own meanwhile.
    const listing = (await NestizRoomType.findOne({ propertyId, unitTypeSlug: 'zz-deluxe-room' }).lean<any>()).nestizListingId;
    await Booking.updateOne({ _id: added._id }, { $set: { nestizBookingId: 'hold-1', nestizBookingIds: ['hold-1'], nestizListingId: listing } });
    const inbound = await processNestizBooking({
        id: 'bk-platform-1', platform: 'booking', listing_id: listing, status: 'confirmed',
        arrival: '2027-05-01', departure: '2027-05-03', guest: { name: 'New Guest', email: 'new@example.com' },
        amount: 120, ota_reservation_code: '5000000001', revision: 1,
    } as never, { mode: 'test', quiet: true });
    const linked = await Booking.findById(added._id).lean<any>();
    check('matched to the imported booking, not created again', [inbound.action, inbound.bookingId, await Booking.countDocuments({ propertyId, otaReservationCode: '5000000001' })], ['merged', String(added._id), 1]);
    check('it is now the platform\'s booking', [linked.nestizBookingId, linked.nestizListingId, linked.nestizBookingIds], ['bk-platform-1', undefined, undefined]);
    check('the email the PDF lacked is filled in', linked.guestEmail, 'new@example.com');
    check('Lemas\'s own hold is released', await NestizOutbox.countDocuments({ propertyId, kind: 'booking.cancel', 'payload.nestizBookingId': 'hold-1' }), 1);
} finally {
    await cleanup();
    await mongoose.disconnect();
}

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
})().catch((error) => { console.error(error); process.exit(1); });
