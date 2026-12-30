// Pushing Lemas's own shape up to Nestiz: one Nestiz property per Lemas
// property, and one Nestiz listing per room type (the set of Units sharing a
// Unit.type value).
//
// Everything here is gated on Property.nestizEnabled. While that is false a
// property behaves exactly as it always has - the iCal syncs run for it and
// nothing is sent anywhere - so switching one property over cannot disturb
// the others.
//
// Two invariants the whole file is built around:
//
//  * Idempotent by external_id. Every create carries our own id
//    (`<propertyId>` / `<propertyId>:<slug>`), so running a sync twice is
//    harmless: a duplicate either comes back as 409 carrying the existing id
//    or is found by looking it up. A timed-out create therefore repairs
//    itself on the next run instead of leaving a second listing behind.
//
//  * Mode is part of an id. A sandbox listing id means nothing to a live key,
//    so an id whose stored nestizMode does not match the current key counts
//    as not created and is made again (see nestizRules.ts).

import type { Types } from 'mongoose';
import Property from '../properties/property';
import Unit from '../properties/Unit';
import { roomTypeSlug } from '../properties/directIcalExport';
import NestizRoomType, { type NestizChannel } from './NestizRoomType';
import NestizOutbox from './NestizOutbox';
import { NestizError, type NestizClient, type NestizMode } from './nestizClient';
import { needsCreating } from './nestizRules';
import { hasAnyPrice, resolveRateCalendar, type RateOverride } from './nestizRateCalendar';
import { randomUUID } from 'crypto';

/** Fixed for every Lemas property - see the Phase 2 decisions. */
export const NESTIZ_COUNTRY = 'LK';
export const NESTIZ_TIMEZONE = 'Asia/Colombo';
export const NESTIZ_CURRENCY = 'USD';

/** How far ahead the calendar is kept populated. */
export const CALENDAR_WINDOW_DAYS = 365;
/** Nestiz accepts at most 730 nights and 500 ranges in one call. */
export const CALENDAR_MAX_NIGHTS = 730;

/**
 * Whether `fewer_guest_discount` may be sent to Nestiz.
 *
 * ON. The question this waited on is answered, and by the documentation
 * rather than by a guess: https://nestiz.fr/editeurs/docs, read 2026-12-20,
 * lists the field as "per guest below guests_included, per night (double
 * room sold to one person)".
 *
 * That is the reading Lemas already implemented - an amount off per head
 * below the included count, by symmetry with extra_guest_fee, which the same
 * table gives as "per additional guest, per night". The flag stays as a named
 * constant rather than being deleted, because it is the switch to reach for
 * if a platform ever turns out to apply it differently.
 */
export const SEND_FEWER_GUEST_DISCOUNT = true;

/**
 * Whether this room type's smaller-party discount may be sent at all.
 *
 * Per room type, not globally, and deliberately so. Lemas has never sent
 * `fewer_guest_discount` for any listing, so whatever Nestiz holds for one
 * was not put there by us and we cannot see it without the live key. Sending
 * `0` for a room type that never set a discount would therefore not be a
 * no-op - it would be an assertion, and if Nestiz happened to hold something
 * else it would silently change what small parties pay on every platform.
 *
 * So the field goes out only for a room type that has a value stored in
 * Lemas. An UNSET discount means the key is omitted and Nestiz keeps its own
 * value, which is exactly the behaviour Lemas Holiday Bungalow has today and
 * must keep. A stored 0 is a deliberate clear and IS sent.
 */
export const sendsFewerGuestDiscount = (
    roomType: { fewerGuestDiscount?: number | null | undefined } | null | undefined
): boolean => SEND_FEWER_GUEST_DISCOUNT && typeof roomType?.fewerGuestDiscount === 'number';

const DAY_MS = 24 * 60 * 60 * 1000;

export class NestizSyncError extends Error {}

/** YYYY-MM-DD in UTC, which is how every date crosses this boundary. */
export function isoDay(date: Date): string {
    return date.toISOString().slice(0, 10);
}

export function addDays(date: Date, days: number): Date {
    return new Date(date.getTime() + days * DAY_MS);
}

/** Today as a plain calendar day. Nestiz measures its window in the listing's timezone (Asia/Colombo). */
export function todayInColombo(now: Date = new Date()): Date {
    const local = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
    return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
}

