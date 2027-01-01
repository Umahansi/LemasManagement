// Room types the platforms sell whole (NestizRoomType.soldWhole).
//
// Victoria Hideout's villa is four bedrooms in Lemas - staff sell them one at
// a time to direct guests - but one "Deluxe Villa" for ten guests on
// Booking.com. Two rules make that safe:
//
//   1. Any of the rooms taken closes the villa on the platforms. The listing
//      has a single unit, and Lemas keeps a hold on it for every run of nights
//      in which at least one room is booked, released only when all of them
//      are free again. The holds are worked out from the bookings together,
//      not one per booking: two direct guests in two of the rooms would
//      otherwise need two holds on a listing with one unit, and Nestiz would
//      refuse the second.
//
//   2. A platform booking takes every room. It lands on one room like any
//      inbound reservation, and the others get a companion booking
//      (wholeUnitOf) so no one sells a bedroom of a villa a platform guest
//      has rented whole.
//
// The holds carry no guest - only "<room type> in use (Lemas)" - because all
// they say is that the villa cannot be sold.

import { randomUUID } from 'crypto';
import type { Types } from 'mongoose';
import Booking from '../bookings/Booking';
import Property from '../properties/property';
import Unit from '../properties/Unit';
import { isUnitAvailable } from '../properties/availability';
import { roomTypeSlug } from '../properties/directIcalExport';
import { linkSameReservation } from '../bookings/sameReservation';
import NestizRoomType from './NestizRoomType';
import NestizOccupancyHold from './NestizOccupancyHold';
import NestizOutbox from './NestizOutbox';
import { NestizError, type NestizClient } from './nestizClient';
import { isUsableInMode } from './nestizRules';
import { MAX_NESTIZ_NIGHTS } from './nestizLongStays';

const DAY_MS = 24 * 60 * 60 * 1000;
/** How far ahead holds are kept. Matches the longest calendar Nestiz takes. */
export const HOLD_WINDOW_DAYS = 730;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const isCancelled = (status: unknown) => /^cancel/i.test(String(status ?? ''));

export type Stay = { checkIn: Date; checkOut: Date };
export type HoldRange = { arrival: string; departure: string };
export type ExistingHold = HoldRange & { id: string; nestizBookingId?: string | null };

/** Lemas `source` -> Nestiz channel, for the iCal rule below. */
const SOURCE_TO_CHANNEL: Record<string, string> = {
    'booking.com': 'booking', booking: 'booking', bookingcom: 'booking',
    airbnb: 'airbnb', expedia: 'expedia', agoda: 'agoda',
};

// ---- pure ------------------------------------------------------------------

/** Every night of the stays, as ISO days, up to `until` (exclusive). */
function nightsOf(stays: Stay[], until: string): Set<string> {
    const nights = new Set<string>();
    const end = day(until).getTime();
    for (const s of stays) {
        const stop = Math.min(s.checkOut.getTime(), end);
        for (let t = s.checkIn.getTime(); t < stop; t += DAY_MS) nights.add(iso(new Date(t)));
    }
    return nights;
}

/**
 * The holds the villa needs: one per run of consecutive nights that any of
 * `ours` covers, minus nights a platform booking already takes (Nestiz counts
 * those itself, and a hold on top would be refused as sold out).
 *
 * Runs are cut at 90 nights, Nestiz's longest booking, counted from where the
 * run really starts - not from today - so the pieces stay the same from one
 * day to the next. A piece that has already ended is dropped; one that began
 * in the past keeps its real arrival, which `sameHold` allows for.
 */
