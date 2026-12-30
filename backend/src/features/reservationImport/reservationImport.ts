// Bringing a platform's existing reservations into Lemas from its own list.
//
// Needed at go-live, for the reservations made before the property was
// connected. Booking.com sends those again on request (Import bookings in the
// channel manager); Agoda never does, and some properties are not on the
// channel manager at all. So the platform's list is read (bookingComPdf.ts
// for Booking.com's PDF, csvReservations.ts for any platform's CSV)
// and turned into bookings here, in two steps:
//
//   preview  - what each row would become, saving nothing
//   commit   - the same decision, worked out again, then saved
//
// Worked out again rather than trusted from the preview, because the
// calendar may have moved in between. And never twice: a row is matched to
// what Lemas already has by the platform's booking number first, then - for
// reservations an iCal feed brought in with no name and no number - by the
// same platform, dates and room type.

import type { Types } from 'mongoose';
import Booking from '../bookings/Booking';
import Property from '../properties/property';
import Unit from '../properties/Unit';
import { roomTypeSlug } from '../properties/directIcalExport';
import NestizRoomType from '../nestiz/NestizRoomType';
import { unitsOfType, syncCompanionsFor } from '../nestiz/nestizWholeUnit';
import { onBookingChanged } from '../nestiz/nestizBookingHooks';
import { linkSameReservation } from '../bookings/sameReservation';
import { auditBookingCreated, auditBookingUpdated } from '../audit/bookingAudit';
import type { AuditActor } from '../audit/audit';
import PlatformRoomName from './PlatformRoomName';
import type { BookingComRow } from './bookingComPdf';

const DAY_MS = 24 * 60 * 60 * 1000;
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

export const IMPORT_SOURCES = ['booking.com', 'agoda', 'expedia'] as const;
export type ImportSource = (typeof IMPORT_SOURCES)[number];
const LABELS: Record<ImportSource, string> = { 'booking.com': 'Booking.com', agoda: 'Agoda', expedia: 'Expedia' };
export const platformLabel = (source: ImportSource) => LABELS[source];

export type ImportAction =
    | 'add'                // new, and there is room
    | 'fill-in'            // Lemas has it from a calendar feed, without the guest; details are added
    | 'exists'             // Lemas already has it
    | 'cancelled'          // cancelled or no-show on the platform; nothing to do
    | 'cancelled-on-platform' // cancelled there, still live in Lemas - someone should look
    | 'past'               // already checked out
    | 'needs-room-type'    // which Lemas room type this is has not been said yet
    | 'no-room'            // not enough free rooms of that type
    | 'unreadable';        // dates could not be read

export type PreviewRow = BookingComRow & {
    action: ImportAction;
    message: string;
    unitType: string | null;
    /** Rooms it would go in, by name. */
    rooms_planned: string[];
    /** The Lemas booking it matched, for exists / fill-in / cancelled-on-platform. */
    matchedBookingId?: string;
};

export type RoomNameChoice = { name: string; unitType: string | null; remembered: boolean };

export type Preview = {
    rows: PreviewRow[];
    roomNames: RoomNameChoice[];
    /** Lemas room types to choose from. */
    unitTypes: { unitType: string; rooms: number; soldWhole: boolean }[];
    counts: Partial<Record<ImportAction, number>>;
};

const isActive = (status: unknown) => !/^cancel/i.test(String(status ?? ''));
const sourcePattern = (source: ImportSource) => (source === 'booking.com' ? /^booking(\.com)?$/i : new RegExp(`^${source}$`, 'i'));

type UnitRow = { _id: Types.ObjectId; name?: string; type?: string };

/**
 * What each row would become. `overrides` are room-type choices made on the
 * preview screen and not yet saved.
 */
