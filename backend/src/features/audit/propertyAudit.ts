import type { Request } from 'express';
import { actorFrom, diffFields, formatValue, plain, recordAudit, type FieldSpec } from './audit';

// Property settings, rooms, calendar links and owner access.

type Doc = unknown;
const P = (d: Doc) => plain(d) ?? {};

const PROPERTY_FIELDS: FieldSpec[] = [
    { key: 'title', label: 'Name' },
    { key: 'location', label: 'Location' },
    { key: 'description', label: 'Description' },
    { key: 'type', label: 'Property type' },
    { key: 'rating', label: 'Rating' },
    { key: 'price', label: 'Price' },
    { key: 'units', label: 'Number of units' },
    { key: 'status', label: 'Status' },
    { key: 'icalUrl', label: 'Booking.com calendar link', format: (v) => maskLink(v) },
    { key: 'mealPlanEnabled', label: 'Meal plans' },
    { key: 'images', label: 'Photos', format: (v) => (Array.isArray(v) ? `${v.length} photo(s)` : formatValue(v)) },
];

const UNIT_FIELDS: FieldSpec[] = [
    { key: 'name', label: 'Room name' },
    { key: 'type', label: 'Room type' },
    { key: 'status', label: 'Status' },
    { key: 'pricePerNight', label: 'Price per night (LKR)' },
    { key: 'capacity', label: 'Capacity' },
    { key: 'icalUrl', label: 'Booking.com calendar link', format: (v) => maskLink(v) },
];

export function auditPropertyCreated(req: Request, property: Doc): void {
    const p = P(property);
    recordAudit({
        propertyId: p._id,
        category: 'property',
        action: 'property.created',
        summary: `Created the property "${String(p.title ?? '')}"`,
        actor: actorFrom(req),
        target: { type: 'property', id: p._id, label: String(p.title ?? '') },
        changes: diffFields(null, p, PROPERTY_FIELDS),
    });
}

export function auditPropertyUpdated(req: Request, before: Doc, after: Doc, what?: string): void {
    const b = P(before);
    const a = P(after);
    const changes = diffFields(b, a, PROPERTY_FIELDS);
    if (changes.length === 0 && !what) return;
    recordAudit({
        propertyId: a._id ?? b._id,
        category: 'property',
        action: 'property.updated',
        summary: what ?? 'Changed property settings',
        actor: actorFrom(req),
        target: { type: 'property', id: a._id ?? b._id, label: String(a.title ?? b.title ?? '') },
        changes,
    });
}

export function auditUnitsCreated(req: Request, propertyId: unknown, units: Doc[]): void {
    if (units.length === 0) return;
    const list = units.map(P);
    const names = list.map((u) => String(u.name ?? '')).filter(Boolean);
    const type = list[0]?.type ? ` (${String(list[0].type)})` : '';
    recordAudit({
        propertyId,
        category: 'property',
        action: 'rooms.created',
        summary: units.length === 1
            ? `Added room ${names[0] ?? ''}${type}`
            : `Added ${units.length} rooms${type}: ${names.slice(0, 10).join(', ')}${names.length > 10 ? '…' : ''}`,
        actor: actorFrom(req),
        target: { type: 'unit', ...(units.length === 1 ? { id: list[0]!._id, label: names[0] } : {}) },
    });
}

export function auditUnitUpdated(req: Request, before: Doc, after: Doc): void {
    const b = P(before);
    const a = P(after);
    const changes = diffFields(b, a, UNIT_FIELDS);
    if (changes.length === 0) return;
    const renamed = changes.length === 1 && changes[0]!.field === 'Room name';
    recordAudit({
        propertyId: a.propertyId ?? b.propertyId,
        category: 'property',
        action: 'rooms.updated',
        summary: renamed
            ? `Renamed room ${String(b.name ?? '')} to ${String(a.name ?? '')}`
            : `Changed room ${String(a.name ?? b.name ?? '')}`,
        actor: actorFrom(req),
        target: { type: 'unit', id: a._id ?? b._id, label: String(a.name ?? b.name ?? '') },
        changes,
    });
}

