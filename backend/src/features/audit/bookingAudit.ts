import type { Request } from 'express';
import {
    BOOKING_FIELDS, actorFrom, bookingLabel, bookingSnapshot, diffFields, plain, recordAudit,
    unitNames, type AuditActor, type AuditChange,
} from './audit';

// What the booking routes record. Each function is fire-and-forget: it looks
// up room names itself and swallows its own failures, so a route calls it
// after the save and moves on.

type Doc = unknown;

const idOf = (doc: Doc) => String((plain(doc) as { _id?: unknown } | null)?._id ?? '');
const unitIdOf = (doc: Doc) => (plain(doc) as { unitId?: unknown } | null)?.unitId;

function run(task: () => Promise<void>): void {
    task().catch((error) => console.error('[audit] booking entry failed', (error as Error)?.message));
}

/** The fields a new booking was created with, as from -> to pairs from nothing. */
function initialValues(snapshot: Record<string, unknown> | null): AuditChange[] {
    return diffFields(null, snapshot, BOOKING_FIELDS);
}

export function auditBookingCreated(
    req: Request | AuditActor,
    docs: Doc[],
    opts: { group?: boolean; why?: string } = {},
): void {
    const actor = 'kind' in req ? req : actorFrom(req);
    run(async () => {
        const names = await unitNames(docs.map(unitIdOf));
        for (const doc of docs) {
            const snap = bookingSnapshot(doc, names);
            if (!snap) continue;
            recordAudit({
                propertyId: snap.propertyId,
                category: 'booking',
                action: 'booking.created',
                summary: `Created booking: ${bookingLabel(snap)}`
                    + (opts.group && docs.length > 1 ? ` (1 of ${docs.length} rooms)` : '')
                    + (opts.why ? ` - ${opts.why}` : ''),
                actor,
                target: { type: 'booking', id: snap._id, label: String(snap.guestName ?? '') },
                changes: initialValues(snap),
                ...(snap.groupId ? { meta: { groupId: snap.groupId } } : {}),
            });
        }
    });
}

/**
 * An edit. Nothing is logged when nothing a person would notice changed -
 * re-saving an untouched form is not an event.
 */
export function auditBookingUpdated(req: Request | AuditActor, before: Doc, after: Doc, why?: string): void {
    const actor = 'kind' in req ? req : actorFrom(req);
    run(async () => {
        const names = await unitNames([unitIdOf(before), unitIdOf(after)]);
        const b = bookingSnapshot(before, names);
        const a = bookingSnapshot(after, names);
        if (!a) return;
        const changes = diffFields(b, a, BOOKING_FIELDS);
        if (changes.length === 0) return;

        const moved = changes.some((c) => c.field === 'Room');
        const restored = b && /^cancel/i.test(String(b.status ?? '')) && !/^cancel/i.test(String(a.status ?? ''));
        const cancelled = b && !/^cancel/i.test(String(b.status ?? '')) && /^cancel/i.test(String(a.status ?? ''));
        const action = cancelled ? 'booking.cancelled'
            : restored ? 'booking.restored'
                : moved && changes.length === 1 ? 'booking.moved'
                    : 'booking.updated';
        const verb = cancelled ? 'Cancelled booking'
            : restored ? 'Restored booking'
                : moved && changes.length === 1
                    ? `Moved booking from ${changes[0]!.from ?? 'Not assigned'} to ${changes[0]!.to ?? 'Not assigned'}`
                    : 'Edited booking';

        recordAudit({
            propertyId: a.propertyId,
            category: 'booking',
            action,
            summary: `${verb}: ${bookingLabel(a)}${why ? ` - ${why}` : ''}`,
            actor,
            target: { type: 'booking', id: a._id, label: String(a.guestName ?? '') },
            changes,
        });
    });
}

export function auditBookingCancelled(
    req: Request | AuditActor,
    before: Doc,
    opts: { platformCancelled?: boolean; why?: string } = {},
): void {
    const actor = 'kind' in req ? req : actorFrom(req);
    run(async () => {
        const names = await unitNames([unitIdOf(before)]);
        const b = bookingSnapshot(before, names);
        if (!b) return;
        const note = opts.why
            ?? (opts.platformCancelled ? 'the guest cancelled on the platform' : undefined);
        recordAudit({
            propertyId: b.propertyId,
            category: 'booking',
            action: 'booking.cancelled',
            summary: `Cancelled booking: ${bookingLabel(b)}${note ? ` - ${note}` : ''}`,
            actor,
            target: { type: 'booking', id: b._id, label: String(b.guestName ?? '') },
            changes: [{ field: 'Status', from: String(b.status ?? 'Confirmed'), to: 'Cancelled' }],
        });
    });
}

/**
 * A group edit: rooms kept are diffed one by one, rooms taken out are logged
 * as removed, rooms added as created.
 */
export function auditGroupUpdated(req: Request, before: Doc[], after: Doc[]): void {
    const actor = actorFrom(req);
    run(async () => {
        const names = await unitNames([...before, ...after].map(unitIdOf));
        const afterById = new Map(after.map((d) => [idOf(d), d]));
        const beforeIds = new Set(before.map(idOf));

        for (const old of before) {
            const now = afterById.get(idOf(old));
            if (now) {
                auditBookingUpdated(actor, old, now);
            } else {
                const b = bookingSnapshot(old, names);
                if (!b) continue;
                recordAudit({
                    propertyId: b.propertyId,
                    category: 'booking',
                    action: 'booking.room-removed',
                    summary: `Removed a room from group booking: ${bookingLabel(b)}`,
                    actor,
                    target: { type: 'booking', id: b._id, label: String(b.guestName ?? '') },
                    ...(b.groupId ? { meta: { groupId: b.groupId } } : {}),
                });
            }
        }
        const added = after.filter((d) => !beforeIds.has(idOf(d)));
        for (const doc of added) {
            const snap = bookingSnapshot(doc, names);
            if (!snap) continue;
            recordAudit({
                propertyId: snap.propertyId,
                category: 'booking',
                action: 'booking.room-added',
                summary: `Added a room to group booking: ${bookingLabel(snap)}`,
                actor,
                target: { type: 'booking', id: snap._id, label: String(snap.guestName ?? '') },
                changes: initialValues(snap),
                ...(snap.groupId ? { meta: { groupId: snap.groupId } } : {}),
            });
        }
    });
}