export async function previewImport(
    propertyId: string,
    source: ImportSource,
    rows: BookingComRow[],
    overrides: Record<string, string> = {},
    today: Date = new Date(),
): Promise<Preview> {
    const property = await Property.findById(propertyId).select('_id').lean();
    if (!property) throw new Error('Property not found');
    const label = platformLabel(source);

    const units = await Unit.find({ propertyId, status: 'Active' }).select('_id name type').lean<UnitRow[]>();
    const typeLabels = [...new Map(units.filter((u) => u.type).map((u) => [roomTypeSlug(u.type), String(u.type)])).values()];
    const soldWholeSlugs = new Set(
        (await NestizRoomType.find({ propertyId, soldWhole: true }).select('unitTypeSlug').lean<{ unitTypeSlug: string }[]>())
            .map((r) => r.unitTypeSlug),
    );
    const unitTypes = typeLabels.map((t) => ({
        unitType: t,
        rooms: units.filter((u) => roomTypeSlug(u.type) === roomTypeSlug(t)).length,
        soldWhole: soldWholeSlugs.has(roomTypeSlug(t) ?? ''),
    }));

    // Room names: what was chosen on screen, else what was remembered, else
    // an exact match with a Lemas room type.
    const remembered = new Map(
        (await PlatformRoomName.find({ propertyId, source }).lean<{ name: string; unitType: string }[]>())
            .map((r) => [r.name.toLowerCase(), r.unitType]),
    );
    const names = [...new Set(rows.map((r) => r.roomName).filter(Boolean))];
    const roomNames: RoomNameChoice[] = names.map((name) => {
        const chosen = overrides[name];
        const saved = remembered.get(name.toLowerCase());
        const exact = typeLabels.find((t) => t.toLowerCase() === name.toLowerCase());
        const valid = (t: string | undefined) => (t && typeLabels.includes(t) ? t : undefined);
        return { name, unitType: valid(chosen) ?? valid(saved) ?? exact ?? null, remembered: Boolean(valid(saved)) };
    });
    const typeFor = (name: string) => roomNames.find((r) => r.name === name)?.unitType ?? null;

    // Rooms taken, per unit, as nights - including the ones this import
    // itself is about to fill, so two rows cannot be given the same room.
    const from = rows.reduce((min, r) => (r.checkIn && r.checkIn < min ? r.checkIn : min), '9999-12-31');
    const to = rows.reduce((max, r) => (r.checkOut && r.checkOut > max ? r.checkOut : max), '0000-01-01');
    const existing = from <= to
        ? await Booking.find({
            propertyId,
            status: { $not: /^cancel/i },
            checkIn: { $lt: day(to) },
            checkOut: { $gt: day(from) },
        }).select('unitId checkIn checkOut').lean<{ unitId?: Types.ObjectId; checkIn: Date; checkOut: Date }[]>()
        : [];
    const taken: { unitId: string; checkIn: number; checkOut: number }[] = existing
        .filter((b) => b.unitId)
        .map((b) => ({ unitId: String(b.unitId), checkIn: b.checkIn.getTime(), checkOut: b.checkOut.getTime() }));
    const isFree = (unitId: string, a: number, b: number) => !taken.some((t) => t.unitId === unitId && t.checkIn < b && t.checkOut > a);

    const todayIso = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())).toISOString().slice(0, 10);
    const out: PreviewRow[] = [];

    for (const row of rows) {
        const unitType = typeFor(row.roomName);
        const base = { ...row, unitType, rooms_planned: [] as string[] };
        const say = (action: ImportAction, message: string, extra: Partial<PreviewRow> = {}) => out.push({ ...base, action, message, ...extra });

        if (!row.checkIn || !row.checkOut || row.checkOut <= row.checkIn) { say('unreadable', 'Its dates could not be read'); continue; }

        const byNumber = await Booking.find({ propertyId, otaReservationCode: row.bookingNumber, wholeUnitOf: null })
            .select('_id status guestName').lean<{ _id: Types.ObjectId; status?: string; guestName?: string }[]>();
        const liveMatch = byNumber.find((b) => isActive(b.status));
        if (row.status === 'cancelled' || row.status === 'no-show') {
            if (liveMatch) {
                say('cancelled-on-platform', `${row.statusText} on ${label}, but still booked in Lemas - cancel it there if the guest is not coming`,
                    { matchedBookingId: String(liveMatch._id) });
            } else say('cancelled', `${row.statusText} on ${label} - nothing to add`);
            continue;
        }
        if (liveMatch) {
            say('exists', 'Already in Lemas', { matchedBookingId: String(liveMatch._id) });
            continue;
        }
        // Only cancelled copies in Lemas (removed with the bin button, which
        // keeps the record), while the platform says the guest is still
        // coming. The platform is right about that, so it can be added again.
        const cancelledHere = byNumber.length > 0;
        if (row.checkOut <= todayIso) { say('past', 'Already checked out'); continue; }
        if (!unitType) { say('needs-room-type', `Choose which Lemas room type "${row.roomName}" is`); continue; }

        const slug = roomTypeSlug(unitType)!;
        const typeUnits = units.filter((u) => roomTypeSlug(u.type) === slug);
        const typeIds = new Set(typeUnits.map((u) => String(u._id)));

        // A calendar-feed copy: same platform, same dates, no number, in this
        // room type. Filled in rather than added again.
        const feedCopy = await Booking.findOne({
            propertyId,
            source: sourcePattern(source),
            checkIn: day(row.checkIn),
            checkOut: day(row.checkOut),
            status: { $not: /^cancel/i },
            wholeUnitOf: null,
            $or: [{ otaReservationCode: null }, { otaReservationCode: '' }],
        }).select('_id unitId').lean<{ _id: Types.ObjectId; unitId?: Types.ObjectId } | null>();
        if (feedCopy && (!feedCopy.unitId || typeIds.has(String(feedCopy.unitId)))) {
            say('fill-in', 'Lemas has this stay from the calendar feed without the guest - the details will be added', { matchedBookingId: String(feedCopy._id) });
            continue;
        }

        const a = day(row.checkIn).getTime();
        const b = day(row.checkOut).getTime();
        const ordered = (await unitsOfType(propertyId, slug)).map(String).filter((id) => typeIds.has(id));
        const soldWhole = soldWholeSlugs.has(slug);
        // Sold whole (a villa): the platform's one "room" is every room of the type.
        const needed = soldWhole ? ordered.length : row.rooms;
        const free = ordered.filter((id) => isFree(id, a, b));
        if (free.length < needed || needed === 0) {
            say('no-room', soldWhole
                ? `The ${unitType} is sold whole, and ${ordered.length - free.length} of its ${ordered.length} rooms are already booked for these dates`
                : `Needs ${needed} ${unitType}${needed > 1 ? 's' : ''}, ${free.length} free for these dates`);
            continue;
        }
        const chosen = free.slice(0, needed);
        for (const id of chosen) taken.push({ unitId: id, checkIn: a, checkOut: b });
        const nameOf = (id: string) => String(typeUnits.find((u) => String(u._id) === id)?.name ?? '?');
        const what = soldWhole ? `the whole ${unitType}` : '';
        say('add', cancelledHere
            ? `Cancelled in Lemas earlier, but still booked on ${label} - it will be added again${what ? ` (${what})` : ''}`
            : soldWhole ? `New - ${what}` : 'New', { rooms_planned: chosen.map(nameOf) });
    }

    const counts: Partial<Record<ImportAction, number>> = {};
    for (const r of out) counts[r.action] = (counts[r.action] ?? 0) + 1;
    return { rows: out, roomNames, unitTypes, counts };
}