type PropertyDoc = {
    _id: Types.ObjectId;
    title: string;
    nestizEnabled?: boolean;
    nestizPropertyId?: string;
    nestizExternalId?: string;
    nestizType?: string;
    nestizCurrency?: string;
    nestizMode?: string;
};

/**
 * Loads a property and refuses to go further unless it is configured for
 * Nestiz. Checked here rather than at each call site so there is one answer to
 * "may this property talk to Nestiz".
 */
async function loadEnabledProperty(propertyId: string): Promise<PropertyDoc> {
    const property = await Property.findById(propertyId).lean<PropertyDoc>();
    if (!property) throw new NestizSyncError('Property not found');
    if (!property.nestizEnabled) {
        throw new NestizSyncError(`${property.title} is not Nestiz-enabled - turn it on for this property first`);
    }
    if (!property.nestizType) {
        throw new NestizSyncError(`${property.title} has no nestizType (hotel, guest_house, hostel or resort). It is immutable in Nestiz, so it has to be right before the property is created.`);
    }
    // Deliberately refused rather than defaulted: the currency cannot be
    // changed after the property exists, so a wrong guess means deleting the
    // property and its room types and starting again.
    if (property.nestizCurrency !== NESTIZ_CURRENCY) {
        throw new NestizSyncError(`${property.title} must have nestizCurrency "USD" before it can be created in Nestiz`);
    }
    return property;
}

/** The mode of the key we are holding. One call per sync run. */
export async function currentMode(client: NestizClient): Promise<NestizMode> {
    const ping = await client.ping();
    return ping.mode;
}

/**
 * Create-or-recover by external_id. The 409 path is not an error case - it is
 * the normal outcome of a retry, and the only way a create that timed out
 * halfway can be reconciled rather than duplicated.
 */
async function createOrRecover<T extends { id: string }>(
    create: () => Promise<T>,
    lookup: () => Promise<T | undefined>,
    label: string
): Promise<{ object: T; recovered: boolean }> {
    try {
        return { object: await create(), recovered: false };
    } catch (error) {
        if (!(error instanceof NestizError) || error.status !== 409) throw error;

        // Documented for listings: the 409 carries the existing id.
        const existingId = error.details?.['id'];
        if (typeof existingId === 'string') {
            const found = await lookup();
            if (found) return { object: found, recovered: true };
            return { object: { id: existingId } as T, recovered: true };
        }

        // Not documented for properties, so fall back to asking by our own id.
        const found = await lookup();
        if (found) return { object: found, recovered: true };
        throw new NestizSyncError(`${label}: Nestiz reported a duplicate but the existing object could not be found (${error.code})`);
    }
}

export type SyncedRoomType = {
    unitTypeSlug: string;
    unitTypeLabel: string;
    nestizListingId: string;
    units: number;
    maxGuests: number;
    recovered: boolean;
    created: boolean;
};

export type SyncPropertyResult = {
    propertyId: string;
    propertyTitle: string;
    mode: NestizMode;
    nestizPropertyId: string;
    propertyRecovered: boolean;
    propertyCreated: boolean;
    roomTypes: SyncedRoomType[];
};

/**
 * Creates or updates the Nestiz property and one listing per room type.
 *
 * Safe to run repeatedly - that is the point. It is also what recovers from a
 * mode change: on go-live nothing stored matches the new key, so every object
 * is recreated under live ids and the old sandbox ids are overwritten rather
 * than lingering.
 */