export function auditUnitsDeleted(req: Request, propertyId: unknown, units: Doc[], roomType?: string): void {
    if (units.length === 0) return;
    const names = units.map((u) => String(P(u).name ?? '')).filter(Boolean);
    recordAudit({
        propertyId,
        category: 'property',
        action: 'rooms.deleted',
        summary: roomType
            ? `Deleted room type ${roomType} (${units.length} room${units.length === 1 ? '' : 's'}: ${names.slice(0, 10).join(', ')})`
            : `Deleted room ${names[0] ?? ''}`,
        actor: actorFrom(req),
        target: { type: 'unit', ...(units.length === 1 ? { id: P(units[0])._id, label: names[0] } : {}) },
    });
}

const RATE_LABELS: Record<string, string> = {
    RO: 'Room only', BB: 'Bed & breakfast', HB: 'Half board', FB: 'Full board',
    extraBed: 'Extra bed', extraBB: 'Extra person BB', extraHB: 'Extra person HB', extraFB: 'Extra person FB',
};

/** The Lemas rate card (not what platforms sell - that is the rates page). */
export function auditUnitRatesChanged(req: Request, propertyId: unknown, before: Doc[], after: Doc[], currency: string): void {
    if (after.length === 0) return;
    const card = (d: Doc) => ((P(d).rateCard as Record<string, Record<string, unknown>> | undefined)?.[currency]) ?? {};
    const b = card(before[0]);
    const a = card(after[0]);
    const fields: FieldSpec[] = Object.keys(RATE_LABELS).map((k) => ({
        key: k, label: `${RATE_LABELS[k]} (${currency})`,
    }));
    const changes = diffFields(b, a, fields);
    if (changes.length === 0) return;
    const type = P(after[0]).type ? String(P(after[0]).type) : `${after.length} rooms`;
    recordAudit({
        propertyId,
        category: 'rates',
        action: 'rates.rate-card',
        summary: `Changed the ${currency} rate card for ${type}`,
        actor: actorFrom(req),
        target: { type: 'unit', label: type },
        changes,
    });
}

/**
 * A calendar link, shortened to its site and last few characters. The full
 * link is a private key to the calendar - anyone holding it can read the
 * bookings - so the log keeps only enough to tell two links apart.
 */
export function maskLink(value: unknown): string | null {
    const s = formatValue(value);
    if (!s) return null;
    try {
        const u = new URL(s);
        return `${u.host}/…${s.slice(-6)}`;
    } catch {
        return `…${s.slice(-6)}`;
    }
}

export function auditCalendarLink(req: Request, propertyId: unknown, channel: string, roomName: string | null, from: unknown, to: unknown): void {
    const was = maskLink(from);
    const now = maskLink(to);
    if (was === now) return;
    recordAudit({
        propertyId,
        category: 'channel',
        action: 'channel.calendar-link',
        summary: `${now ? (was ? 'Changed' : 'Added') : 'Removed'} the ${channel} calendar link${roomName ? ` for ${roomName}` : ''}`,
        actor: actorFrom(req),
        target: { type: 'channel', label: channel },
        changes: [{ field: `${channel} calendar link`, from: was, to: now }],
    });
}

/**
 * Owner access is per person, but the log is per property: each property
 * that gained or lost an owner gets its own line.
 */
export function auditOwnerAccess(
    req: Request,
    email: string,
    beforeIds: unknown[],
    afterIds: unknown[],
    note?: string,
): void {
    const b = new Set(beforeIds.map(String));
    const a = new Set(afterIds.map(String));
    const actor = actorFrom(req);
    for (const id of a) {
        if (b.has(id)) {
            if (note) {
                recordAudit({
                    propertyId: id, category: 'property', action: 'owner.updated',
                    summary: `${note} for owner ${email}`, actor, target: { type: 'owner', label: email },
                });
            }
            continue;
        }
        recordAudit({
            propertyId: id, category: 'property', action: 'owner.granted',
            summary: `Gave owner ${email} access to this property`, actor, target: { type: 'owner', label: email },
        });
    }
    for (const id of b) {
        if (a.has(id)) continue;
        recordAudit({
            propertyId: id, category: 'property', action: 'owner.revoked',
            summary: `Removed owner ${email}'s access to this property`, actor, target: { type: 'owner', label: email },
        });
    }
}