export function occupancyRanges(ours: Stay[], platform: Stay[], today: Date, windowDays = HOLD_WINDOW_DAYS): HoldRange[] {
    const until = iso(new Date(today.getTime() + windowDays * DAY_MS));
    const taken = nightsOf(platform, until);
    const nights = [...nightsOf(ours, until)].filter((n) => !taken.has(n)).sort();

    const runs: { start: string; nights: number }[] = [];
    for (const n of nights) {
        const last = runs[runs.length - 1];
        if (last && iso(new Date(day(last.start).getTime() + last.nights * DAY_MS)) === n) last.nights++;
        else runs.push({ start: n, nights: 1 });
    }

    const todayIso = iso(today);
    const ranges: HoldRange[] = [];
    for (const run of runs) {
        for (let offset = 0; offset < run.nights; offset += MAX_NESTIZ_NIGHTS) {
            const from = new Date(day(run.start).getTime() + offset * DAY_MS);
            const length = Math.min(MAX_NESTIZ_NIGHTS, run.nights - offset);
            const range = { arrival: iso(from), departure: iso(new Date(from.getTime() + length * DAY_MS)) };
            if (range.departure > todayIso) ranges.push(range);
        }
    }
    return ranges;
}

/**
 * Whether a hold already in Nestiz is the one this range needs. Past nights do
 * not count: Nestiz skips them, so a hold made yesterday from yesterday and one
 * that would be made today from today cover exactly the same.
 */
export function sameHold(a: HoldRange, b: HoldRange, todayIso: string): boolean {
    const from = (r: HoldRange) => (r.arrival < todayIso ? todayIso : r.arrival);
    return a.departure === b.departure && from(a) === from(b);
}

/**
 * What to change so Nestiz holds exactly `desired`. Holds that have already
 * ended are left alone: they are history, and releasing a past night achieves
 * nothing.
 */
export function planHolds(desired: HoldRange[], existing: ExistingHold[], todayIso: string) {
    const live = existing.filter((h) => h.departure > todayIso);
    const keep: ExistingHold[] = [];
    const create: HoldRange[] = [];
    const used = new Set<string>();
    for (const range of desired) {
        const match = live.find((h) => !used.has(h.id) && sameHold(h, range, todayIso));
        if (match) { used.add(match.id); keep.push(match); } else create.push(range);
    }
    const cancel = live.filter((h) => !used.has(h.id));
    return { keep, create, cancel };
}

// ---- which bookings count --------------------------------------------------

type BookingRow = {
    _id: Types.ObjectId;
    unitId?: Types.ObjectId;
    checkIn: Date;
    checkOut: Date;
    status?: string;
    source?: string;
    icalUid?: string;
    nestizBookingId?: string;
    nestizBookingIds?: string[];
    nestizListingId?: string;
    otaReservationCode?: string;
    wholeUnitOf?: Types.ObjectId;
};

/** Same test as nestizOutbound's weOwnTheNestizBooking, kept local to avoid a cycle. */
const weCreatedIt = (b: BookingRow) =>
    Boolean(b.nestizListingId) || (Boolean(b.otaReservationCode) && String(b.otaReservationCode) === String(b._id));

/** Booked on a platform (Booking.com, Agoda...), however it reached Lemas. */
export const isPlatformSource = (source: unknown) => Boolean(SOURCE_TO_CHANNEL[String(source ?? '').trim().toLowerCase()]);

/** A reservation that came in from a platform through Nestiz. Nestiz already counts it. */
export const isPlatformBooking = (b: BookingRow) => Boolean(b.nestizBookingId) && !weCreatedIt(b);

export async function unitsOfType(propertyId: unknown, slug: string): Promise<Types.ObjectId[]> {
    const units = await Unit.find({ propertyId: propertyId as Types.ObjectId, status: 'Active' }).select('_id name type')
        .lean<{ _id: Types.ObjectId; name?: string; type?: string }[]>();
    return units
        .filter((u) => roomTypeSlug(u.type) === slug)
        // By name, so "Deluxe Villa 1" is the room a platform booking lands on.
        .sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? ''), undefined, { numeric: true }))
        .map((u) => u._id);
}

// ---- keeping the holds right -----------------------------------------------

export type OccupancyResult = {
    kept: number;
    created: number;
    cancelled: number;
    /** Per-booking holds from before the room type was sold whole, now replaced. */
    released: number;
    /** Ranges a platform had already sold - the villa may be double-booked. */
    conflicts: HoldRange[];
    skipped?: string;
};