export async function syncPropertyToNestiz(client: NestizClient, propertyId: string): Promise<SyncPropertyResult> {
    const property = await loadEnabledProperty(propertyId);
    const mode = await currentMode(client);
    const externalId = String(property._id);

    // --- the property -----------------------------------------------------
    let nestizPropertyId = property.nestizPropertyId;
    let propertyRecovered = false;
    let propertyCreated = false;

    if (needsCreating(property, nestizPropertyId, mode)) {
        const result = await createOrRecover(
            () => client.createProperty({
                name: property.title,
                type: property.nestizType as 'hotel' | 'guest_house' | 'hostel' | 'resort',
                external_id: externalId,
                country: NESTIZ_COUNTRY,
                currency: NESTIZ_CURRENCY,
                timezone: NESTIZ_TIMEZONE,
            }, randomUUID()),
            async () => (await client.listProperties({ external_id: externalId })).data[0],
            `property ${property.title}`
        );
        nestizPropertyId = result.object.id;
        propertyRecovered = result.recovered;
        propertyCreated = !result.recovered;
        await Property.updateOne({ _id: property._id }, {
            $set: { nestizPropertyId, nestizExternalId: externalId, nestizMode: mode },
        });
    } else {
        // Only the name is updatable; type and currency are immutable and
        // country/timezone were set at creation.
        await client.updateProperty(nestizPropertyId!, { name: property.title });
    }

    // --- one listing per room type ----------------------------------------
    const units = await Unit.find({ propertyId: property._id, status: 'Active' })
        .select('name type capacity')
        .lean<{ _id: Types.ObjectId; name: string; type?: string; capacity?: number }[]>();

    if (units.length === 0) {
        throw new NestizSyncError(`${property.title} has no active units, so there is no room type to sell`);
    }

    // Group by room type, keeping the label as it currently reads.
    const groups = new Map<string, { label: string; count: number; capacity?: number }>();
    for (const unit of units) {
        const slug = roomTypeSlug(unit.type);
        if (!slug) {
            throw new NestizSyncError(`Unit "${unit.name}" has no type, so it cannot be grouped into a room type`);
        }
        const group = groups.get(slug) ?? { label: String(unit.type), count: 0 };
        group.count += 1;
        // Smallest capacity in the group wins: overstating occupancy sells a
        // room to more guests than it sleeps.
        if (typeof unit.capacity === 'number' && unit.capacity > 0) {
            group.capacity = group.capacity === undefined ? unit.capacity : Math.min(group.capacity, unit.capacity);
        }
        groups.set(slug, group);
    }

    const roomTypes: SyncedRoomType[] = [];
    for (const [slug, group] of groups) {
        const rowExternalId = `${property._id}:${slug}`;
        const existing = await NestizRoomType.findOne({ propertyId: property._id, unitTypeSlug: slug });
        const maxGuests = existing?.maxGuestsOverride ?? group.capacity ?? 2;
        // Sold whole: the platforms see one unit however many rooms it has.
        const sellableUnits = existing?.soldWhole ? 1 : group.count;
        // Resolved once, so both the create and the update branch below send
        // the same thing - or, for a room type that never set a discount,
        // both omit it. See sendsFewerGuestDiscount.
        const fewerDiscount: number | undefined = sendsFewerGuestDiscount(existing)
            ? Number(existing!.fewerGuestDiscount)
            : undefined;

        let listingId = existing?.nestizListingId ?? undefined;
        let recovered = false;
        let created = false;

        // A listing made under a different key is gone as far as this key is
        // concerned, so everything recorded ABOUT that listing is stale too -
        // not just its id. See the reset below.
        const remade = needsCreating({ nestizMode: existing?.nestizMode }, listingId, mode);

        if (remade) {
            const result = await createOrRecover(
                () => client.createListing({
                    name: group.label,
                    external_id: rowExternalId,
                    property_id: nestizPropertyId!,
                    units: sellableUnits,
                    max_guests: maxGuests,
                    guests_included: existing?.guestsIncluded ?? maxGuests,
                    extra_guest_fee: existing?.extraGuestFee ?? 0,
                    ...(fewerDiscount === undefined ? {} : { fewer_guest_discount: fewerDiscount }),
                    // city/country/currency/timezone are inherited from the
                    // property; sending them on a listing with a property_id
                    // is a 422.
                }, randomUUID()),
                async () => (await client.listListings({ external_id: rowExternalId })).data[0],
                `room type ${group.label}`
            );
            listingId = result.object.id;
            recovered = result.recovered;
            created = !result.recovered;
        } else {
            await client.updateListing(listingId!, {
                name: group.label,
                units: sellableUnits,
                max_guests: maxGuests,
                // Pushed on every sync, not only at creation: these decide
                // what a per-guest platform quotes, and a listing left with
                // stale terms prices every booking wrongly. Defaulting
                // guests_included to max_guests is how Lemas prices whole
                // units - one price for any party - and is what stops a flat
                // rate being read as a one-guest price and multiplied up.
                guests_included: existing?.guestsIncluded ?? maxGuests,
                extra_guest_fee: existing?.extraGuestFee ?? 0,
                // Omitted for a room type that never set one, so Nestiz
                // keeps its own value rather than being told a figure Lemas
                // never actually chose. See sendsFewerGuestDiscount.
                ...(fewerDiscount === undefined ? {} : { fewer_guest_discount: fewerDiscount }),
            });
        }

        await NestizRoomType.updateOne(
            { propertyId: property._id, unitTypeSlug: slug },
            {
                $set: {
                    unitTypeLabel: group.label,
                    externalId: rowExternalId,
                    nestizListingId: listingId,
                    nestizMode: mode,
                    units: sellableUnits,
                    // A brand new listing has no calendar and no platform
                    // connected, whatever the old one had.
                    ...(remade ? { channels: [] } : {}),
                },
                // Clearing the calendar marker matters more than it looks. It
                // records how far ahead THAT listing was priced, and the new
                // one is priced nowhere. Left behind, the rolling window would
                // see the year as already covered and push nothing, preflight
                // would show a green "calendar pushed" against an empty
                // calendar, and the channel would go live with no rates - the
                // exact state that takes a property off sale.
                ...(remade ? { $unset: { calendarPushedThrough: '', lastCalendarPushAt: '' } } : {}),
            },
            { upsert: true }
        );

        roomTypes.push({
            unitTypeSlug: slug, unitTypeLabel: group.label,
            nestizListingId: listingId!, units: sellableUnits, maxGuests, recovered, created,
        });
    }

    return {
        propertyId: externalId,
        propertyTitle: property.title,
        mode,
        nestizPropertyId: nestizPropertyId!,
        propertyRecovered,
        propertyCreated,
        roomTypes,
    };
}

