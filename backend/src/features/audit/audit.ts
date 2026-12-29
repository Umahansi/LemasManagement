import type { Request } from 'express';
// Type-only: brings in the `req.user` declaration from auth.ts, so this file
// type-checks on its own (ts-node compiles files one at a time).
import type {} from '../auth/auth';
import mongoose from 'mongoose';
import AuditLog, { type AuditCategory } from './AuditLog';
import Unit from '../properties/Unit';

// Recording what changed, by whom.
//
// Everything here is best-effort by design. recordAudit never throws and is
// not awaited by callers on the success path: the change it describes is
// already saved, and an audit write that failed must not make that save look
// like it failed - the person would retry, and the retry is the real damage.

export type AuditChange = { field: string; from: string | null; to: string | null };

export type AuditActor =
    | { kind: 'user'; id?: string; name?: string; email?: string; role?: string }
    | { kind: 'system'; source: string };

export type AuditEntry = {
    propertyId: unknown;
    category: AuditCategory;
    action: string;
    summary: string;
    actor: AuditActor;
    target?: { type: string; id?: unknown; label?: string };
    changes?: AuditChange[];
    meta?: Record<string, unknown>;
};

/** The signed-in person behind a request, as the log names them. */
export function actorFrom(req: Request): AuditActor {
    const u = req.user;
    if (!u) return { kind: 'system', source: 'Unknown (no signed-in user)' };
    return { kind: 'user', id: u.id, name: u.name, email: u.email, role: u.role };
}

/** A platform, the channel manager or a background job. */
export const systemActor = (source: string): AuditActor => ({ kind: 'system', source });

export function recordAudit(entry: AuditEntry): void {
    void writeAudit(entry);
}

/** The awaited form, for scripts and tests. Still never throws. */
export async function writeAudit(entry: AuditEntry): Promise<void> {
    try {
        const pid = String(entry.propertyId ?? '');
        if (!mongoose.Types.ObjectId.isValid(pid)) return;
        await AuditLog.create({
            propertyId: pid,
            category: entry.category,
            action: entry.action,
            summary: entry.summary,
            actor: entry.actor,
            ...(entry.target ? {
                target: {
                    type: entry.target.type,
                    ...(entry.target.id != null ? { id: String(entry.target.id) } : {}),
                    ...(entry.target.label ? { label: entry.target.label } : {}),
                },
            } : {}),
            ...(entry.changes?.length ? { changes: entry.changes } : {}),
            ...(entry.meta ? { meta: entry.meta } : {}),
        });
    } catch (error) {
        console.error('[audit] could not record', entry.action, (error as Error)?.message);
    }
}

// ---- formatting -----------------------------------------------------------

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** How a stored value reads in the log. null for "nothing there". */
export function formatValue(value: unknown): string | null {
    if (value === null || value === undefined || value === '') return null;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : isoDay(value);
    if (value instanceof mongoose.Types.ObjectId) return String(value);
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
    if (Array.isArray(value)) return value.length ? value.map((v) => formatValue(v) ?? '').join(', ') : null;
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
}

/** A date-only field, whatever form it arrived in (Date, ISO string, YYYY-MM-DD). */
export function formatDay(value: unknown): string | null {
    if (value === null || value === undefined || value === '') return null;
    const d = value instanceof Date ? value : new Date(String(value));
    return Number.isNaN(d.getTime()) ? formatValue(value) : isoDay(d);
}

export type FieldSpec = {
    /** The key on the object. */
    key: string;
    /** What a person calls it. */
    label: string;
    /** How to show it; defaults to formatValue. */
    format?: (value: unknown) => string | null;
};

/**
 * The fields that differ between two snapshots, already formatted.
 *
 * Compared on the formatted value, not the raw one: "2026-12-29" and
 * 2026-12-29T00:00:00Z are the same night, and an edit that re-saves an
 * unchanged form must not log a wall of identical before-and-afters.
 */
export function diffFields(
    before: Record<string, unknown> | null | undefined,
    after: Record<string, unknown> | null | undefined,
    fields: FieldSpec[],
): AuditChange[] {
    const out: AuditChange[] = [];
    for (const f of fields) {
        const fmt = f.format ?? formatValue;
        const from = fmt(before?.[f.key]);
        const to = fmt(after?.[f.key]);
        if (from !== to) out.push({ field: f.label, from, to });
    }
    return out;
}

/** Plain object from a Mongoose document or a lean result. */
export function plain(doc: unknown): Record<string, unknown> | null {
    if (!doc) return null;
    const d = doc as { toObject?: () => Record<string, unknown> };
    return typeof d.toObject === 'function' ? d.toObject() : (doc as Record<string, unknown>);
}

// ---- bookings -------------------------------------------------------------

export const BOOKING_FIELDS: FieldSpec[] = [
    { key: 'guestName', label: 'Guest' },
    { key: 'guestEmail', label: 'Email' },
    { key: 'guestPhone', label: 'Phone' },
    { key: 'guestCountry', label: 'Country' },
    { key: 'guests', label: 'Guests' },
    { key: 'checkIn', label: 'Check-in', format: formatDay },
    { key: 'checkOut', label: 'Check-out', format: formatDay },
    { key: 'unitName', label: 'Room' },
    { key: 'pricePerNight', label: 'Price per night' },
    { key: 'totalPrice', label: 'Total price' },
    { key: 'currency', label: 'Currency' },
    { key: 'mealType', label: 'Meal plan' },
    { key: 'advancePayment', label: 'Advance payment' },
    { key: 'advancePaymentDate', label: 'Advance paid on', format: formatDay },
    { key: 'fnbSale', label: 'F&B sale' },
    { key: 'amountLKR', label: 'Amount received (LKR)' },
    { key: 'amountUSD', label: 'Amount received (USD)' },
    { key: 'source', label: 'Source' },
    { key: 'status', label: 'Status' },
    { key: 'notes', label: 'Notes' },
];

/** Room names by id, for turning unitIds into something a person recognises. */
export async function unitNames(ids: unknown[]): Promise<Map<string, string>> {
    const valid = [...new Set(ids.map((i) => String(i ?? '')))].filter((i) => mongoose.Types.ObjectId.isValid(i));
    if (valid.length === 0) return new Map();
    try {
        const units = await Unit.find({ _id: { $in: valid } }).select('name').lean<{ _id: unknown; name?: string }[]>();
        return new Map(units.map((u) => [String(u._id), u.name ?? String(u._id)]));
    } catch {
        return new Map();
    }
}

/** A booking as the log compares it: its own fields plus the room's name. */
export function bookingSnapshot(doc: unknown, names: Map<string, string>): Record<string, unknown> | null {
    const b = plain(doc);
    if (!b) return null;
    const unitId = b.unitId ? String((b.unitId as { _id?: unknown })._id ?? b.unitId) : '';
    return { ...b, unitName: unitId ? (names.get(unitId) ?? 'Unknown room') : 'Not assigned' };
}

/** "Martin Gu, 29 Dec 2026 - 1 Jan 2027, Classic Triple Room" */
export function bookingLabel(b: Record<string, unknown> | null | undefined): string {
    if (!b) return 'a booking';
    const day = (v: unknown) => {
        const d = v instanceof Date ? v : new Date(String(v));
        return Number.isNaN(d.getTime())
            ? '?'
            : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    };
    const parts = [
        String(b.guestName ?? 'Unnamed guest'),
        `${day(b.checkIn)} - ${day(b.checkOut)}`,
    ];
    if (b.unitName) parts.push(String(b.unitName));
    return parts.join(', ');
}
