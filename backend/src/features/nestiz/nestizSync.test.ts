// Tests for the Nestiz sync logic. Run via `npm run test:nestiz`.
//
// The pure parts need nothing. The sync itself is tested against the DEV
// database with a scripted client, because the behaviour that matters - "a
// second run updates instead of creating", "a 409 recovers rather than
// duplicates" - lives in the interaction between Mongo and the API, and a test
// that mocked both would only be testing itself. It refuses to run against
// anything but a _dev database, and deletes what it creates.
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import Property from '../properties/property';
import Unit from '../properties/Unit';
import NestizRoomType from './NestizRoomType';
import NestizOutbox from './NestizOutbox';
import { NestizError, type NestizClient } from './nestizClient';
import {
    CALENDAR_WINDOW_DAYS, NestizSyncError, addDays, calendarRangesFor, enqueueCalendarPush,
    isoDay, planCalendarPush, reconcileUnitCounts, syncPropertyToNestiz, validateRateUSD,
} from './nestizSync';

dotenv.config();

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) { failures++; console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`); }
    else console.log(`ok   ${name}`);
};
const rejects = async (name: string, run: () => Promise<unknown>, expect: string) => {
    try { await run(); failures++; console.log(`FAIL ${name}: expected a rejection`); }
    catch (error) {
        const message = (error as Error).message;
        if (message.includes(expect)) console.log(`ok   ${name}`);
        else { failures++; console.log(`FAIL ${name}\n  expected message containing "${expect}"\n  got "${message}"`); }
    }
};

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const today = day('2026-12-02');

/** A client whose every method is scripted. Unused methods throw loudly. */
function fakeClient(overrides: Partial<Record<keyof NestizClient, any>> = {}): NestizClient {
    const base: any = {
        ping: async () => ({ object: 'ping', mode: 'test', account: 'test' }),
        currencies: async () => ({ object: 'list', data: [{ object: 'currency', code: 'USD', decimals: 2, rate_bounds: { min: 3, max: 2000 } }] }),
        listProperties: async () => ({ object: 'list', data: [] }),
        listListings: async () => ({ object: 'list', data: [] }),
        createProperty: async () => ({ id: 'prop-new', object: 'property' }),
        updateProperty: async () => ({ id: 'prop-existing', object: 'property' }),
        createListing: async () => ({ id: 'lst-new', object: 'listing' }),
        updateListing: async () => ({ id: 'lst-existing', object: 'listing' }),
        putCalendar: async () => ({ object: 'calendar' }),
    };
    return { ...base, ...overrides } as NestizClient;
}

const nestiz409 = (details?: Record<string, unknown>) =>
    new NestizError(409, 'conflict', 'already exists', details, 'req_test');

(async () => {

console.log('--- planCalendarPush: the rolling window ---');
const base = { _id: new mongoose.Types.ObjectId(), unitTypeLabel: 'Bungalow', nestizListingId: 'lst_1', otaRateUSD: 400 };

{
    const plan = planCalendarPush(base, today)!;
    check('never pushed -> whole window from today', [plan.from, plan.to], ['2026-12-02', '2027-12-02']);
    check('and that is 366 nights inclusive', plan.nights, CALENDAR_WINDOW_DAYS + 1);
}
{
    // The point of the daily job: a window already covered to yesterday+365
    // has exactly one new night to add, not a year.
    const plan = planCalendarPush({ ...base, calendarPushedThrough: day('2027-12-01') }, today)!;
    check('already covered -> only the new nights', [plan.from, plan.to], ['2027-12-02', '2027-12-02']);
    check('one night', plan.nights, 1);
}
{
    const plan = planCalendarPush({ ...base, calendarPushedThrough: day('2027-11-28') }, today)!;
    check('a gap of five nights sends five', [plan.from, plan.to, plan.nights], ['2027-11-29', '2027-12-02', 4]);
}
check('fully covered -> nothing to send',
    planCalendarPush({ ...base, calendarPushedThrough: day('2028-06-01') }, today), undefined);
// A stale pushedThrough in the past must not produce a range starting before
// today - Nestiz rejects a range ending before yesterday.
{
    const plan = planCalendarPush({ ...base, calendarPushedThrough: day('2026-01-01') }, today)!;
    check('stale window restarts at today, not in the past', plan.from, '2026-12-02');
}
check('no price anywhere -> nothing to send', planCalendarPush({ ...base, otaRateUSD: undefined as any }, today), undefined);
check('no listing -> nothing to send', planCalendarPush({ ...base, nestizListingId: undefined }, today), undefined);
// Nature Luxe's Deluxe Family room: priced only on its dates. Requiring
// otaRateUSD here kept it off the platforms altogether.
{
    const datedOnly = {
        ...base,
        otaRateUSD: undefined as any,
        rateRanges: [{ from: day('2027-04-01'), to: day('2027-04-05'), rateUSD: 280 }],
    };
    const plan = planCalendarPush(datedOnly, today)!;
    check('dated prices alone are enough to send', [plan.from, plan.to], ['2026-12-02', '2027-12-02']);
    check('and the plan carries no base rate', plan.rate, undefined);
    const ranges = calendarRangesFor(plan);
    check('the dated nights are priced',
        ranges.find((r) => r.from === '2027-04-01'), { from: '2027-04-01', to: '2027-04-05', rate: 280, closed: false });
    check('every other night is closed rather than free',
        ranges.filter((r) => r.rate === undefined).every((r) => r.closed === true), true);
    check('and nothing is sent at zero', ranges.every((r) => r.rate !== 0), true);
    // Item 5, at the level that reaches the wire: effectiveRateUSD would
    // report $280 for this room type, and not one night outside 1-5 April
    // may carry it.
    check('the dated price appears on its own nights and nowhere else',
        ranges.filter((r) => r.rate === 280).map((r) => [r.from, r.to]),
        [['2027-04-01', '2027-04-05']]);
}
try {
    planCalendarPush(base, today, 800);
    failures++; console.log('FAIL over-long window should throw');
} catch (e) {
    check('a window past 730 nights is refused', (e as Error).message.includes('730'), true);
}

console.log('\n--- calendar payload ---');
check('flat rate, open for sale', calendarRangesFor(planCalendarPush(base, today)!),
    [{ from: '2026-12-02', to: '2027-12-02', rate: 400, closed: false }]);
check('min_stay included when set',
    calendarRangesFor(planCalendarPush({ ...base, otaMinStay: 2 }, today)!),
    [{ from: '2026-12-02', to: '2027-12-02', rate: 400, closed: false, min_stay: 2 }]);
check('isoDay/addDays agree', isoDay(addDays(today, 365)), '2027-12-02');

console.log('\n--- rate validation against Nestiz bounds ---');
await validateRateUSD(fakeClient(), 400);
console.log('ok   400 USD accepted');
await rejects('below the minimum is refused', () => validateRateUSD(fakeClient(), 2), 'between 3 and 2000');
await rejects('above the maximum is refused', () => validateRateUSD(fakeClient(), 5000), 'between 3 and 2000');
await rejects('zero is refused', () => validateRateUSD(fakeClient(), 0), 'positive number');
await rejects('NaN is refused', () => validateRateUSD(fakeClient(), Number('abc')), 'positive number');

// ---------------------------------------------------------------------------
console.log('\n--- sync against the dev database ---');
await mongoose.connect(process.env.MONGO_URI!);
const dbName = mongoose.connection.db!.databaseName;
if (!dbName.endsWith('_dev')) {
    console.error(`\nREFUSING: connected to "${dbName}", which is not a _dev database`);
    process.exit(1);
}
console.log(`     (database: ${dbName})`);

const propertyId = new mongoose.Types.ObjectId();
const cleanup = async () => {
    await Property.deleteOne({ _id: propertyId });
    await Unit.deleteMany({ propertyId });
    await NestizRoomType.deleteMany({ propertyId });
    await NestizOutbox.deleteMany({ propertyId });
};
await cleanup();

try {
    await Property.create({
        _id: propertyId, title: 'ZZ Test Property', location: 'Nowhere', units: 3,
        nestizEnabled: true, nestizType: 'guest_house', nestizCurrency: 'USD',
    });
    // Two room types, 2 + 1 units, to prove grouping and counting.
    await Unit.create([
        { propertyId, name: 'ZZ Room A', type: 'Deluxe Room', status: 'Active', capacity: 3 },
        { propertyId, name: 'ZZ Room B', type: 'Deluxe Room', status: 'Active', capacity: 2 },
        { propertyId, name: 'ZZ Villa A', type: 'Deluxe Villa', status: 'Active', capacity: 6 },
        { propertyId, name: 'ZZ Old', type: 'Deluxe Room', status: 'Inactive', capacity: 2 },
    ]);

    console.log('\n  first run: creates');
    let created: string[] = [];
    const first = await syncPropertyToNestiz(fakeClient({
        createProperty: async (input: any) => { created.push(`property:${input.external_id}`); return { id: 'prop-1', object: 'property' }; },
        createListing: async (input: any) => { created.push(`listing:${input.external_id}:units=${input.units}:max=${input.max_guests}`); return { id: `lst-${input.external_id.split(':')[1]}`, object: 'listing' }; },
    }), String(propertyId));

    check('property created', first.nestizPropertyId, 'prop-1');
    check('mode recorded', first.mode, 'test');
    check('external_id is the Lemas id', created[0], `property:${propertyId}`);
    check('two room types', first.roomTypes.map((r) => r.unitTypeSlug).sort(), ['deluxe-room', 'deluxe-villa']);
    // Only Active units count; the Inactive one must not inflate the listing.
    const room = first.roomTypes.find((r) => r.unitTypeSlug === 'deluxe-room')!;
    check('units counts only Active', room.units, 2);
    // Smallest capacity in the group wins - overstating occupancy sells a room
    // to more guests than it sleeps.
    check('max_guests from the smallest capacity', room.maxGuests, 2);
    check('listing external_id', created.includes(`listing:${propertyId}:deluxe-room:units=2:max=2`), true);

    const stored = await Property.findById(propertyId).lean<any>();
    check('property id persisted', stored.nestizPropertyId, 'prop-1');
    check('mode persisted', stored.nestizMode, 'test');
    check('external id persisted', stored.nestizExternalId, String(propertyId));

    console.log('\n  second run: updates, never creates again');
    let secondCreates = 0, updates: string[] = [];
    const second = await syncPropertyToNestiz(fakeClient({
        createProperty: async () => { secondCreates++; return { id: 'WRONG', object: 'property' }; },
        createListing: async () => { secondCreates++; return { id: 'WRONG', object: 'listing' }; },
        updateProperty: async (id: string) => { updates.push(`property:${id}`); return { id, object: 'property' }; },
        updateListing: async (id: string, patch: any) => { updates.push(`listing:${id}:units=${patch.units}`); return { id, object: 'listing' }; },
    }), String(propertyId));
    check('nothing was created', secondCreates, 0);
    check('property updated in place', updates.includes('property:prop-1'), true);
    check('listing updated with its unit count', updates.includes('listing:lst-deluxe-room:units=2'), true);
    check('ids unchanged', second.nestizPropertyId, 'prop-1');

    console.log('\n  409 duplicate: recovers rather than duplicating');
    // Simulate the create having succeeded before a timeout: the row was never
    // written locally, so the next run tries to create and gets a 409.
    await NestizRoomType.updateMany({ propertyId }, { $unset: { nestizListingId: '', nestizMode: '' } });
    await Property.updateOne({ _id: propertyId }, { $unset: { nestizPropertyId: '', nestizMode: '' } });
    const recovered = await syncPropertyToNestiz(fakeClient({
        createProperty: async () => { throw nestiz409({ id: 'prop-already-there' }); },
        listProperties: async () => ({ object: 'list', data: [{ id: 'prop-already-there', object: 'property' }] }),
        createListing: async () => { throw nestiz409(); },   // no id in details, as for properties
        listListings: async ({ external_id }: any) => ({ object: 'list', data: [{ id: `lst-recovered-${String(external_id).split(':')[1]}`, object: 'listing' }] }),
    }), String(propertyId));
    check('property recovered by lookup', recovered.nestizPropertyId, 'prop-already-there');
    check('flagged as recovered, not created', [recovered.propertyRecovered, recovered.propertyCreated], [true, false]);
    check('listing recovered even with no id in the 409',
        recovered.roomTypes.find((r) => r.unitTypeSlug === 'deluxe-room')!.nestizListingId, 'lst-recovered-deluxe-room');
    check('all room types recovered', recovered.roomTypes.every((r) => r.recovered), true);

    console.log('\n  mode mismatch: recreates under the new mode');
    // Give the test-mode rows a calendar marker and a connected channel, so
    // the reset below is actually exercised.
    await NestizRoomType.updateMany({ propertyId }, {
        $set: {
            calendarPushedThrough: day('2028-01-01'),
            lastCalendarPushAt: new Date(),
            channels: [{ channel: 'booking', status: 'connected' }],
        },
    });
    let liveCreates: string[] = [];
    const live = await syncPropertyToNestiz(fakeClient({
        // Same stored ids, but the key is now live - every id must be treated
        // as if it did not exist.
        ping: async () => ({ object: 'ping', mode: 'live', account: 'test' }),
        createProperty: async () => { liveCreates.push('property'); return { id: 'prop-LIVE', object: 'property' }; },
        createListing: async (input: any) => {
            liveCreates.push(`listing:${input.external_id}`);
            // Distinct per room type, as Nestiz returns. Handing back one id
            // for both is rejected by the unique index on nestizListingId -
            // see the assertion below, which is the behaviour we want.
            return { id: `lst-LIVE-${String(input.external_id).split(':')[1]}`, object: 'listing' };
        },
        updateProperty: async () => { throw new Error('must not update a sandbox id with a live key'); },
        updateListing: async () => { throw new Error('must not update a sandbox id with a live key'); },
    }), String(propertyId));
    check('recreated in live mode', live.nestizPropertyId, 'prop-LIVE');
    check('mode is live', live.mode, 'live');
    check('property and both listings remade', liveCreates.length, 3);
    const afterLive = await Property.findById(propertyId).lean<any>();
    check('stored mode updated to live', afterLive.nestizMode, 'live');
    // The reason this matters: a calendar marker left over from the old
    // listing would make the rolling window think the year is already priced,
    // so Push prices would send nothing, preflight would show a green
    // "calendar pushed" against an empty calendar, and the channel would go
    // live with no rates at all.
    const remadeRows = await NestizRoomType.find({ propertyId }).lean<any[]>();
    check('a recreated listing has no calendar marker',
        remadeRows.every((r) => r.calendarPushedThrough === undefined), true);
    check('and no lastCalendarPushAt',
        remadeRows.every((r) => r.lastCalendarPushAt === undefined), true);
    check('and no channels carried over from the old listing',
        remadeRows.every((r) => (r.channels ?? []).length === 0), true);
    check('sandbox id overwritten', afterLive.nestizPropertyId, 'prop-LIVE');
    const liveRows = await NestizRoomType.find({ propertyId }).lean<any[]>();
    check('every room type now holds a live id', liveRows.every((r) => String(r.nestizListingId).startsWith('lst-LIVE')), true);
    check('and their modes are live', liveRows.every((r) => r.nestizMode === 'live'), true);

    // Two room types must never point at one listing: that would make each
    // one's calendar overwrite the other's. The unique index is the guard, and
    // it is worth proving rather than assuming - it caught exactly this during
    // development, when a test fake returned one id for both.
    await rejects('two room types cannot share a listing id', async () => {
        await NestizRoomType.updateOne(
            { propertyId, unitTypeSlug: 'deluxe-villa' },
            { $set: { nestizListingId: 'lst-LIVE-deluxe-room' } }
        );
    }, 'E11000');

    console.log('\n  calendar push via the outbox');
    await NestizOutbox.deleteMany({ propertyId });
    await rejects('refuses when NOTHING is priced',
        () => enqueueCalendarPush(String(propertyId), { today }), 'has a price yet');
    // and names them, so the message says what to go and fix
    await rejects('and names the room types without a price',
        () => enqueueCalendarPush(String(propertyId), { today }), 'Deluxe Room, Deluxe Villa');
    // One unpriced room type must not hold the other back. deluxe-villa stays
    // unpriced throughout this block.
    await NestizRoomType.updateOne({ propertyId, unitTypeSlug: 'deluxe-room' }, { $set: { otaRateUSD: 400 } });
    const plans = await enqueueCalendarPush(String(propertyId), { today });
    check('one plan for the priced room type', plans.length, 1);
    check('and it is the priced one, not the unpriced one', plans[0]!.rate, 400);
    check('plan range', [plans[0]!.from, plans[0]!.to, plans[0]!.rate], ['2026-12-02', '2027-12-02', 400]);
    const queued = await NestizOutbox.find({ propertyId }).lean<any[]>();
    check('queued one row', queued.length, 1);
    check('row is a calendar push', queued[0]!.kind, 'calendar.put');
    check('row carries the ranges', queued[0]!.payload.ranges,
        [{ from: '2026-12-02', to: '2027-12-02', rate: 400, closed: false }]);
    // One key per row, reused by the worker on every retry.
    check('row has an idempotency key', /^[0-9a-f-]{36}$/.test(queued[0]!.idempotencyKey), true);
    check('starts pending and due now', [queued[0]!.status, queued[0]!.attempts], ['pending', 0]);
    // The same again, but priced only by date: the room type that could not
    // go live at all before.
    {
        await NestizOutbox.deleteMany({ propertyId });
        await NestizRoomType.updateOne(
            { propertyId, unitTypeSlug: 'deluxe-villa' },
            {
                $unset: { otaRateUSD: '', calendarPushedThrough: '' },
                $set: { rateRanges: [{ from: day('2027-04-01'), to: day('2027-04-05'), rateUSD: 280 }] },
            }
        );
        const both = await enqueueCalendarPush(String(propertyId), { today, full: true });
        check('a dated-only room type is queued alongside the base-priced one', both.length, 2);
        const villa = both.find((p) => p.unitTypeLabel.toLowerCase().includes('villa'))!;
        check('and it went out with no base rate of its own', villa.rate, undefined);
        const villaRanges = calendarRangesFor(villa);
        check('its dated nights carry the price',
            villaRanges.some((r) => r.rate === 280 && r.closed === false), true);
        check('and its unpriced nights are closed, never zero',
            villaRanges.every((r) => r.rate === 280 || (r.closed === true && r.rate === undefined)), true);
        // Put it back as the rest of the file expects it.
        await NestizRoomType.updateOne(
            { propertyId, unitTypeSlug: 'deluxe-villa' },
            { $unset: { rateRanges: '', calendarPushedThrough: '' } }
        );
        await NestizOutbox.deleteMany({ propertyId });
        await enqueueCalendarPush(String(propertyId), { today });
    }

    // pushedThrough is carried but must not be applied until Nestiz accepts.
    const rtBefore = await NestizRoomType.findOne({ propertyId, unitTypeSlug: 'deluxe-room' }).lean<any>();
    check('calendarPushedThrough NOT set at queue time', rtBefore.calendarPushedThrough, undefined);

    console.log('\n  unit reconciliation');
    await NestizRoomType.updateOne({ propertyId, unitTypeSlug: 'deluxe-room' }, { $set: { units: 2 } });
    check('no drift -> no change', await reconcileUnitCounts(String(propertyId)), []);
    await Unit.create({ propertyId, name: 'ZZ Room C', type: 'Deluxe Room', status: 'Active', capacity: 2 });
    const drift = await reconcileUnitCounts(String(propertyId));
    check('a new room is detected', drift.map((d) => [d.label, d.from, d.to]), [['Deluxe Room', 2, 3]]);
    const patch = await NestizOutbox.findOne({ propertyId, kind: 'listing.update' }).lean<any>();
    check('queued a units patch', patch.payload.patch, { units: 3 });

    console.log('\n  gating');
    await Property.updateOne({ _id: propertyId }, { $set: { nestizEnabled: false } });
    await rejects('a disabled property is refused',
        () => syncPropertyToNestiz(fakeClient(), String(propertyId)), 'not Nestiz-enabled');
    await Property.updateOne({ _id: propertyId }, { $set: { nestizEnabled: true, nestizCurrency: 'LKR' } });
    await rejects('a non-USD currency is refused',
        () => syncPropertyToNestiz(fakeClient(), String(propertyId)), 'nestizCurrency "USD"');
    await Property.updateOne({ _id: propertyId }, { $set: { nestizCurrency: 'USD' }, $unset: { nestizType: '' } });
    await rejects('a missing nestizType is refused',
        () => syncPropertyToNestiz(fakeClient(), String(propertyId)), 'no nestizType');

} finally {
    await cleanup();
    console.log('\n     (cleaned up test property, units, room types and outbox rows)');
    await mongoose.disconnect();
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);

})().catch((e) => { console.error('threw unexpectedly:', e); process.exit(1); });