/**
 * Validates a USD rate against the bounds Nestiz publishes, before it is
 * stored rather than when the calendar push fails. The calendar is
 * all-or-nothing, so a single out-of-bounds rate would reject an entire year
 * in one go - and the 422 would arrive hours later, from a background job.
 */
export async function validateRateUSD(client: NestizClient, rate: number): Promise<void> {
    if (!Number.isFinite(rate) || rate <= 0) {
        throw new NestizSyncError('otaRateUSD must be a positive number');
    }
    const currencies = await client.currencies();
    const usd = currencies.data.find((currency) => currency.code === NESTIZ_CURRENCY);
    if (!usd) throw new NestizSyncError('Nestiz did not report bounds for USD');
    const { min, max } = usd.rate_bounds;
    if (rate < min || rate > max) {
        throw new NestizSyncError(`otaRateUSD must be between ${min} and ${max} USD (Nestiz's own bounds); got ${rate}`);
    }
}

export type CalendarPushPlan = {
    roomTypeId: string;
    unitTypeLabel: string;
    nestizListingId: string;
    from: string;
    to: string;
    nights: number;
    /**
     * The base rate, if there is one. Nights covered by an override are
     * priced from it instead; nights covered by neither are sent closed.
     */
    rate?: number;
    minStay?: number;
    /** Dated exceptions that apply within this span. */
    overrides?: RateOverride[];
};

/**
 * Works out which nights still need writing for one room type, as a single
 * range.
 *
 * `from` is the day after whatever has already been pushed, so a daily run
 * sends one new night rather than rewriting the year - which is both the
 * polite thing to do and what Nestiz's own integration checklist asks for
 * ("send a change on its own, not the whole year again"). A room type that has
 * never been pushed, or whose window has lapsed, gets the whole window.
 */
