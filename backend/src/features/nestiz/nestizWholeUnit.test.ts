// Tests for room types sold whole (Victoria Hideout's villa: four bedrooms in
// Lemas, one "Deluxe Villa" on Booking.com). Run via `npm run test:nestiz`.
//
// The date arithmetic is tested on its own; the rest runs against the DEV
// database with a stand-in Nestiz client, because every rule is about which
// bookings exist.
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import Booking from '../bookings/Booking';
import Property from '../properties/property';
import Unit from '../properties/Unit';
import NestizRoomType from './NestizRoomType';
import NestizOutbox from './NestizOutbox';
import NestizOccupancyHold from './NestizOccupancyHold';
import { NestizError } from './nestizClient';
import { planOutbound } from './nestizOutbound';
import { findMergeCandidates, processNestizBooking } from './nestizInbound';
import {
    HOLD_REFERENCE_PREFIX, isOccupancyHold, occupancyRanges, planHolds, sameHold,
    syncCompanionsFor, syncCompanionsForType, syncOccupancyHolds,
} from './nestizWholeUnit';

dotenv.config();

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) { failures++; console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`); }
    else console.log(`ok   ${name}`);
};
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const stay = (a: string, b: string) => ({ checkIn: day(a), checkOut: day(b) });

console.log('--- which nights the villa has to be held ---');
const today = day('2027-03-01');
check('one booking, one hold', occupancyRanges([stay('2027-03-10', '2027-03-12')], [], today),
    [{ arrival: '2027-03-10', departure: '2027-03-12' }]);
check('two rooms on overlapping nights: one hold over both',
    occupancyRanges([stay('2027-03-10', '2027-03-13'), stay('2027-03-12', '2027-03-15')], [], today),
    [{ arrival: '2027-03-10', departure: '2027-03-15' }]);
check('back to back stays join up',
    occupancyRanges([stay('2027-03-10', '2027-03-12'), stay('2027-03-12', '2027-03-14')], [], today),
    [{ arrival: '2027-03-10', departure: '2027-03-14' }]);
check('a free night between them: two holds',
    occupancyRanges([stay('2027-03-10', '2027-03-12'), stay('2027-03-13', '2027-03-14')], [], today),
    [{ arrival: '2027-03-10', departure: '2027-03-12' }, { arrival: '2027-03-13', departure: '2027-03-14' }]);
check('nights a platform guest already has are not held again',
    occupancyRanges([stay('2027-03-10', '2027-03-15')], [stay('2027-03-12', '2027-03-13')], today),
    [{ arrival: '2027-03-10', departure: '2027-03-12' }, { arrival: '2027-03-13', departure: '2027-03-15' }]);
check('a stay already over is not held', occupancyRanges([stay('2027-02-10', '2027-02-12')], [], today), []);
check('a stay under way keeps its real arrival',
    occupancyRanges([stay('2027-02-27', '2027-03-03')], [], today),
    [{ arrival: '2027-02-27', departure: '2027-03-03' }]);
const long = occupancyRanges([stay('2027-03-10', '2027-07-01')], [], today);
check('more than 90 nights is cut into pieces of 90 at most', long.map((r) => r.arrival), ['2027-03-10', '2027-06-08']);
check('the pieces meet', long[0]!.departure, long[1]!.arrival);

check('a hold begun yesterday is the same as one begun today',
    sameHold({ arrival: '2027-02-27', departure: '2027-03-03' }, { arrival: '2027-03-01', departure: '2027-03-03' }, '2027-03-01'), true);
check('a different checkout is a different hold',
    sameHold({ arrival: '2027-03-10', departure: '2027-03-12' }, { arrival: '2027-03-10', departure: '2027-03-13' }, '2027-03-01'), false);

const plan = planHolds(
    [{ arrival: '2027-03-10', departure: '2027-03-12' }, { arrival: '2027-03-20', departure: '2027-03-22' }],
    [
        { id: 'a', arrival: '2027-03-10', departure: '2027-03-12' },
        { id: 'b', arrival: '2027-03-15', departure: '2027-03-16' },
        { id: 'old', arrival: '2027-02-01', departure: '2027-02-03' },
    ],
    '2027-03-01',
);
check('plan keeps the hold still needed', plan.keep.map((h) => h.id), ['a']);
check('plan makes the missing one', plan.create, [{ arrival: '2027-03-20', departure: '2027-03-22' }]);
check('plan releases the one no longer needed, never a past one', plan.cancel.map((h) => h.id), ['b']);

// ---------------------------------------------------------------------------

type Call = { op: 'create' | 'cancel'; body?: any; id?: string };
function fakeClient(opts: { refuse?: (body: any) => boolean } = {}) {
    const calls: Call[] = [];
    let n = 0;
    const client = {
        async createBooking(body: any) {
            if (opts.refuse?.(body)) throw new NestizError(409, 'not_available', 'sold', { date: body.arrival }, 'req');
            calls.push({ op: 'create', body });
            return { id: `bk-${++n}`, revision: 1 };
        },
        async cancelBooking(id: string) {
            calls.push({ op: 'cancel', id });
            return { id, status: 'cancelled' };
        },
    };
    return { client: client as any, calls };
}

(async () => {
await mongoose.connect(process.env.MONGO_URI!);
const dbName = mongoose.connection.db!.databaseName;
if (!dbName.endsWith('_dev')) {
    console.error(`REFUSING: "${dbName}" is not a _dev database`);
    process.exit(1);
}
console.log(`\n(database: ${dbName})`);

const propertyId = new mongoose.Types.ObjectId();
const listingVilla = `lst-whole-villa-${Date.now()}`;
const listingRoom = `lst-whole-room-${Date.now()}`;
const cleanup = async () => {
    await Property.deleteOne({ _id: propertyId });
    await Unit.deleteMany({ propertyId });
    await NestizRoomType.deleteMany({ propertyId });
    await Booking.deleteMany({ propertyId });
    await NestizOutbox.deleteMany({ propertyId });
    await NestizOccupancyHold.deleteMany({ propertyId });
};
await cleanup();

try {
    await Property.create({
        _id: propertyId, title: 'ZZ Whole Villa Test', location: 'Nowhere', units: 5,
        nestizEnabled: true, nestizType: 'guest_house', nestizCurrency: 'USD',
        nestizMode: 'test', nestizPropertyId: 'prop-whole-1',
    });
    // Created out of order on purpose: "Villa 1" must still be first.
    const [v3, v1, v2, v4, room] = await Unit.create([
        { propertyId, name: 'ZZ Villa 3', type: 'Deluxe Villa', status: 'Active' },
        { propertyId, name: 'ZZ Villa 1', type: 'Deluxe Villa', status: 'Active' },
        { propertyId, name: 'ZZ Villa 2', type: 'Deluxe Villa', status: 'Active' },
        { propertyId, name: 'ZZ Villa 4', type: 'Deluxe Villa', status: 'Active' },
        { propertyId, name: 'ZZ Room 1', type: 'Deluxe Room', status: 'Active' },
    ]);
    const [villaType] = await NestizRoomType.create([
        { propertyId, unitTypeSlug: 'deluxe-villa', unitTypeLabel: 'Deluxe Villa', externalId: `${propertyId}:deluxe-villa`, nestizListingId: listingVilla, nestizMode: 'test', units: 1, otaRateUSD: 780, soldWhole: true },
        { propertyId, unitTypeSlug: 'deluxe-room', unitTypeLabel: 'Deluxe Room', externalId: `${propertyId}:deluxe-room`, nestizListingId: listingRoom, nestizMode: 'test', units: 1, otaRateUSD: 200 },
    ]);
    const now = day('2027-03-01');
    const direct = (unit: any, a: string, b: string, over: Record<string, unknown> = {}) => Booking.create({
        propertyId, unitId: unit._id, checkIn: day(a), checkOut: day(b), guestName: 'Direct Guest', source: 'Direct', status: 'Confirmed', ...over,
    });

    console.log('\n--- direct bookings close the villa ---');
    const plan1 = await planOutbound({ _id: new mongoose.Types.ObjectId(), propertyId, unitId: v2!._id, checkIn: day('2027-03-10'), checkOut: day('2027-03-12'), source: 'Direct', status: 'Confirmed' } as any, 'test');
    check('a villa room is not sent on its own', plan1.send, false);
    const roomPlan = await planOutbound({ _id: new mongoose.Types.ObjectId(), propertyId, unitId: room!._id, checkIn: day('2027-03-10'), checkOut: day('2027-03-12'), source: 'Direct', status: 'Confirmed' } as any, 'test');
    check('an ordinary room still is', roomPlan.send, true);

    const a = await direct(v2, '2027-03-10', '2027-03-13');
    const b = await direct(v3, '2027-03-12', '2027-03-15');
    let fake = fakeClient();
    let r = await syncOccupancyHolds(fake.client, villaType!._id, now);
    check('two villa rooms on overlapping nights make ONE hold', fake.calls.map((c) => [c.op, c.body?.arrival, c.body?.departure]), [['create', '2027-03-10', '2027-03-15']]);
    check('the hold carries no guest', fake.calls[0]!.body.guest_name, 'Deluxe Villa in use (Lemas)');
    check('the hold is on the villa listing', fake.calls[0]!.body.listing_id, listingVilla);
    check('its reference marks it as a hold', String(fake.calls[0]!.body.reference).startsWith(HOLD_REFERENCE_PREFIX), true);
    check('stored with its Nestiz id', (await NestizOccupancyHold.find({ roomTypeId: villaType!._id }).lean()).map((h: any) => h.nestizBookingId), ['bk-1']);

    fake = fakeClient();
    r = await syncOccupancyHolds(fake.client, villaType!._id, now);
    check('running again changes nothing', [fake.calls.length, r.kept], [0, 1]);

    await Booking.updateOne({ _id: b._id }, { $set: { status: 'Cancelled' } });
    fake = fakeClient();
    await syncOccupancyHolds(fake.client, villaType!._id, now);
    check('one room cancelled: the hold shrinks to the other (released first, then made)',
        fake.calls.map((c) => [c.op, c.body?.departure ?? c.id]), [['cancel', 'bk-1'], ['create', '2027-03-13']]);

    await Booking.updateOne({ _id: a._id }, { $set: { status: 'Cancelled' } });
    fake = fakeClient();
    await syncOccupancyHolds(fake.client, villaType!._id, now);
    check('every room free: the villa reopens', fake.calls.map((c) => c.op), ['cancel']);
    check('no holds left', await NestizOccupancyHold.countDocuments({ roomTypeId: villaType!._id }), 0);

    console.log('\n--- a booking that was held the old way ---');
    const old = await direct(v4, '2027-04-01', '2027-04-03', { nestizBookingId: 'bk-old', nestizListingId: listingVilla });
    fake = fakeClient();
    r = await syncOccupancyHolds(fake.client, villaType!._id, now);
    check('its own hold is released and the shared one made', fake.calls.map((c) => c.op), ['cancel', 'create']);
    check('the old id was the one released', fake.calls[0]!.id, 'bk-old');
    check('the booking lets go of it', (await Booking.findById(old._id).lean<any>()).nestizBookingId, undefined);
    await Booking.updateOne({ _id: old._id }, { $set: { status: 'Cancelled' } });
    await syncOccupancyHolds(fakeClient().client, villaType!._id, now);

    console.log('\n--- a platform rents the whole villa ---');
    const main = await Booking.create({
        propertyId, unitId: v1!._id, checkIn: day('2027-05-01'), checkOut: day('2027-05-04'),
        guestName: 'Platform Guest', source: 'booking.com', status: 'Confirmed',
        nestizBookingId: 'bk-platform', otaReservationCode: '5551234', totalPrice: 2340,
    });
    let c = await syncCompanionsFor(main._id);
    check('the other three rooms are blocked', c.created, 3);
    const companions = await Booking.find({ wholeUnitOf: main._id }).lean<any[]>();
    check('on Villas 2, 3 and 4', companions.map((x) => String(x.unitId)).sort(), [v2, v3, v4].map((u) => String(u!._id)).sort());
    check('with no price', companions.every((x) => x.totalPrice === 0), true);
    check('listed as one reservation with the guest\'s room',
        new Set([(await Booking.findById(main._id).lean<any>()).groupId, ...companions.map((x) => x.groupId)]).size, 1);
    fake = fakeClient();
    await syncOccupancyHolds(fake.client, villaType!._id, now);
    check('no hold on top of a platform booking', fake.calls.length, 0);
    check('a companion is never mistaken for the platform reservation it belongs to',
        (await findMergeCandidates(propertyId, day('2027-05-01'), day('2027-05-04'))).length, 0);

    await Booking.updateOne({ _id: main._id }, { $set: { checkOut: day('2027-05-06') } });
    c = await syncCompanionsFor(main._id);
    check('the platform changes the dates: the blocks follow', [c.updated, (await Booking.find({ wholeUnitOf: main._id, status: 'Confirmed' }).lean<any[]>()).every((x) => x.checkOut.getTime() === day('2027-05-06').getTime())], [3, true]);

    await Booking.updateOne({ _id: main._id }, { $set: { status: 'Cancelled' } });
    c = await syncCompanionsFor(main._id);
    check('the platform cancels: the blocks go too', [c.cancelled, await Booking.countDocuments({ wholeUnitOf: main._id, status: 'Confirmed' })], [3, 0]);

    console.log('\n--- clashes ---');
    await direct(v3, '2027-06-01', '2027-06-03');
    const clash = await Booking.create({
        propertyId, unitId: v1!._id, checkIn: day('2027-06-02'), checkOut: day('2027-06-04'),
        guestName: 'Second Platform Guest', source: 'booking.com', status: 'Confirmed', nestizBookingId: 'bk-platform-2', otaReservationCode: '5559999',
    });
    c = await syncCompanionsFor(clash._id);
    check('a room already taken gets no block', [c.created, c.clashes], [2, 1]);
    check('and the platform booking is flagged', (await Booking.findById(clash._id).lean<any>()).needsAttention, true);

    await Booking.updateMany({ propertyId }, { $set: { status: 'Cancelled' } });
    await syncOccupancyHolds(fakeClient().client, villaType!._id, now);
    const late = await direct(v2, '2027-07-01', '2027-07-03');
    fake = fakeClient({ refuse: () => true });
    r = await syncOccupancyHolds(fake.client, villaType!._id, now);
    check('a platform sold the villa first: reported', r.conflicts, [{ arrival: '2027-07-01', departure: '2027-07-03' }]);
    check('and the direct booking is flagged', (await Booking.findById(late._id).lean<any>()).needsAttention, true);

    console.log('\n--- our holds coming back ---');
    check('recognised by reference', await isOccupancyHold('x', `${HOLD_REFERENCE_PREFIX}abc`), true);
    const echo = await processNestizBooking({
        id: 'bk-echo', platform: 'direct', listing_id: listingVilla, status: 'confirmed',
        arrival: '2027-08-01', departure: '2027-08-03', guest_name: 'Deluxe Villa in use (Lemas)',
        ota_reservation_code: `${HOLD_REFERENCE_PREFIX}whatever`, revision: 1,
    } as any, { mode: 'test', quiet: true });
    check('an echoed hold is not imported as a booking', [echo.action, await Booking.countDocuments({ propertyId, checkIn: day('2027-08-01') })], ['echo-ignored', 0]);

    const inbound = await processNestizBooking({
        id: 'bk-in-1', platform: 'booking', listing_id: listingVilla, status: 'confirmed',
        arrival: '2027-09-01', departure: '2027-09-03', guest: { name: 'Villa Renter' }, amount: 1560,
        ota_reservation_code: '5550001', revision: 1,
    } as any, { mode: 'test', quiet: true });
    const placed = await Booking.findById(inbound.bookingId).lean<any>();
    check('a platform villa booking goes in Villa 1', String(placed.unitId), String(v1!._id));
    check('and blocks the other three', await Booking.countDocuments({ wholeUnitOf: placed._id, status: 'Confirmed' }), 3);

    console.log('\n--- switching "sold whole" with platform bookings already in Lemas ---');
    await Booking.updateMany({ propertyId }, { $set: { status: 'Cancelled' } });
    await NestizRoomType.updateOne({ _id: villaType!._id }, { $set: { soldWhole: false } });
    const before = await Booking.create({
        propertyId, unitId: v1!._id, checkIn: day('2027-10-01'), checkOut: day('2027-10-03'),
        guestName: 'Imported Earlier', source: 'booking.com', status: 'Confirmed', otaReservationCode: '5550002',
    });
    await syncCompanionsFor(before._id);
    check('not sold whole: only its own room', await Booking.countDocuments({ wholeUnitOf: before._id, status: 'Confirmed' }), 0);
    await NestizRoomType.updateOne({ _id: villaType!._id }, { $set: { soldWhole: true } });
    let swept = await syncCompanionsForType(propertyId, 'deluxe-villa', now);
    check('switched on: the booking already there blocks the other three', [swept.bookings, swept.created], [1, 3]);
    swept = await syncCompanionsForType(propertyId, 'deluxe-villa', now);
    check('running again adds nothing', swept.created, 0);
    await NestizRoomType.updateOne({ _id: villaType!._id }, { $set: { soldWhole: false } });
    swept = await syncCompanionsForType(propertyId, 'deluxe-villa', now);
    check('switched off: the blocks are released', [swept.cancelled, await Booking.countDocuments({ wholeUnitOf: before._id, status: 'Confirmed' })], [3, 0]);
} finally {
    await cleanup();
    await mongoose.disconnect();
}

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
})().catch(async (error) => {
    console.error(error);
    process.exit(1);
});