const emptyResult = (skipped?: string): OccupancyResult => ({
    kept: 0, created: 0, cancelled: 0, released: 0, conflicts: [], ...(skipped ? { skipped } : {}),
});

/** A cancel that finds nothing to cancel has nothing left to do. */
async function cancelQuietly(client: NestizClient, id: string, key: string): Promise<void> {
    try {
        await client.cancelBooking(id, key);
    } catch (error) {
        if (error instanceof NestizError && error.status === 404) return;
        throw error;
    }
}

/**
 * Brings Nestiz's holds for one room type into line with Lemas's bookings.
 * Safe to run at any time and as often as wanted: it reads what should be
 * held, compares it with what is, and changes only the difference.
 */
export async function syncOccupancyHolds(
    client: NestizClient,
    roomTypeId: Types.ObjectId | string,
    today: Date,
): Promise<OccupancyResult> {
    // One run at a time per room type. Two at once would each see no hold
    // and each create one, and the second - refused, the listing having one
    // unit - would be reported as a double booking that is not there.
    return withLock(String(roomTypeId), () => syncOccupancyHoldsNow(client, roomTypeId, today));
}

const locks = new Map<string, Promise<void>>();
async function withLock<T>(key: string, work: () => Promise<T>): Promise<T> {
    const before = locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const mine = before.then(() => new Promise<void>((resolve) => { release = resolve; }));
    locks.set(key, mine);
    await before;
    try {
        return await work();
    } finally {
        release();
        if (locks.get(key) === mine) locks.delete(key);
    }
}