export function planCalendarPush(
    // Fields are allowed to be explicitly undefined, not merely absent: these
    // come straight off a lean Mongoose document, where an unset field reads
    // as undefined rather than being missing from the object.
    roomType: {
        _id: Types.ObjectId;
        unitTypeLabel: string;
        nestizListingId?: string | undefined;
        otaRateUSD?: number | undefined;
        otaMinStay?: number | undefined;
        calendarPushedThrough?: Date | undefined;
        rateRanges?: RateOverride[] | undefined;
    },
    today: Date,
    windowDays: number = CALENDAR_WINDOW_DAYS
): CalendarPushPlan | undefined {
    // A room type priced ONLY by its dates is still a room type that sells.
    // Requiring otaRateUSD here is what kept Deluxe Family room off the
    // platforms entirely while it had $280 sitting on its dates.
    if (!roomType.nestizListingId) return undefined;
    if (!hasAnyPrice(roomType)) return undefined;

    const windowEnd = addDays(today, windowDays);
    const pushedThrough = roomType.calendarPushedThrough;
    // Start the day after what is already covered, but never before today -
    // Nestiz skips past nights and rejects a range ending before yesterday.
    const start = pushedThrough && pushedThrough.getTime() >= today.getTime()
        ? addDays(pushedThrough, 1)
        : today;

    if (start.getTime() > windowEnd.getTime()) return undefined;   // already covered

    const nights = Math.round((windowEnd.getTime() - start.getTime()) / DAY_MS) + 1;
    if (nights <= 0) return undefined;
    if (nights > CALENDAR_MAX_NIGHTS) {
        throw new NestizSyncError(`Calendar push would cover ${nights} nights, above Nestiz's limit of ${CALENDAR_MAX_NIGHTS}`);
    }

    return {
        roomTypeId: String(roomType._id),
        unitTypeLabel: roomType.unitTypeLabel,
        nestizListingId: roomType.nestizListingId,
        from: isoDay(start),
        to: isoDay(windowEnd),
        nights,
        ...(typeof roomType.otaRateUSD === 'number' && roomType.otaRateUSD > 0
            ? { rate: roomType.otaRateUSD }
            : {}),
        ...(typeof roomType.otaMinStay === 'number' ? { minStay: roomType.otaMinStay } : {}),
        ...(roomType.rateRanges?.length ? { overrides: roomType.rateRanges } : {}),
    };
}

/**
 * The ranges payload for a plan: the base rate with any dated overrides
 * resolved on top, coalesced so adjacent nights at the same price travel as
 * one range rather than 365 of them.
 */
export function calendarRangesFor(plan: CalendarPushPlan) {
    const resolved = resolveRateCalendar(
        plan.rate,
        plan.overrides ?? [],
        new Date(`${plan.from}T00:00:00Z`),
        new Date(`${plan.to}T00:00:00Z`)
    );
    // A room-type-wide minimum stay applies wherever an override has not set
    // one of its own; the override's value is more specific and wins.
    if (plan.minStay === undefined) return resolved;
    return resolved.map((r) => (r.min_stay === undefined ? { ...r, min_stay: plan.minStay } : r));
}

/**
 * Queues a calendar push for every ready room type of a property.
 *
 * Queued rather than sent inline because the caller is an HTTP request and the
 * push must not be lost if Nestiz is briefly unreachable - the outbox owns the
 * retrying, with one idempotency key per queued push.
 */
export async function enqueueCalendarPush(
    propertyId: string,
    options: { full?: boolean; today?: Date } = {}
): Promise<CalendarPushPlan[]> {
    const property = await loadEnabledProperty(propertyId);
    const today = options.today ?? todayInColombo();

    const roomTypes = await NestizRoomType.find({ propertyId: property._id });
    if (roomTypes.length === 0) {
        throw new NestizSyncError(`${property.title} has no room types mapped yet - run the sync first`);
    }

    // Priced by a base rate OR by dated ranges - either sells. Only when
    // NOTHING anywhere carries a price is there nothing to send, and the
    // message names the room types so it is actionable rather than flat.
    //
    // One unpriced room type never blocks the others: it simply produces no
    // plan below, and the rest go.
    const unpriced = roomTypes.filter((rt) => !hasAnyPrice(rt));
    if (unpriced.length === roomTypes.length) {
        throw new NestizSyncError(
            `No room type of ${property.title} has a price yet - `
            + `${unpriced.map((rt) => rt.unitTypeLabel).join(', ')}. `
            + `Set a base price, or a price on some dates. Nestiz will not sell a night without one, `
            + `and activating a channel without rates fails with 409 no_rates.`
        );
    }

    const plans: CalendarPushPlan[] = [];
    for (const roomType of roomTypes) {
        const plan = planCalendarPush(
            {
                _id: roomType._id,
                unitTypeLabel: roomType.unitTypeLabel,
                ...(roomType.nestizListingId ? { nestizListingId: roomType.nestizListingId } : {}),
                ...(typeof roomType.otaRateUSD === 'number' ? { otaRateUSD: roomType.otaRateUSD } : {}),
                ...(typeof roomType.otaMinStay === 'number' ? { otaMinStay: roomType.otaMinStay } : {}),
                ...(roomType.rateRanges?.length ? { rateRanges: roomType.rateRanges as RateOverride[] } : {}),
                // A full push ignores what is already covered.
                ...(options.full || !roomType.calendarPushedThrough ? {} : { calendarPushedThrough: roomType.calendarPushedThrough }),
            },
            today
        );
        if (!plan) continue;

        await NestizOutbox.create({
            kind: 'calendar.put',
            idempotencyKey: randomUUID(),
            payload: {
                listingId: plan.nestizListingId,
                ranges: calendarRangesFor(plan),
                // Written back by the worker once Nestiz accepts it, never before.
                pushedThrough: plan.to,
            },
            propertyId: property._id,
            roomTypeId: roomType._id,
        });
        plans.push(plan);
    }

    return plans;
}

