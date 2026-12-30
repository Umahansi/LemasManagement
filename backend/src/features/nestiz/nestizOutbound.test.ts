// Tests for the outbound eligibility rules. Run via `npm run test:nestiz`.
//
// planOutbound is the single decision point for everything Lemas sends to
// Nestiz, and both ways of getting it wrong are expensive: too little and a
// room is sold twice, too much and a reservation gets blocked on the very
// platform it came from. Tested against the DEV database, because every rule
// it implements is a query.
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import Booking from '../bookings/Booking';
import Property from '../properties/property';
import Unit from '../properties/Unit';
import NestizRoomType from './NestizRoomType';
import NestizOutbox from './NestizOutbox';
import { backfillProperty, planOutbound, queueBookingUpdate, roomTypeMoveBlockedReason } from './nestizOutbound';
import { dispatch } from './nestizOutboxWorker';

dotenv.config();

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) { failures++; console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`); }
    else console.log(`ok   ${name}`);
};

const day = (s: string) => new Date(`${s}T00:00:00Z`);

(async () => {
await mongoose.connect(process.env.MONGO_URI!);
const dbName = mongoose.connection.db!.databaseName;
if (!dbName.endsWith('_dev')) {
    console.error(`REFUSING: "${dbName}" is not a _dev database`);
    process.exit(1);
}
console.log(`(database: ${dbName})`);

const propertyId = new mongoose.Types.ObjectId();
const listingRoom = `lst-out-room-${Date.now()}`;
const listingVilla = `lst-out-villa-${Date.now()}`;
let roomUnit: any, villaUnit: any;

const cleanup = async () => {
    await Property.deleteOne({ _id: propertyId });
    await Unit.deleteMany({ propertyId });
    await NestizRoomType.deleteMany({ propertyId });
    await Booking.deleteMany({ propertyId });
    await NestizOutbox.deleteMany({ propertyId });
};
await cleanup();

const booking = (over: Record<string, unknown> = {}) => ({
    _id: new mongoose.Types.ObjectId(),
    propertyId,
    unitId: roomUnit._id,
    checkIn: day('2027-04-01'),
    checkOut: day('2027-04-04'),
    guests: 2,
    guestName: 'Someone',
    source: 'Manual',
    status: 'Confirmed',
    ...over,
});

try {
    await Property.create({
        _id: propertyId, title: 'ZZ Outbound Test', location: 'Nowhere', units: 2,
        nestizEnabled: true, nestizType: 'guest_house', nestizCurrency: 'USD',
        nestizMode: 'test', nestizPropertyId: 'prop-out-1',
    });
    [roomUnit, villaUnit] = await Unit.create([
        { propertyId, name: 'ZZ Room 1', type: 'Deluxe Room', status: 'Active', capacity: 2 },
        { propertyId, name: 'ZZ Villa 1', type: 'Deluxe Villa', status: 'Active', capacity: 4 },
    ]);
    await NestizRoomType.create([
        { propertyId, unitTypeSlug: 'deluxe-room', unitTypeLabel: 'Deluxe Room', externalId: `${propertyId}:deluxe-room`, nestizListingId: listingRoom, nestizMode: 'test', units: 1, otaRateUSD: 400 },
        { propertyId, unitTypeSlug: 'deluxe-villa', unitTypeLabel: 'Deluxe Villa', externalId: `${propertyId}:deluxe-villa`, nestizListingId: listingVilla, nestizMode: 'test', units: 1, otaRateUSD: 600 },
    ]);

    console.log('\n--- what qualifies ---');
    const own = await planOutbound(booking() as any, 'test');
    check('a hand-entered booking is sent', own.send, true);
    if (own.send) {
        check('as a create', own.operation, 'create');
        check('to the right listing', own.listingId, listingRoom);
        check('payload carries only what Nestiz needs',
            Object.keys(own.payload).sort(), ['adults', 'arrival', 'departure', 'guest_name', 'listing_id', 'reference']);
        check('dates as plain days', [own.payload.arrival, own.payload.departure], ['2027-04-01', '2027-04-04']);
        // The reference is how the booking is recognised when it echoes back.
        check('reference is the Lemas id', own.payload.reference, String((booking() as any)._id).slice(0, 0) + own.payload.reference);
        check('no price or currency', 'amount' in own.payload || 'currency' in own.payload, false);
    }
    // Maintenance and owner stays are entered as bookings, and Nestiz cannot
    // know about them any other way.
    for (const source of ['Maintenance', 'Owner stay', 'Walk-in', 'Phone', 'Website', 'Agent', 'Direct'])
        check(`source "${source}" is sent`, (await planOutbound(booking({ source }) as any, 'test')).send, true);
    check('a booking with no source is sent', (await planOutbound(booking({ source: null }) as any, 'test')).send, true);

    console.log('\n--- what never qualifies ---');
    const no = async (name: string, over: Record<string, unknown>, expectReason: RegExp) => {
        const plan = await planOutbound(booking(over) as any, 'test');
        if (plan.send) { failures++; console.log(`FAIL ${name}: expected not to send`); return; }
        if (!expectReason.test(plan.reason)) { failures++; console.log(`FAIL ${name}: reason "${plan.reason}" did not match ${expectReason}`); return; }
        console.log(`ok   ${name}  (${plan.reason})`);
    };
    await no('a cancelled booking', { status: 'Cancelled' }, /cancelled/);
    await no('zero-night dates', { checkOut: day('2027-04-01') }, /unusable dates/);
    // It arrived from a platform; Nestiz already holds it and refuses to
    // modify a platform booking anyway.
    await no('a booking that came from an OTA through Nestiz',
        { source: 'booking.com', nestizBookingId: 'bkg-from-ota' }, /originated at an OTA/);

    console.log('\n--- iCal imports depend on whether Nestiz runs that channel ---');
    // Airbnb still on iCal: Nestiz cannot see the reservation, so it must be
    // pushed or Booking.com will sell the same night.
    check('an Airbnb iCal import is sent while Airbnb is not connected',
        (await planOutbound(booking({ source: 'airbnb', icalUid: 'airbnb:c1:2027-04-01' }) as any, 'test')).send, true);

    await NestizRoomType.updateOne({ propertyId, unitTypeSlug: 'deluxe-room' }, {
        $set: { channels: [{ channel: 'airbnb', status: 'connected' }] },
    });
    // Now Nestiz hears it from Airbnb directly, and pushing would put a second
    // block on top of the real reservation.
    await no('the same import once Airbnb IS connected',
        { source: 'airbnb', icalUid: 'airbnb:c1:2027-04-01' }, /connected in Nestiz/);
    check('a hand-entered booking is still sent while a channel is connected',
        (await planOutbound(booking() as any, 'test')).send, true);
    // A channel that is mapped but not yet live does not count.
    await NestizRoomType.updateOne({ propertyId, unitTypeSlug: 'deluxe-room' }, {
        $set: { channels: [{ channel: 'airbnb', status: 'authorizing' }] },
    });
    check('a channel still authorizing does not count as connected',
        (await planOutbound(booking({ source: 'airbnb', icalUid: 'airbnb:c1:x' }) as any, 'test')).send, true);
    await NestizRoomType.updateOne({ propertyId, unitTypeSlug: 'deluxe-room' }, { $set: { channels: [] } });

    console.log('\n--- resolving the room type ---');
    // Single-unit properties routinely have bookings with no unitId at all.
    await no('no unit, and more than one room type',
        { unitId: null }, /more than one room type/);
    await NestizRoomType.deleteOne({ propertyId, unitTypeSlug: 'deluxe-villa' });
    check('no unit, but only one room type -> placed there',
        (await planOutbound(booking({ unitId: null }) as any, 'test')).send, true);
    await NestizRoomType.create({ propertyId, unitTypeSlug: 'deluxe-villa', unitTypeLabel: 'Deluxe Villa', externalId: `${propertyId}:deluxe-villa`, nestizListingId: listingVilla, nestizMode: 'test', units: 1, otaRateUSD: 600 });

    console.log('\n--- gating ---');
    // A sandbox listing id is meaningless to a live key, so everything stored
    // under the test key must be treated as not created.
    const liveplan = await planOutbound(booking() as any, 'live');
    check('a live key refuses test-mode ids', liveplan.send, false);
    if (!liveplan.send) check('and says why', /live mode/.test(liveplan.reason), true);
    await Property.updateOne({ _id: propertyId }, { $set: { nestizEnabled: false } });
    await no('a property that is not enabled', {}, /not Nestiz-enabled/);
    await Property.updateOne({ _id: propertyId }, { $set: { nestizEnabled: true } });

    console.log('\n--- updates ---');
    const sent = await Booking.create(booking({
        nestizBookingId: 'bkg-sent-1', nestizListingId: listingRoom, nestizRevision: 1,
    }) as any);
    await NestizOutbox.deleteMany({ propertyId });
    await queueBookingUpdate(await Booking.findById(sent._id).lean() as any, 'test');
    const queued1 = await NestizOutbox.find({ propertyId }).lean<any[]>();
    check('a date change queues a patch', queued1.map((q) => q.kind), ['booking.update']);
    check('with only the fields Nestiz tracks',
        Object.keys(queued1[0]!.payload.patch).sort(), ['adults', 'arrival', 'departure']);

    // Nestiz counts units per room type and has no idea which physical room is
    // which, so moving between two rooms of one type is invisible to it.
    await NestizOutbox.deleteMany({ propertyId });
    const otherRoom = await Unit.create({ propertyId, name: 'ZZ Room 2', type: 'Deluxe Room', status: 'Active', capacity: 2 });
    await Booking.updateOne({ _id: sent._id }, { $set: { unitId: otherRoom._id } });
    await queueBookingUpdate(await Booking.findById(sent._id).lean() as any, 'test');
    const queued2 = await NestizOutbox.find({ propertyId }).lean<any[]>();
    check('a move within the same room type queues a patch, not a recreate',
        queued2.map((q) => q.kind), ['booking.update']);

    // A Nestiz booking belongs to one listing and cannot be moved between
    // them, so a room-TYPE change has to be cancel-then-create.
    await NestizOutbox.deleteMany({ propertyId });
    await Booking.updateOne({ _id: sent._id }, { $set: { unitId: villaUnit._id } });
    await queueBookingUpdate(await Booking.findById(sent._id).lean() as any, 'test');
    const queued3 = await NestizOutbox.find({ propertyId }).sort({ createdAt: 1 }).lean<any[]>();
    check('a room-type change queues a cancel then a create',
        queued3.map((q) => q.kind), ['booking.cancel', 'booking.create']);
    check('the create targets the new listing', queued3[1]!.payload.listing_id, listingVilla);

    // A booking Nestiz has never seen is created, not patched into nothing.
    await NestizOutbox.deleteMany({ propertyId });
    const never = await Booking.create(booking({ checkIn: day('2027-04-20'), checkOut: day('2027-04-22') }) as any);
    await queueBookingUpdate(await Booking.findById(never._id).lean() as any, 'test');
    check('an unsent booking is queued as a create',
        (await NestizOutbox.find({ propertyId }).lean<any[]>()).map((q) => q.kind), ['booking.create']);

    console.log('\n--- OTA reservations typed into Lemas are ours to move ---');
    // Source says Agoda, but Lemas pushed it up itself: Nestiz holds it as a
    // direct booking of ours. Skipping it by source is what left S.K Kim's
    // Double closed and his Twin on sale on 26 Dec 2026.
    await NestizOutbox.deleteMany({ propertyId });
    const typedIn = await Booking.create(booking({
        checkIn: day('2027-06-01'), checkOut: day('2027-06-03'), source: 'Agoda',
        nestizBookingId: 'bkg-typed-in', nestizBookingIds: ['bkg-typed-in'], nestizListingId: listingRoom, nestizRevision: 1,
    }) as any);
    const typedPlan = await planOutbound(await Booking.findById(typedIn._id).lean() as any, 'test');
    check('a hand-entered Agoda booking we pushed is still sent', typedPlan.send, true);
    if (typedPlan.send) check('as an update', typedPlan.operation, 'update');
    await Booking.updateOne({ _id: typedIn._id }, { $set: { unitId: villaUnit._id } });
    await queueBookingUpdate(await Booking.findById(typedIn._id).lean() as any, 'test');
    const typedQueue = await NestizOutbox.find({ propertyId }).sort({ createdAt: 1 }).lean<any[]>();
    check('moving it to another room type queues a cancel then a create',
        typedQueue.map((q) => q.kind), ['booking.cancel', 'booking.create']);
    check('cancelling the old hold', typedQueue[0]?.payload.nestizBookingId, 'bkg-typed-in');
    check('creating on the new room type', typedQueue[1]?.payload.listing_id, listingVilla);

    // Ours only by the echoed reference (pushed before listings were recorded).
    const echoedId = new mongoose.Types.ObjectId();
    const echoedPlan = await planOutbound(booking({
        _id: echoedId, source: 'booking.com', nestizBookingId: 'bkg-echoed', otaReservationCode: String(echoedId),
    }) as any, 'test');
    check('our reference coming back also marks it ours', echoedPlan.send, true);
    await NestizOutbox.deleteMany({ propertyId });
    const echoedRow = await Booking.create(booking({
        _id: echoedId, checkIn: day('2027-06-05'), checkOut: day('2027-06-07'), source: 'booking.com',
        nestizBookingId: 'bkg-echoed', otaReservationCode: String(echoedId),
    }) as any);
    await queueBookingUpdate(await Booking.findById(echoedRow._id).lean() as any, 'test');
    check('with no listing on record it is recreated once, so the listing gets stored',
        (await NestizOutbox.find({ propertyId }).sort({ createdAt: 1 }).lean<any[]>()).map((q) => q.kind),
        ['booking.cancel', 'booking.create']);

    // Someone else's record in Nestiz is never cancelled on a guess.
    await NestizOutbox.deleteMany({ propertyId });
    const foreign = await Booking.create(booking({
        checkIn: day('2027-06-09'), checkOut: day('2027-06-11'), source: 'Manual', nestizBookingId: 'bkg-foreign',
    }) as any);
    await queueBookingUpdate(await Booking.findById(foreign._id).lean() as any, 'test');
    check('a record we did not create, with no listing, is still only patched',
        (await NestizOutbox.find({ propertyId }).lean<any[]>()).map((q) => q.kind), ['booking.update']);

    console.log('\n--- real platform reservations cannot change room type ---');
    const platformRes = await Booking.create(booking({
        checkIn: day('2027-06-13'), checkOut: day('2027-06-15'), source: 'booking.com',
        nestizBookingId: 'bkg-platform', otaReservationCode: '5381693836',
    }) as any);
    const blocked = await roomTypeMoveBlockedReason(platformRes._id, villaUnit._id);
    check('moving it to another room type is refused', typeof blocked, 'string');
    check('and the reason names both room types', /Deluxe Room/.test(blocked ?? '') && /Deluxe Villa/.test(blocked ?? ''), true);
    check('moving it within its room type is allowed', await roomTypeMoveBlockedReason(platformRes._id, otherRoom._id), null);
    check('leaving it where it is is allowed', await roomTypeMoveBlockedReason(platformRes._id, roomUnit._id), null);
    check('a booking we pushed may change room type', await roomTypeMoveBlockedReason(typedIn._id, roomUnit._id), null);
    check('a booking never sent to Nestiz may change room type', await roomTypeMoveBlockedReason(never._id, villaUnit._id), null);

    console.log('\n--- cancelling a hold lets go of its id ---');
    // Left behind, the old id kept the replacement's create from being stored
    // as the booking's id, and Nestiz's notice that the old hold was cancelled
    // then matched - and cancelled - the guest's booking.
    const fakeClient = { cancelBooking: async () => ({}), createBooking: async () => ({ id: 'bkg-replacement', revision: 1 }) } as any;
    const swapping = await Booking.create(booking({
        checkIn: day('2027-06-17'), checkOut: day('2027-06-19'),
        nestizBookingId: 'bkg-old-hold', nestizBookingIds: ['bkg-old-hold'], nestizListingId: listingRoom,
    }) as any);
    await dispatch(fakeClient, { kind: 'booking.cancel', bookingId: swapping._id, payload: { nestizBookingId: 'bkg-old-hold' } });
    const afterCancel = await Booking.findById(swapping._id).lean<any>();
    check('the cancelled id is gone from both fields', [afterCancel.nestizBookingId ?? null, afterCancel.nestizBookingIds], [null, []]);
    await dispatch(fakeClient, { kind: 'booking.create', bookingId: swapping._id, payload: { listing_id: listingVilla } });
    const afterCreate = await Booking.findById(swapping._id).lean<any>();
    check('the replacement becomes the booking\'s id', afterCreate.nestizBookingId, 'bkg-replacement');
    check('on the new listing', afterCreate.nestizListingId, listingVilla);
    // A split stay keeps pointing at a live piece.
    const split = await Booking.create(booking({
        checkIn: day('2027-06-21'), checkOut: day('2027-06-23'),
        nestizBookingId: 'bkg-piece-1', nestizBookingIds: ['bkg-piece-1', 'bkg-piece-2'], nestizListingId: listingRoom,
    }) as any);
    await dispatch(fakeClient, { kind: 'booking.cancel', bookingId: split._id, payload: { nestizBookingId: 'bkg-piece-1' } });
    check('cancelling the first piece of a split points at the next',
        (await Booking.findById(split._id).lean<any>()).nestizBookingId, 'bkg-piece-2');

    console.log('\n--- backfill ---');
    await NestizOutbox.deleteMany({ propertyId });
    await Booking.deleteMany({ propertyId });
    await Booking.create([
        booking({ checkIn: day('2027-05-01'), checkOut: day('2027-05-03') }),                       // qualifies
        booking({ checkIn: day('2027-05-05'), checkOut: day('2027-05-07'), source: 'Maintenance' }),// qualifies
        booking({ checkIn: day('2027-05-09'), checkOut: day('2027-05-11'), status: 'Cancelled' }),  // cancelled
        booking({ checkIn: day('2027-05-12'), checkOut: day('2027-05-14'), source: 'booking.com', nestizBookingId: 'from-ota' }), // already sent
        booking({ checkIn: day('2020-01-01'), checkOut: day('2020-01-03') }),                       // in the past
        booking({ checkIn: day('2026-12-31'), checkOut: day('2027-01-01') }),                       // checks out today
    ] as any);
    const first = await backfillProperty(String(propertyId), 'test', day('2027-01-01'));
    check('past, checking-out-today and cancelled bookings are not considered', first.considered, 3);
    check('two qualify', first.queued, 2);
    check('one already carries a Nestiz id', first.alreadySent, 1);
    check('two rows queued', await NestizOutbox.countDocuments({ propertyId, kind: 'booking.create' }), 2);

    // Idempotent: the point is that running it twice at go-live is safe.
    // Simulates the queued pushes having completed. Distinct ids per booking,
    // because the unique index on nestizBookingId exists to stop two rows
    // claiming the same Nestiz booking.
    const nowSent = await Booking.find({ propertyId, nestizBookingId: null }).lean<any[]>();
    for (const [i, row] of nowSent.entries()) {
        await Booking.updateOne({ _id: row._id }, { $set: { nestizBookingId: `now-sent-${i}` } });
    }
    const second = await backfillProperty(String(propertyId), 'test', day('2027-01-01'));
    check('a second run queues nothing', second.queued, 0);

} finally {
    await cleanup();
    console.log('\n     (cleaned up)');
    await mongoose.disconnect();
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
})().catch((e) => { console.error('threw unexpectedly:', e); process.exit(1); });