async function syncOccupancyHoldsNow(
    client: NestizClient,
    roomTypeId: Types.ObjectId | string,
    today: Date,
): Promise<OccupancyResult> {
    const roomType = await NestizRoomType.findById(roomTypeId);
    if (!roomType) return emptyResult('room type not found');
    const todayIso = iso(today);
    const existing = await NestizOccupancyHold.find({ roomTypeId: roomType._id });

    const property = await Property.findById(roomType.propertyId)
        .select('title nestizEnabled nestizMode nestizPropertyId')
        .lean<{ _id: Types.ObjectId; nestizEnabled?: boolean; nestizMode?: string; nestizPropertyId?: string } | null>();
    if (!property?.nestizEnabled || !roomType.nestizListingId) return emptyResult('not on the channel manager');
    const mode = roomType.nestizMode as 'test' | 'live' | undefined;
    if (!mode || !isUsableInMode(property, property.nestizPropertyId, mode)) return emptyResult('listing not usable in this mode');

    const result = emptyResult();
    const unitIds = roomType.soldWhole ? await unitsOfType(property._id, roomType.unitTypeSlug) : [];
    const bookings = unitIds.length
        ? await Booking.find({
            propertyId: property._id,
            unitId: { $in: unitIds },
            status: { $not: /^cancel/i },
            checkOut: { $gt: today },
        }).lean<BookingRow[]>()
        : [];

    // A booking still holding the villa the old way - pushed on its own before
    // the room type was sold whole, or moved here from another room type. Its
    // own hold would block the shared one (the listing has one unit), so it is
    // released first and the shared hold covers its nights instead.
    for (const b of bookings) {
        if (!weCreatedIt(b)) continue;
        const ids = b.nestizBookingIds?.length ? b.nestizBookingIds : (b.nestizBookingId ? [b.nestizBookingId] : []);
        if (ids.length === 0) continue;
        for (const id of ids) await cancelQuietly(client, id, `release-${id}`);
        await Booking.updateOne({ _id: b._id }, { $unset: { nestizBookingId: '', nestizBookingIds: '', nestizListingId: '' } });
        result.released += ids.length;
    }

    const connected = new Set((roomType.channels ?? []).filter((c: any) => c.status === 'connected').map((c: any) => c.channel));
    const ours: Stay[] = [];
    const platform: Stay[] = [];
    for (const b of bookings) {
        if (b.wholeUnitOf) continue;                     // a companion: its main booking speaks for it
        if (isPlatformBooking(b)) { platform.push(b); continue; }
        // An iCal import from a platform Nestiz now manages for this listing
        // arrives through Nestiz itself; holding it as well would be refused.
        const channel = SOURCE_TO_CHANNEL[String(b.source ?? '').trim().toLowerCase()];
        if (channel && b.icalUid && connected.has(channel)) continue;
        ours.push(b);
    }

    const desired = roomType.soldWhole ? occupancyRanges(ours, platform, today) : [];
    const plan = planHolds(
        desired,
        existing.map((h) => ({ id: String(h._id), arrival: h.arrival, departure: h.departure, nestizBookingId: h.nestizBookingId ?? null })),
        todayIso,
    );
    result.kept = plan.keep.length;

    // Releases before creates: with a single unit, a new hold overlapping one
    // that is about to go would be refused as sold out.
    for (const hold of plan.cancel) {
        const row = existing.find((h) => String(h._id) === hold.id)!;
        let id = row.nestizBookingId;
        if (!id) {
            // The create's answer was lost. Replaying it with the same key
            // returns the hold if it was made, or makes it now - either way
            // there is then an id to cancel.
            try {
                const replay = await client.createBooking(holdBody(row.listingId, row, roomType.unitTypeLabel, String(row._id), todayIso), row.idempotencyKey);
                id = replay?.id ? String(replay.id) : undefined;
            } catch (error) {
                if (!(error instanceof NestizError && error.code === 'not_available')) throw error;
            }
        }
        if (id) await cancelQuietly(client, id, `cancel-${row.idempotencyKey}`);
        await NestizOccupancyHold.deleteOne({ _id: row._id });
        result.cancelled++;
    }

    for (const range of plan.create) {
        const row = await NestizOccupancyHold.create({
            propertyId: property._id, roomTypeId: roomType._id, listingId: roomType.nestizListingId,
            arrival: range.arrival, departure: range.departure, idempotencyKey: randomUUID(),
        });
        try {
            const created = await client.createBooking(holdBody(roomType.nestizListingId, range, roomType.unitTypeLabel, String(row._id), todayIso), row.idempotencyKey);
            await NestizOccupancyHold.updateOne({ _id: row._id }, { $set: { nestizBookingId: String(created.id) } });
            result.created++;
        } catch (error) {
            if (error instanceof NestizError && error.code === 'not_available') {
                // A platform sold one of these nights before the hold got
                // there. Lemas has a guest in the villa and so, now, does the
                // platform - someone has to sort it out with one of them.
                await NestizOccupancyHold.deleteOne({ _id: row._id });
                result.conflicts.push(range);
                await flagClash(property._id, unitIds, range, roomType.unitTypeLabel);
                continue;
            }
            throw error;
        }
    }
    return result;
}

function holdBody(listingId: string, range: HoldRange, label: string, holdId: string, todayIso: string) {
    return {
        listing_id: listingId,
        // Nestiz refuses a stay that began in the past.
        arrival: range.arrival < todayIso ? todayIso : range.arrival,
        departure: range.departure,
        adults: 1,
        guest_name: `${label} in use (Lemas)`,
        // Comes back as ota_reservation_code, which is how the echo of this
        // hold is recognised and not imported as a booking.
        reference: `${HOLD_REFERENCE_PREFIX}${holdId}`,
    };
}

export const HOLD_REFERENCE_PREFIX = 'hold:';

async function flagClash(propertyId: unknown, unitIds: Types.ObjectId[], range: HoldRange, label: string): Promise<void> {
    await Booking.updateMany({
        propertyId,
        unitId: { $in: unitIds },
        status: { $not: /^cancel/i },
        checkIn: { $lt: day(range.departure) },
        checkOut: { $gt: day(range.arrival) },
        wholeUnitOf: null,
    } as any, {
        $set: {
            needsAttention: true,
            attentionReason: `The ${label} could not be closed on the platforms for ${range.arrival} - ${range.departure}: `
                + `a platform had already sold it. Check for a double booking.`,
        },
    });
}