/**
 * Keeps every Nestiz-enabled listing covering the full window.
 *
 * Without this the calendar quietly runs out: a year pushed today stops a year
 * from today, and the far edge becomes unsellable one night at a time with
 * nothing to show that anything is wrong.
 */
export async function extendCalendarWindows(today: Date = todayInColombo()): Promise<CalendarPushPlan[]> {
    const enabled = await Property.find({ nestizEnabled: true }).select('_id').lean<{ _id: Types.ObjectId }[]>();
    const plans: CalendarPushPlan[] = [];
    for (const property of enabled) {
        try {
            plans.push(...await enqueueCalendarPush(String(property._id), { today }));
        } catch (error) {
            // One misconfigured property must not stop the others.
            console.error(`[nestiz] could not extend ${property._id}:`, (error as Error).message);
        }
    }
    return plans;
}

/**
 * Re-counts active Units per mapped room type and queues a listing update
 * where the count has moved.
 *
 * This is the drift that causes real money to go missing in both directions:
 * a fifth Deluxe Room added in Lemas but not in Nestiz is a room that can
 * never be sold, and a room removed but still counted is an overbooking
 * waiting to happen.
 */
export async function reconcileUnitCounts(propertyId?: string): Promise<{ roomTypeId: string; label: string; from: number; to: number }[]> {
    const filter = propertyId ? { propertyId } : {};
    const roomTypes = await NestizRoomType.find(filter);
    const changes: { roomTypeId: string; label: string; from: number; to: number }[] = [];

    for (const roomType of roomTypes) {
        if (!roomType.nestizListingId) continue;
        const units = await Unit.find({ propertyId: roomType.propertyId, status: 'Active' })
            .select('type').lean<{ type?: string }[]>();
        const rooms = units.filter((unit) => roomTypeSlug(unit.type) === roomType.unitTypeSlug).length;
        // Sold whole: one unit on the platforms, whatever the room count.
        const actual = roomType.soldWhole && rooms > 0 ? 1 : rooms;
        if (actual === 0 || actual === roomType.units) continue;

        await NestizOutbox.create({
            kind: 'listing.update',
            idempotencyKey: randomUUID(),
            payload: { listingId: roomType.nestizListingId, patch: { units: actual } },
            propertyId: roomType.propertyId,
            roomTypeId: roomType._id,
        });
        changes.push({
            roomTypeId: String(roomType._id), label: roomType.unitTypeLabel,
            from: roomType.units ?? 0, to: actual,
        });
    }
    return changes;
}

export type NestizStatus = {
    propertyId: string;
    title: string;
    nestizEnabled: boolean;
    nestizType?: string;
    nestizCurrency?: string;
    nestizPropertyId?: string;
    storedMode?: string;
    currentMode?: NestizMode;
    modeMatches: boolean;
    roomTypes: {
        id: string;
        label: string;
        slug: string;
        nestizListingId?: string;
        storedMode?: string;
        modeMatches: boolean;
        units?: number;
        liveUnitCount: number;
        unitsDrifted: boolean;
        /** The platforms sell all the rooms of this type as one (nestizWholeUnit.ts). */
        soldWhole: boolean;
        maxGuests?: number;
        otaRateUSD?: number;
        otaMinStay?: number;
        ready: boolean;
        calendarPushedThrough?: Date;
        lastCalendarPushAt?: Date;
        channels: { channel: NestizChannel; status?: string; hotelId?: string; optionId?: string; lastError?: string }[];
    }[];
    outbox: { pending: number; failed: number; lastError?: string };
    checklist?: { done: number; total: number; readyForLive: boolean; outstanding: string[] };
};

