// Tests for inbound Nestiz bookings: webhook signature verification (pure)
// and the processing rules (against the DEV database).
//
// The processing half needs Mongo because every guard it implements is a query
// - "have we seen this id", "is there an iCal booking for these dates", "is a
// room free" - and mocking those would only test the mock.
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { createHmac } from 'crypto';
import Booking from '../bookings/Booking';
import Property from '../properties/property';
import Unit from '../properties/Unit';
import NestizRoomType from './NestizRoomType';
import NestizOutbox from './NestizOutbox';
import { parseSignatureHeader, verifySignature } from './nestizWebhook';
import { PLATFORM_TO_SOURCE, processNestizBooking, salesAmount } from './nestizInbound';

dotenv.config();

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) { failures++; console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`); }
    else console.log(`ok   ${name}`);
};

// ---------------------------------------------------------------------------
console.log('--- webhook signature ---');
const SECRET = 'whsec_test_secret_value';
const BODY = '{"id":"evt_1","type":"booking.created","data":{"id":"bkg_1"}}';
const NOW = new Date('2026-12-02T12:00:00Z');
const at = (date: Date) => Math.floor(date.getTime() / 1000);

const sign = (body: string, secret: string, t: number) =>
    createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');

const header = (body = BODY, secret = SECRET, t = at(NOW)) => `t=${t},v1=${sign(body, secret, t)}`;

check('header parsing', parseSignatureHeader('t=123,v1=abc'), { t: 123, v1: 'abc' });
check('header parsing tolerates spaces', parseSignatureHeader(' t=123 , v1=abc '), { t: 123, v1: 'abc' });
check('header parsing of junk', parseSignatureHeader('nonsense'), {});

check('a valid signature passes', verifySignature(BODY, header(), SECRET, NOW).ok, true);
// The signed string is "<t>.<raw body>" - one byte different anywhere in the
// body and the digest must not match.
check('a tampered body fails',
    verifySignature(BODY.replace('bkg_1', 'bkg_2'), header(), SECRET, NOW), { ok: false, reason: 'signature does not match' });
check('a different secret fails',
    verifySignature(BODY, header(BODY, 'whsec_wrong'), SECRET, NOW), { ok: false, reason: 'signature does not match' });
check('whitespace change in the body fails (raw bytes matter)',
    verifySignature(`${BODY} `, header(), SECRET, NOW).ok, false);
// Buffers are what Express hands us with express.raw().
check('a Buffer body verifies the same as a string',
    verifySignature(Buffer.from(BODY, 'utf8'), header(), SECRET, NOW).ok, true);

const sixMinutesAgo = at(new Date(NOW.getTime() - 6 * 60_000));
check('a correctly signed but stale request is refused',
    verifySignature(BODY, header(BODY, SECRET, sixMinutesAgo), SECRET, NOW).ok, false);
check('4 minutes old is still accepted',
    verifySignature(BODY, header(BODY, SECRET, at(new Date(NOW.getTime() - 4 * 60_000))), SECRET, NOW).ok, true);
check('a future timestamp is refused',
    verifySignature(BODY, header(BODY, SECRET, at(new Date(NOW.getTime() + 10 * 60_000))), SECRET, NOW), { ok: false, reason: 'timestamp is in the future' });
check('a missing header is refused', verifySignature(BODY, undefined, SECRET, NOW).ok, false);
check('a missing v1 is refused', verifySignature(BODY, `t=${at(NOW)}`, SECRET, NOW).ok, false);
check('no configured secret is refused',
    verifySignature(BODY, header(), '', NOW), { ok: false, reason: 'NESTIZ_WEBHOOK_SECRET is not set' });
// timingSafeEqual throws on unequal lengths, so a truncated v1 must be handled
// rather than crashing the handler.
check('a truncated signature does not throw',
    verifySignature(BODY, `t=${at(NOW)},v1=abc`, SECRET, NOW), { ok: false, reason: 'signature does not match' });

console.log('\n--- platform to source mapping ---');
check('booking -> booking.com', PLATFORM_TO_SOURCE['booking'], 'booking.com');
check('airbnb', PLATFORM_TO_SOURCE['airbnb'], 'airbnb');
check('expedia', PLATFORM_TO_SOURCE['expedia'], 'expedia');
check('agoda', PLATFORM_TO_SOURCE['agoda'], 'agoda');

console.log('\n--- the sale, commission included ---');
// Agoda and Airbnb put the host payout in `amount`; guest_total is the sale everywhere.
check('guest total wins over a payout amount', salesAmount({ amount: 400, totals: { guest_total: 470, host_payout: 400 } }), 470);
check('Booking.com: guest total, not the payout in amount', salesAmount({ amount: 425, totals: { guest_total: 500, host_payout: 425 } }), 500);
check('no totals: amount', salesAmount({ amount: 500 }), 500);
check('totals not worked out (null): amount', salesAmount({ amount: 500, totals: { guest_total: null, host_payout: null } }), 500);
check('nothing at all', salesAmount({}), undefined);

// ---------------------------------------------------------------------------
(async () => {
console.log('\n--- processing, against the dev database ---');
await mongoose.connect(process.env.MONGO_URI!);
const dbName = mongoose.connection.db!.databaseName;
if (!dbName.endsWith('_dev')) {
    console.error(`\nREFUSING: connected to "${dbName}", which is not a _dev database`);
    process.exit(1);
}
console.log(`     (database: ${dbName})`);

const propertyId = new mongoose.Types.ObjectId();
const listingId = `lst-test-${Date.now()}`;
const day = (s: string) => new Date(`${s}T00:00:00Z`);

const cleanup = async () => {
    await Property.deleteOne({ _id: propertyId });
    await Unit.deleteMany({ propertyId });
    await NestizRoomType.deleteMany({ propertyId });
    await Booking.deleteMany({ propertyId });
    await NestizOutbox.deleteMany({ propertyId });
};
await cleanup();

const payload = (over: Record<string, unknown> = {}) => ({
    id: `bkg-${Math.random().toString(36).slice(2)}`,
    platform: 'booking', listing_id: listingId, status: 'confirmed',
    arrival: '2027-05-01', departure: '2027-05-04', revision: 1,
    guest: { name: 'Test Guest', email: 't@example.com', phone: '+94700000000', country: 'LK' },
    adults: 2, amount: 500, currency: 'USD',
    ...over,
});

try {
    await Property.create({
        _id: propertyId, title: 'ZZ Inbound Test', location: 'Nowhere', units: 2,
        nestizEnabled: true, nestizType: 'guest_house', nestizCurrency: 'USD', nestizMode: 'test',
    });
    await Unit.create([
        { propertyId, name: 'ZZ R1', type: 'Deluxe Room', status: 'Active', capacity: 2 },
        { propertyId, name: 'ZZ R2', type: 'Deluxe Room', status: 'Active', capacity: 2 },
    ]);
    await NestizRoomType.create({
        propertyId, unitTypeSlug: 'deluxe-room', unitTypeLabel: 'Deluxe Room',
        externalId: `${propertyId}:deluxe-room`, nestizListingId: listingId,
        nestizMode: 'test', units: 2, otaRateUSD: 400,
    });

    console.log('\n  create');
    const p1 = payload();
    const r1 = await processNestizBooking(p1, { mode: 'test', quiet: true });
    check('created', r1.action, 'created');
    const b1 = await Booking.findById(r1.bookingId).lean<any>();
    check('source mapped', b1.source, 'booking.com');
    check('guest details carried', [b1.guestName, b1.guestEmail, b1.guestPhone, b1.guestCountry],
        ['Test Guest', 't@example.com', '+94700000000', 'LK']);
    check('currency USD', b1.currency, 'USD');
    check('amountUSD set', b1.amountUSD, 500);
    // Lemas has no exchange rate anywhere; inventing one would put a made-up
    // number into the income reports.
    check('amountLKR untouched', b1.amountLKR ?? null, null);
    check('a unit was assigned', Boolean(b1.unitId), true);
    check('revision stored', b1.nestizRevision, 1);

    console.log('\n  an Agoda booking is recorded at the sale, not the payout');
    const rAgoda = await processNestizBooking(
        payload({ platform: 'agoda', arrival: '2027-06-10', departure: '2027-06-12', amount: 400, totals: { guest_total: 470, host_payout: 400 } }),
        { mode: 'test', quiet: true },
    );
    const bAgoda = await Booking.findById(rAgoda.bookingId).lean<any>();
    check('total price is the guest total', [bAgoda.totalPrice, bAgoda.amountUSD, bAgoda.pricePerNight], [470, 470, 235]);
    await Booking.deleteOne({ _id: rAgoda.bookingId });
    // Nothing inbound may ever queue an outbound push, or the two sides would
    // bounce the same stay between them forever.
    check('nothing was queued to push back', await NestizOutbox.countDocuments({ propertyId }), 0);

    console.log('\n  idempotency and revisions');
    check('the same payload again is stale', (await processNestizBooking(p1, { mode: 'test', quiet: true })).action, 'stale-ignored');
    check('still one booking', await Booking.countDocuments({ nestizBookingId: p1.id }), 1);
    check('a lower revision is ignored',
        (await processNestizBooking({ ...p1, revision: 0, arrival: '2027-06-01' }, { mode: 'test', quiet: true })).action, 'stale-ignored');
    const unmoved = await Booking.findById(r1.bookingId).lean<any>();
    check('and the dates did not move', unmoved.checkIn.toISOString().slice(0, 10), '2027-05-01');

    const r2 = await processNestizBooking({ ...p1, revision: 2, arrival: '2027-05-02', departure: '2027-05-05', adults: 3 }, { mode: 'test', quiet: true });
    check('a higher revision applies', r2.action, 'updated');
    const b2 = await Booking.findById(r1.bookingId).lean<any>();
    check('dates moved', [b2.checkIn.toISOString().slice(0, 10), b2.checkOut.toISOString().slice(0, 10)], ['2027-05-02', '2027-05-05']);
    check('guests updated', b2.guests, 3);
    check('revision updated', b2.nestizRevision, 2);

    console.log('\n  cancellation');
    const r3 = await processNestizBooking({ ...p1, revision: 3, status: 'cancelled' }, { mode: 'test', quiet: true });
    check('cancelled', r3.action, 'cancelled');
    const b3 = await Booking.findById(r1.bookingId).lean<any>();
    check('status', String(b3.status).toLowerCase(), 'cancelled');
    check('cancelledAt set', Boolean(b3.cancelledAt), true);
    check('a cancellation for an unknown booking is a no-op',
        (await processNestizBooking(payload({ status: 'cancelled' }), { mode: 'test', quiet: true })).action, 'stale-ignored');

    console.log('\n  the go-live merge');
    // Exactly what icalSync.ts leaves: dates, a source, no guest, no price.
    const ical = await Booking.create({
        propertyId, unitId: (await Unit.findOne({ propertyId }))!._id,
        guestName: 'Booking.com Guest', checkIn: day('2027-07-01'), checkOut: day('2027-07-04'),
        source: 'booking.com', status: 'Confirmed', icalUid: 'ical-merge-1',
    });
    const merged = await processNestizBooking(
        payload({ arrival: '2027-07-01', departure: '2027-07-04', guest: { name: 'Real Name', email: 'real@example.com' }, amount: 777, ota_reservation_code: 'BDC-1' }),
        { mode: 'test', quiet: true });
    check('merged, not created', merged.action, 'merged');
    check('into the existing row', merged.bookingId, String(ical._id));
    check('one booking for those dates', await Booking.countDocuments({ propertyId, checkIn: day('2027-07-01') }), 1);
    const m = await Booking.findById(ical._id).lean<any>();
    check('guest name filled in', m.guestName, 'Real Name');
    check('amount filled in', m.amountUSD, 777);
    // Left in place deliberately: it records where the booking came from, and
    // clearing it would make the iCal cleanup pass treat the row as foreign.
    check('icalUid preserved', m.icalUid, 'ical-merge-1');

    console.log('\n  merge safety');
    // A row already carrying a Nestiz id is not a candidate, so a genuinely
    // different reservation for the same dates is created rather than
    // swallowed into the first one.
    const second = await processNestizBooking(
        payload({ arrival: '2027-07-01', departure: '2027-07-04', ota_reservation_code: 'BDC-2' }),
        { mode: 'test', quiet: true });
    check('a second OTA booking for the same dates is created, not merged', second.action, 'created');

    // Merging an OTA reservation into a walk-in that staff typed would attach
    // a stranger's details to their booking.
    await Booking.create({
        propertyId, guestName: 'Walk-in', checkIn: day('2027-07-20'), checkOut: day('2027-07-22'),
        source: 'Manual', status: 'Confirmed',
    });
    check('a Manual booking is never a merge candidate',
        (await processNestizBooking(payload({ arrival: '2027-07-20', departure: '2027-07-22' }), { mode: 'test', quiet: true })).action, 'created');

    // A cancelled iCal row is not a candidate either.
    await Booking.create({
        propertyId, guestName: 'Booking.com Guest', checkIn: day('2027-07-25'), checkOut: day('2027-07-27'),
        source: 'booking.com', status: 'Cancelled', icalUid: 'ical-cancelled',
    });
    check('a cancelled booking is never a merge candidate',
        (await processNestizBooking(payload({ arrival: '2027-07-25', departure: '2027-07-27' }), { mode: 'test', quiet: true })).action, 'created');

    console.log('\n  ambiguous merge is reported, never guessed');
    await Booking.create([
        { propertyId, guestName: 'A', checkIn: day('2027-08-01'), checkOut: day('2027-08-03'), source: 'booking.com', status: 'Confirmed', icalUid: 'amb-1' },
        { propertyId, guestName: 'B', checkIn: day('2027-08-01'), checkOut: day('2027-08-03'), source: 'airbnb', status: 'Confirmed', icalUid: 'amb-2' },
    ]);
    const amb = await processNestizBooking(payload({ id: 'bkg-amb', arrival: '2027-08-01', departure: '2027-08-03' }), { mode: 'test', quiet: true });
    check('reported for review', amb.action, 'needs-review');
    check('nothing created', await Booking.countDocuments({ nestizBookingId: 'bkg-amb' }), 0);

    console.log('\n  echo protection');
    const ours = await Booking.create({
        propertyId, guestName: 'Our Walk-in', checkIn: day('2027-09-01'), checkOut: day('2027-09-03'),
        source: 'Manual', status: 'Confirmed',
    });
    const echo = await processNestizBooking({
        id: 'bkg-echo', platform: 'direct', listing_id: listingId, status: 'confirmed',
        arrival: '2027-09-01', departure: '2027-09-03', revision: 1,
        ota_reservation_code: String(ours._id),
    }, { mode: 'test', quiet: true });
    check('recognised as ours', echo.action, 'echo-ignored');
    check('linked to the original', echo.bookingId, String(ours._id));
    const afterEcho = await Booking.findById(ours._id).lean<any>();
    check('nestiz id attached', afterEcho.nestizBookingId, 'bkg-echo');
    check('source not rewritten to an OTA', afterEcho.source, 'Manual');
    check('no second booking', await Booking.countDocuments({ propertyId, checkIn: day('2027-09-01') }), 1);

    console.log('\n  our own holds being cancelled never cancel the guest');
    // A room-type move cancels the old hold and creates a new one. Nestiz then
    // reports the old hold cancelled, carrying our id as its reference - which
    // used to cancel the guest who had merely changed room.
    const moved = await Booking.create({
        propertyId, guestName: 'Moved Guest', checkIn: day('2027-09-10'), checkOut: day('2027-09-12'),
        source: 'Agoda', status: 'Confirmed',
        nestizBookingId: 'bkg-move-new', nestizBookingIds: ['bkg-move-new'], nestizListingId: listingId, nestizRevision: 1,
    });
    const oldHold = await processNestizBooking({
        id: 'bkg-move-old', platform: 'direct', listing_id: listingId, status: 'cancelled',
        arrival: '2027-09-10', departure: '2027-09-12', revision: 2, ota_reservation_code: String(moved._id),
    }, { mode: 'test', quiet: true });
    check('the old hold cancelling is ignored', oldHold.action, 'echo-ignored');
    const afterOld = await Booking.findById(moved._id).lean<any>();
    check('the guest is still confirmed', afterOld.status, 'Confirmed');
    check('and still points at the new hold', afterOld.nestizBookingId, 'bkg-move-new');

    // The notice can beat the outbox's own bookkeeping, so the booking still
    // points at the hold Lemas has just cancelled.
    const racing = await Booking.create({
        propertyId, guestName: 'Racing Guest', checkIn: day('2027-09-14'), checkOut: day('2027-09-16'),
        source: 'Booking.com', status: 'Confirmed',
        nestizBookingId: 'bkg-race', nestizBookingIds: ['bkg-race'], nestizListingId: listingId, nestizRevision: 1,
    });
    await NestizOutbox.create({
        kind: 'booking.cancel', idempotencyKey: `k-${Date.now()}`, payload: { nestizBookingId: 'bkg-race' },
        bookingId: racing._id, propertyId,
    });
    const race = await processNestizBooking({
        id: 'bkg-race', platform: 'direct', listing_id: listingId, status: 'cancelled',
        arrival: '2027-09-14', departure: '2027-09-16', revision: 2, ota_reservation_code: String(racing._id),
    }, { mode: 'test', quiet: true });
    check('our own cancel is not copied to the booking', race.action, 'echo-ignored');
    const afterRace = await Booking.findById(racing._id).lean<any>();
    check('the racing guest is still confirmed', afterRace.status, 'Confirmed');
    check('the cancelled id is let go', [afterRace.nestizBookingId ?? null, afterRace.nestizBookingIds], [null, []]);
    check('and nothing is flagged', Boolean(afterRace.needsAttention), false);

    // Nobody in Lemas cancelled this one: the room is back on sale while the
    // guest is still coming, so staff must hear about it.
    const elsewhere = await Booking.create({
        propertyId, guestName: 'Guest Whose Hold Vanished', checkIn: day('2027-09-18'), checkOut: day('2027-09-20'),
        source: 'Manual', status: 'Confirmed',
        nestizBookingId: 'bkg-ext', nestizBookingIds: ['bkg-ext'], nestizListingId: listingId, nestizRevision: 1,
    });
    await processNestizBooking({
        id: 'bkg-ext', platform: 'direct', listing_id: listingId, status: 'cancelled',
        arrival: '2027-09-18', departure: '2027-09-20', revision: 2, ota_reservation_code: String(elsewhere._id),
    }, { mode: 'test', quiet: true });
    const afterExt = await Booking.findById(elsewhere._id).lean<any>();
    check('a hold cancelled elsewhere keeps the guest', afterExt.status, 'Confirmed');
    check('but flags the booking', Boolean(afterExt.needsAttention), true);
    check('and unlinks the dead id', afterExt.nestizBookingId ?? null, null);
    await NestizOutbox.deleteMany({ propertyId });

    console.log('\n  overbooking is flagged, never dropped');
    // Both rooms taken for these dates...
    const units = await Unit.find({ propertyId }).lean<any[]>();
    await Booking.create([
        { propertyId, unitId: units[0]!._id, guestName: 'X', checkIn: day('2027-10-10'), checkOut: day('2027-10-12'), source: 'Manual', status: 'Confirmed' },
        { propertyId, unitId: units[1]!._id, guestName: 'Y', checkIn: day('2027-10-10'), checkOut: day('2027-10-12'), source: 'Manual', status: 'Confirmed' },
    ]);
    const over = await processNestizBooking(payload({ id: 'bkg-over', arrival: '2027-10-10', departure: '2027-10-12' }), { mode: 'test', quiet: true });
    // A dropped booking is a guest arriving to no room. A flagged one is a
    // problem someone can still fix.
    check('still created', over.action, 'created');
    check('flagged', over.needsAttention, true);
    const o = await Booking.findById(over.bookingId).lean<any>();
    check('needsAttention stored', o.needsAttention, true);
    check('with a reason', typeof o.attentionReason === 'string' && o.attentionReason.length > 0, true);
    check('and no unit', o.unitId ?? null, null);

    console.log('\n  two rooms on one platform reservation: both kept, linked as one');
    const room1 = await processNestizBooking(payload({ id: 'bkg-rt-1', arrival: '2027-11-01', departure: '2027-11-03', ota_reservation_code: 'BDC-RT' }), { mode: 'test', quiet: true });
    const room2 = await processNestizBooking(payload({ id: 'bkg-rt-2', arrival: '2027-11-01', departure: '2027-11-03', ota_reservation_code: 'BDC-RT' }), { mode: 'test', quiet: true });
    check('the second room is a new booking', room2.action, 'created');
    const firstRoom = await Booking.findById(room1.bookingId).lean<any>();
    const secondRoom = await Booking.findById(room2.bookingId).lean<any>();
    check('the first room is not cancelled', /^cancel/i.test(String(firstRoom.status)), false);
    check('they share a group', !!firstRoom.groupId && firstRoom.groupId === secondRoom.groupId, true);

    console.log('\n  room-type change: the old half goes when its own cancellation arrives');
    await processNestizBooking(payload({ id: 'bkg-rt-1', status: 'cancelled', revision: 2, arrival: '2027-11-01', departure: '2027-11-03', ota_reservation_code: 'BDC-RT' }), { mode: 'test', quiet: true });
    check('old half cancelled', String((await Booking.findById(room1.bookingId).lean<any>()).status).toLowerCase(), 'cancelled');
    check('new half kept', /^cancel/i.test(String((await Booking.findById(room2.bookingId).lean<any>()).status)), false);

    console.log('\n  gating');
    check('an unknown listing is skipped',
        (await processNestizBooking(payload({ listing_id: 'lst-nobody-knows' }), { mode: 'test', quiet: true })).action, 'unmapped');
    // A sandbox booking must never be written against live ids, or the reverse.
    check('a mode mismatch is skipped',
        (await processNestizBooking(payload(), { mode: 'live', quiet: true })).action, 'unmapped');
    await Property.updateOne({ _id: propertyId }, { $set: { nestizEnabled: false } });
    check('a disabled property is skipped',
        (await processNestizBooking(payload({ arrival: '2027-12-20', departure: '2027-12-22' }), { mode: 'test', quiet: true })).action, 'unmapped');
    await Property.updateOne({ _id: propertyId }, { $set: { nestizEnabled: true } });
    check('unusable dates are skipped',
        (await processNestizBooking(payload({ arrival: '2027-12-20', departure: '2027-12-20' }), { mode: 'test', quiet: true })).action, 'unmapped');
    check('a payload with no id is skipped',
        (await processNestizBooking({ } as any, { mode: 'test', quiet: true })).action, 'unmapped');

} finally {
    await cleanup();
    console.log('\n     (cleaned up the test property and its bookings)');
    await mongoose.disconnect();
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);

})().catch((e) => { console.error('threw unexpectedly:', e); process.exit(1); });