export type CommitResult = { added: number; filledIn: number; bookingIds: string[]; skipped: { bookingNumber: string; reason: string }[] };

/**
 * Saves the rows the preview said to add or fill in, among those chosen.
 * Re-runs the preview first, so nothing is added that has since become a
 * duplicate or lost its room.
 */
export async function commitImport(
    propertyId: string,
    source: ImportSource,
    rows: BookingComRow[],
    overrides: Record<string, string>,
    selected: string[],
    actor: AuditActor,
    createdBy?: string,
): Promise<CommitResult> {
    const preview = await previewImport(propertyId, source, rows, overrides);
    const want = new Set(selected);
    const result: CommitResult = { added: 0, filledIn: 0, bookingIds: [], skipped: [] };

    // Remember the room names chosen, for next time.
    for (const choice of preview.roomNames) {
        if (!choice.unitType) continue;
        await PlatformRoomName.updateOne(
            { propertyId, source, name: choice.name },
            { $set: { unitType: choice.unitType } },
            { upsert: true },
        );
    }

    const units = await Unit.find({ propertyId }).select('_id name').lean<UnitRow[]>();
    const unitByName = new Map(units.map((u) => [String(u.name), u._id]));
    const label = platformLabel(source);
    const stamp = new Date().toISOString().slice(0, 10);

    for (const row of preview.rows) {
        if (!want.has(row.bookingNumber)) continue;
        if (row.action !== 'add' && row.action !== 'fill-in') {
            result.skipped.push({ bookingNumber: row.bookingNumber, reason: row.message });
            continue;
        }
        const nights = Math.max(1, Math.round((day(row.checkOut).getTime() - day(row.checkIn).getTime()) / DAY_MS));
        const guests = (row.adults ?? 0) + (row.children ?? 0) || undefined;
        const note = `Imported from the ${label} reservation list on ${stamp}.`
            + (row.bookedOn ? ` Booked on ${row.bookedOn}.` : '')
            + (row.commission !== null ? ` Commission ${row.currency ?? ''} ${row.commission}.` : '');
        const money = row.price !== null
            ? { currency: row.currency ?? 'USD', totalPrice: row.price, amountUSD: row.currency === 'USD' || !row.currency ? row.price : null }
            : {};

        if (row.action === 'fill-in' && row.matchedBookingId) {
            const before = await Booking.findById(row.matchedBookingId).lean();
            if (!before) continue;
            const set: Record<string, unknown> = {
                guestName: row.guestName, otaReservationCode: row.bookingNumber,
                ...(guests ? { guests } : {}),
                ...(row.price !== null ? { ...money, pricePerNight: row.price / nights } : {}),
                notes: [((before as { notes?: string }).notes ?? '').trim(), note].filter(Boolean).join('\n'),
            };
            await Booking.updateOne({ _id: row.matchedBookingId }, { $set: set });
            auditBookingUpdated(actor, before as never, { ...before, ...set } as never, `matched to the ${label} reservation list`);
            result.filledIn++;
            result.bookingIds.push(row.matchedBookingId);
            continue;
        }

        // One booking per room. A sold-whole room type gets one booking - its
        // other rooms are blocked by companions - so only the first is used.
        const soldWhole = preview.unitTypes.find((t) => t.unitType === row.unitType)?.soldWhole;
        const roomNames = soldWhole ? row.rooms_planned.slice(0, 1) : row.rooms_planned;
        const share = roomNames.length || 1;
        const created = [];
        for (const [i, roomName] of roomNames.entries()) {
            const unitId = unitByName.get(roomName);
            if (!unitId) continue;
            const doc = await Booking.create({
                propertyId,
                unitId,
                guestName: row.guestName,
                ...(i === 0 && guests ? { guests } : {}),
                checkIn: day(row.checkIn),
                checkOut: day(row.checkOut),
                source,
                status: 'Confirmed',
                otaReservationCode: row.bookingNumber,
                ...(row.price !== null
                    ? {
                        currency: row.currency ?? 'USD',
                        totalPrice: row.price / share,
                        pricePerNight: row.price / share / nights,
                        ...(money.amountUSD !== undefined && money.amountUSD !== null ? { amountUSD: money.amountUSD / share } : {}),
                    }
                    : {}),
                notes: note,
                ...(createdBy ? { createdBy } : {}),
            });
            created.push(doc);
        }
        if (created.length === 0) continue;
        if (created.length > 1) await linkSameReservation(propertyId, row.bookingNumber, day(row.checkIn), day(row.checkOut));
        auditBookingCreated(actor, created, { ...(created.length > 1 ? { group: true } : {}), why: `imported from the ${label} reservation list` });
        for (const doc of created) {
            // A villa's other rooms, then whatever the channel manager needs:
            // the platform does not know Lemas has this, so a connected
            // property gets it held like any booking entered by hand.
            await syncCompanionsFor(doc._id);
            await onBookingChanged(doc._id);
            result.bookingIds.push(String(doc._id));
        }
        result.added++;
    }
    return result;
}