export async function getNestizStatus(client: NestizClient, propertyId: string): Promise<NestizStatus> {
    const property = await Property.findById(propertyId).lean<PropertyDoc>();
    if (!property) throw new NestizSyncError('Property not found');

    let mode: NestizMode | undefined;
    let checklist: NestizStatus['checklist'];
    try {
        mode = await currentMode(client);
        const raw = await client.checklist();
        checklist = {
            done: raw.done, total: raw.total, readyForLive: raw.ready_for_live,
            outstanding: raw.steps.filter((step) => !step.done).map((step) => step.title),
        };
    } catch (error) {
        // Status must still render when Nestiz is unreachable - that is
        // exactly when someone is looking at it.
        console.error('[nestiz] status could not reach Nestiz:', (error as Error).message);
    }

    const rows = await NestizRoomType.find({ propertyId: property._id }).lean();
    const units = await Unit.find({ propertyId: property._id, status: 'Active' })
        .select('type').lean<{ type?: string }[]>();

    const [pending, failed, lastFailure] = await Promise.all([
        NestizOutbox.countDocuments({ propertyId: property._id, status: 'pending' }),
        NestizOutbox.countDocuments({ propertyId: property._id, status: 'failed' }),
        NestizOutbox.findOne({ propertyId: property._id, lastError: { $exists: true, $ne: null } })
            .sort({ updatedAt: -1 }).select('lastError').lean<{ lastError?: string } | null>(),
    ]);

    return {
        propertyId: String(property._id),
        title: property.title,
        nestizEnabled: Boolean(property.nestizEnabled),
        ...(property.nestizType ? { nestizType: property.nestizType } : {}),
        ...(property.nestizCurrency ? { nestizCurrency: property.nestizCurrency } : {}),
        ...(property.nestizPropertyId ? { nestizPropertyId: property.nestizPropertyId } : {}),
        ...(property.nestizMode ? { storedMode: property.nestizMode } : {}),
        ...(mode ? { currentMode: mode } : {}),
        modeMatches: Boolean(mode && property.nestizMode === mode),
        roomTypes: rows.map((row: any) => {
            const liveUnitCount = units.filter((unit) => roomTypeSlug(unit.type) === row.unitTypeSlug).length;
            return {
                id: String(row._id),
                label: row.unitTypeLabel,
                slug: row.unitTypeSlug,
                ...(row.nestizListingId ? { nestizListingId: row.nestizListingId } : {}),
                ...(row.nestizMode ? { storedMode: row.nestizMode } : {}),
                modeMatches: Boolean(mode && row.nestizMode === mode),
                ...(row.units !== undefined ? { units: row.units } : {}),
                liveUnitCount,
                // Sold whole, the platforms are meant to see one unit.
                unitsDrifted: liveUnitCount > 0 && row.units !== (row.soldWhole ? 1 : liveUnitCount),
                soldWhole: Boolean(row.soldWhole),
                ...(row.maxGuestsOverride !== undefined ? { maxGuests: row.maxGuestsOverride } : {}),
                ...(row.otaRateUSD !== undefined ? { otaRateUSD: row.otaRateUSD } : {}),
                ...(row.otaMinStay !== undefined ? { otaMinStay: row.otaMinStay } : {}),
                ready: typeof row.otaRateUSD === 'number' && row.otaRateUSD > 0 && Boolean(row.nestizListingId),
                ...(row.calendarPushedThrough ? { calendarPushedThrough: row.calendarPushedThrough } : {}),
                ...(row.lastCalendarPushAt ? { lastCalendarPushAt: row.lastCalendarPushAt } : {}),
                channels: (row.channels ?? []).map((channel: any) => ({
                    channel: channel.channel,
                    ...(channel.status ? { status: channel.status } : {}),
                    ...(channel.hotelId ? { hotelId: channel.hotelId } : {}),
                    ...(channel.optionId ? { optionId: channel.optionId } : {}),
                    ...(channel.lastError ? { lastError: channel.lastError } : {}),
                })),
            };
        }),
        outbox: {
            pending, failed,
            ...(lastFailure?.lastError ? { lastError: lastFailure.lastError } : {}),
        },
        ...(checklist ? { checklist } : {}),
    };
}