/** Whether a Nestiz booking is one of our occupancy holds coming back to us. */
export async function isOccupancyHold(nestizBookingId: string, reference?: string | null): Promise<boolean> {
    if (reference && String(reference).startsWith(HOLD_REFERENCE_PREFIX)) return true;
    return Boolean(await NestizOccupancyHold.exists({ nestizBookingId }));
}

// ---- triggering ------------------------------------------------------------

/**
 * Queues a re-check of every sold-whole room type of a property. Called after
 * any booking change: cheap when nothing moved, because the run only touches
 * Nestiz for a difference. A check already waiting covers this one too.
 */
export async function queueOccupancyForProperty(propertyId: unknown): Promise<number> {
    if (!propertyId) return 0;
    const roomTypes = await NestizRoomType.find({ propertyId, soldWhole: true, nestizListingId: { $ne: null } })
        .select('_id propertyId').lean<{ _id: Types.ObjectId; propertyId: Types.ObjectId }[]>();
    let queued = 0;
    for (const rt of roomTypes) {
        const waiting = await NestizOutbox.exists({ kind: 'occupancy.sync', roomTypeId: rt._id, status: 'pending', attempts: 0 });
        if (waiting) continue;
        await NestizOutbox.create({
            kind: 'occupancy.sync', idempotencyKey: randomUUID(),
            payload: { roomTypeId: String(rt._id) }, propertyId: rt.propertyId, roomTypeId: rt._id,
        });
        queued++;
    }
    return queued;
}

/** Same, for the safety-net cron: runs every sold-whole room type now. */
export async function syncAllOccupancy(client: NestizClient, today: Date): Promise<OccupancyResult[]> {
    const roomTypes = await NestizRoomType.find({ soldWhole: true, nestizListingId: { $ne: null } }).select('_id').lean<{ _id: Types.ObjectId }[]>();
    const results: OccupancyResult[] = [];
    for (const rt of roomTypes) {
        try {
            results.push(await syncOccupancyHolds(client, rt._id, today));
        } catch (error) {
            console.error(`[nestiz] occupancy check for ${rt._id} failed:`, (error as Error).message);
        }
    }
    return results;
}

// ---- a platform booking takes every room -----------------------------------

/**
 * Gives a platform booking on a sold-whole room type a companion on every
 * other room of that type, and keeps them in step: same dates, cancelled with
 * it. A no-op for anything else.
 *
 * A room already taken by someone else cannot be given a companion; the main
 * booking is flagged instead, since the platform has sold a villa that is
 * partly occupied.
 */
export async function syncCompanionsFor(bookingId: unknown): Promise<{ created: number; updated: number; cancelled: number; clashes: number }> {
    const out = { created: 0, updated: 0, cancelled: 0, clashes: 0 };
    const main = await Booking.findById(bookingId).lean<BookingRow & { propertyId: Types.ObjectId; guestName?: string; guests?: number } | null>();
    if (!main || main.wholeUnitOf) return out;
    const companions = await Booking.find({ wholeUnitOf: main._id, status: { $not: /^cancel/i } })
        .lean<(BookingRow & { _id: Types.ObjectId })[]>();

    const cancelCompanions = async (rows: { _id: Types.ObjectId }[]) => {
        if (!rows.length) return;
        await Booking.updateMany({ _id: { $in: rows.map((r) => r._id) } }, { $set: { status: 'Cancelled', cancelledAt: new Date() } });
        out.cancelled += rows.length;
    };

    // Which room type, and is it sold whole? Judged from the room the main
    // booking sits on, or - for one that found no room free - from its listing.
    let roomType = null as Awaited<ReturnType<typeof NestizRoomType.findOne>>;
    if (main.unitId) {
        const unit = await Unit.findById(main.unitId).select('type').lean<{ type?: string } | null>();
        const slug = unit ? roomTypeSlug(unit.type) : undefined;
        if (slug) roomType = await NestizRoomType.findOne({ propertyId: main.propertyId, unitTypeSlug: slug });
    }
    // Any reservation from a platform, however it reached Lemas - through
    // the channel manager, imported from the platform's list, or typed in by
    // hand. A direct guest in one bedroom blocks only that bedroom.
    if (isCancelled(main.status) || !roomType?.soldWhole || !isPlatformSource(main.source)) {
        await cancelCompanions(companions);
        return out;
    }

    const unitIds = await unitsOfType(main.propertyId, roomType.unitTypeSlug);
    const wanted = unitIds.filter((u) => String(u) !== String(main.unitId));
    await cancelCompanions(companions.filter((c) => !wanted.some((u) => String(u) === String(c.unitId))));

    const clashes: string[] = [];
    for (const unitId of wanted) {
        const companion = companions.find((c) => String(c.unitId) === String(unitId));
        const free = await isUnitAvailable(unitId, main.checkIn, main.checkOut, companion ? String(companion._id) : undefined);
        if (!free) {
            clashes.push(String(unitId));
            if (companion) await cancelCompanions([companion]);
            continue;
        }
        if (companion) {
            if (companion.checkIn.getTime() !== main.checkIn.getTime() || companion.checkOut.getTime() !== main.checkOut.getTime()) {
                await Booking.updateOne({ _id: companion._id }, { $set: { checkIn: main.checkIn, checkOut: main.checkOut } });
                out.updated++;
            }
            continue;
        }
        await Booking.create({
            propertyId: main.propertyId,
            unitId,
            checkIn: main.checkIn,
            checkOut: main.checkOut,
            guestName: main.guestName ?? 'Platform guest',
            guests: 0,
            ...(main.source ? { source: main.source } : {}),
            status: 'Confirmed',
            currency: 'USD',
            totalPrice: 0,
            ...(main.otaReservationCode ? { otaReservationCode: main.otaReservationCode } : {}),
            wholeUnitOf: main._id,
            notes: `Blocked: part of ${main.guestName ?? 'a'} whole ${roomType.unitTypeLabel} booking from the platform. `
                + `Change or cancel that booking, not this one.`,
        });
        out.created++;
    }

    if (clashes.length) {
        out.clashes = clashes.length;
        await Booking.updateOne({ _id: main._id }, {
            $set: {
                needsAttention: true,
                attentionReason: `This platform booking is for the whole ${roomType.unitTypeLabel}, but ${clashes.length} of its rooms `
                    + `are already booked for these dates - possible double booking.`,
            },
        });
    }
    // One reservation, several rooms: listed and invoiced together.
    if (main.otaReservationCode) await linkSameReservation(main.propertyId, main.otaReservationCode, main.checkIn, main.checkOut);
    return out;
}

/**
 * syncCompanionsFor for every current and future booking on a room type.
 * Run when "sold whole" is switched: turning it on blocks the other rooms
 * for platform bookings already in Lemas, turning it off releases them.
 * Without it only bookings saved after the switch were covered.
 */
export async function syncCompanionsForType(
    propertyId: Types.ObjectId | string,
    slug: string,
    today: Date = new Date(),
): Promise<{ bookings: number; created: number; updated: number; cancelled: number; clashes: number }> {
    const total = { bookings: 0, created: 0, updated: 0, cancelled: 0, clashes: 0 };
    const unitIds = (await Unit.find({ propertyId }).select('_id type').lean<{ _id: Types.ObjectId; type?: string }[]>())
        .filter((u) => roomTypeSlug(u.type) === slug).map((u) => u._id);
    if (!unitIds.length) return total;
    const from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    const mains = await Booking.find({
        propertyId,
        unitId: { $in: unitIds },
        wholeUnitOf: null,
        status: { $not: /^cancel/i },
        checkOut: { $gt: from },
    }).sort({ checkIn: 1 }).select('_id').lean<{ _id: Types.ObjectId }[]>();
    for (const m of mains) {
        const r = await syncCompanionsFor(m._id);
        total.bookings++;
        total.created += r.created; total.updated += r.updated; total.cancelled += r.cancelled; total.clashes += r.clashes;
    }
    return total;
}
