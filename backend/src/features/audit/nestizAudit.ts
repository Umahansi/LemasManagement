import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import NestizRoomType from '../nestiz/NestizRoomType';
import {
    actorFrom, diffFields, formatValue, recordAudit, type AuditChange, type FieldSpec,
} from './audit';
import type { AuditCategory } from './AuditLog';

// The channel manager and rates side of the audit log.
//
// Every write under /api/nestiz goes through one middleware rather than a
// call in each handler. It reads the room type before the handler runs and
// again after a successful response, so whatever the handler changed - a base
// price, a price adjustment, a connection status - shows up as before and
// after without each of twenty handlers having to remember to say so.
//
// Request bodies are never copied wholesale: the connect call carries the
// platform login, and the log is read by people who must not see it.

const DAY = 24 * 60 * 60 * 1000;

export const CHANNEL_NAMES: Record<string, string> = {
    booking: 'Booking.com', agoda: 'Agoda', expedia: 'Expedia', airbnb: 'Airbnb',
};
const channelName = (c: unknown) => CHANNEL_NAMES[String(c)] ?? String(c ?? 'a platform');

const usd = (v: unknown) => (v === null || v === undefined || v === '' ? null : `US$ ${formatValue(v)}`);

const ROOM_TYPE_FIELDS: FieldSpec[] = [
    { key: 'otaRateUSD', label: 'Base price', format: usd },
    { key: 'maxGuestsOverride', label: 'Max guests' },
    { key: 'otaMinStay', label: 'Minimum stay (nights)' },
    { key: 'guestsIncluded', label: 'Guests included' },
    { key: 'extraGuestFee', label: 'Extra guest fee', format: usd },
    { key: 'fewerGuestDiscount', label: 'Smaller-party discount', format: usd },
];

// ---- dated prices ---------------------------------------------------------

type Range = { from?: unknown; to?: unknown; rateUSD?: unknown; minStay?: unknown; closed?: unknown };

const dayMs = (v: unknown): number | null => {
    const d = v instanceof Date ? v : new Date(`${String(v).slice(0, 10)}T00:00:00Z`);
    const t = d.getTime();
    return Number.isNaN(t) ? null : Math.floor(t / DAY) * DAY;
};

/** What one night reads as. Same rule as rateForNight: the last range that covers it wins. */
function nightValue(t: number, ranges: Range[]): string {
    let value = 'Base price';
    for (const r of ranges) {
        const from = dayMs(r.from);
        const to = dayMs(r.to);
        if (from === null || to === null || t < from || t > to) continue;
        if (r.closed === true) value = 'Closed';
        else {
            const stay = Number(r.minStay);
            value = `US$ ${formatValue(r.rateUSD)}${Number.isInteger(stay) && stay > 1 ? `, min ${stay} nights` : ''}`;
        }
    }
    return value;
}

const shortDay = (t: number) => new Date(t).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

/**
 * Dated prices that changed, as stretches of nights rather than ranges: two
 * saves can split the same nights differently and still sell them at the same
 * price, and what matters is which nights now sell at something else.
 *
 * Capped, because one save can rewrite a year: past the cap the rest is
 * counted rather than listed.
 */
export function rateRangeChanges(before: Range[] = [], after: Range[] = [], cap = 15): AuditChange[] {
    const bounds = [...before, ...after]
        .flatMap((r) => [dayMs(r.from), dayMs(r.to)])
        .filter((t): t is number => t !== null);
    if (bounds.length === 0) return [];
    const start = Math.min(...bounds);
    const end = Math.max(...bounds);
    if ((end - start) / DAY > 3 * 366) return [{ field: 'Dated prices', from: 'changed', to: 'changed' }];

    const runs: { from: number; to: number; was: string; now: string }[] = [];
    for (let t = start; t <= end; t += DAY) {
        const was = nightValue(t, before);
        const now = nightValue(t, after);
        if (was === now) continue;
        const last = runs[runs.length - 1];
        if (last && last.was === was && last.now === now && last.to + DAY === t) last.to = t;
        else runs.push({ from: t, to: t, was, now });
    }

    const out: AuditChange[] = runs.slice(0, cap).map((r) => ({
        field: r.from === r.to ? `Price ${shortDay(r.from)}` : `Price ${shortDay(r.from)} - ${shortDay(r.to)}`,
        from: r.was,
        to: r.now,
    }));
    if (runs.length > cap) {
        out.push({ field: 'Dated prices', from: null, to: `and ${runs.length - cap} more changed stretches` });
    }
    return out;
}

// ---- channel connections --------------------------------------------------

type ChannelState = {
    channel?: string; status?: string; optionId?: string; hotelId?: string;
    priceAdjustmentUSD?: number; extraRates?: { optionId?: string; label?: string; adjustmentUSD?: number }[];
};

function channelChanges(before: ChannelState | undefined, after: ChannelState | undefined): AuditChange[] {
    const fields: FieldSpec[] = [
        { key: 'status', label: 'Status' },
        { key: 'optionId', label: 'Room and rate on the platform' },
        { key: 'hotelId', label: 'Property id on the platform' },
        { key: 'priceAdjustmentUSD', label: 'Price adjustment', format: usd },
        {
            key: 'extraRates', label: 'Linked rates',
            format: (v) => {
                const list = Array.isArray(v) ? v as ChannelState['extraRates'] : [];
                return list && list.length
                    ? list.map((r) => `${r?.label ?? r?.optionId ?? '?'} (${usd(r?.adjustmentUSD ?? 0)})`).join('; ')
                    : null;
            },
        },
    ];
    return diffFields(before as Record<string, unknown>, after as Record<string, unknown>, fields);
}

const channelOf = (rt: Record<string, unknown> | null, channel: string): ChannelState | undefined =>
    ((rt?.channels as ChannelState[] | undefined) ?? []).find((c) => c.channel === channel);

// ---- routes ---------------------------------------------------------------

type Ctx = {
    req: Request;
    m: RegExpExecArray;
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
    body: Record<string, unknown> | null;
};

type Rule = {
    method: string;
    re: RegExp;
    /** Room-type routes: group 1 is the room type id. Property routes: group 1 is the property id. */
    scope: 'roomType' | 'property';
    describe: (ctx: Ctx) => { category: AuditCategory; action: string; summary: string; changes?: AuditChange[] } | null;
};

const label = (rt: Record<string, unknown> | null) => String(rt?.unitTypeLabel ?? 'a room type');

/** Before-and-after of the room type's own figures, with dated prices. */
function rateDescribe({ before, after }: Ctx) {
    const changes = [
        ...diffFields(before, after, ROOM_TYPE_FIELDS),
        ...rateRangeChanges((before?.rateRanges as Range[]) ?? [], (after?.rateRanges as Range[]) ?? []),
    ];
    if (changes.length === 0) return null;
    const only = changes.length === 1 ? changes[0]! : null;
    const summary = only?.field === 'Base price'
        ? (only.to ? `Set the base price of ${label(after)} to ${only.to}` : `Removed the base price of ${label(after)}`)
        : `Changed rates for ${label(after)}`;
    return { category: 'rates' as const, action: 'rates.updated', summary, changes };
}

const RULES: Rule[] = [
    { method: 'PUT', re: /^\/room-types\/([^/]+)\/rates$/, scope: 'roomType', describe: rateDescribe },
    { method: 'PUT', re: /^\/room-types\/([^/]+)\/rate$/, scope: 'roomType', describe: rateDescribe },
    {
        method: 'PUT', re: /^\/room-types\/([^/]+)\/channels\/([^/]+)\/adjustment$/, scope: 'roomType',
        describe: ({ m, before, after }) => {
            const changes = channelChanges(channelOf(before, m[2]!), channelOf(after, m[2]!));
            if (changes.length === 0) return null;
            return {
                category: 'rates', action: 'rates.platform-adjustment',
                summary: `Changed the ${channelName(m[2])} price adjustment for ${label(after)}`, changes,
            };
        },
    },
    {
        method: 'PUT', re: /^\/room-types\/([^/]+)\/sold-whole$/, scope: 'roomType',
        describe: ({ before, after }) => {
            const was = Boolean((before as { soldWhole?: boolean } | null)?.soldWhole);
            const now = Boolean((after as { soldWhole?: boolean } | null)?.soldWhole);
            if (was === now) return null;
            return {
                category: 'channel', action: now ? 'channel.sold-whole-on' : 'channel.sold-whole-off',
                summary: now
                    ? `Now selling ${label(after)} whole on the platforms: any room booked closes it, a platform booking takes every room`
                    : `Stopped selling ${label(after)} whole: the platforms sell its rooms one by one again`,
                changes: [{ field: 'Sold as one on the platforms', from: was ? 'Yes' : 'No', to: now ? 'Yes' : 'No' }],
            };
        },
    },
    {
        method: 'POST', re: /^\/room-types\/([^/]+)\/channels\/([^/]+)\/rate-mappings$/, scope: 'roomType',
        describe: ({ m, before, after }) => ({
            category: 'rates', action: 'rates.linked-rates',
            summary: `Changed the linked ${channelName(m[2])} rates for ${label(after)}`,
            changes: channelChanges(channelOf(before, m[2]!), channelOf(after, m[2]!)),
        }),
    },
    {
        method: 'POST', re: /^\/room-types\/([^/]+)\/channels\/([^/]+)\/activate$/, scope: 'roomType',
        describe: ({ m, before, after, body, req }) => {
            const title = (body?.connection as { external_title?: string } | undefined)?.external_title;
            return {
                category: 'channel', action: 'channel.activated',
                summary: `Activated ${label(after)} on ${channelName(m[2])}${title ? ` as "${title}"` : ''}`
                    + (req.body?.force === true ? ' (safety check overridden)' : ''),
                changes: channelChanges(channelOf(before, m[2]!), channelOf(after, m[2]!)),
            };
        },
    },
    {
        method: 'POST', re: /^\/room-types\/([^/]+)\/channels\/([^/]+)\/switch\/(begin|finish)$/, scope: 'roomType',
        describe: ({ m, before, after }) => ({
            category: 'channel', action: `channel.price-switch-${m[3]}`,
            summary: `${m[3] === 'begin' ? 'Started' : 'Finished'} a price switch for ${label(after)} on ${channelName(m[2])}`,
            changes: channelChanges(channelOf(before, m[2]!), channelOf(after, m[2]!)),
        }),
    },
    {
        method: 'POST', re: /^\/room-types\/([^/]+)\/channels$/, scope: 'roomType',
        describe: ({ req, before, after }) => {
            const ch = String(req.body?.channel ?? '');
            return {
                category: 'channel', action: 'channel.connected',
                summary: `Connected ${label(after)} to ${channelName(ch)}`,
                changes: channelChanges(channelOf(before, ch), channelOf(after, ch)),
            };
        },
    },
    {
        // pause / resume / resync / import-bookings. Must stay after the
        // more specific channel routes above: this pattern matches them too.
        method: 'POST', re: /^\/room-types\/([^/]+)\/channels\/([^/]+)\/([a-z-]+)$/, scope: 'roomType',
        describe: ({ m, before, after }) => {
            const verbs: Record<string, string> = {
                pause: 'Paused', resume: 'Resumed', resync: 'Re-sent', 'import-bookings': 'Imported bookings for',
            };
            const verb = verbs[m[3]!] ?? m[3]!;
            return {
                category: 'channel', action: `channel.${m[3]}`,
                summary: `${verb} ${label(after)} on ${channelName(m[2])}`,
                changes: channelChanges(channelOf(before, m[2]!), channelOf(after, m[2]!)),
            };
        },
    },
    {
        method: 'DELETE', re: /^\/room-types\/([^/]+)\/channels\/([^/]+)$/, scope: 'roomType',
        describe: ({ m, before, after }) => ({
            category: 'channel', action: 'channel.disconnected',
            summary: `Disconnected ${label(before)} from ${channelName(m[2])}`,
            changes: channelChanges(channelOf(before, m[2]!), channelOf(after, m[2]!)),
        }),
    },
    {
        method: 'PUT', re: /^\/properties\/([^/]+)\/enabled$/, scope: 'property',
        describe: ({ req }) => ({
            category: 'channel', action: 'channel.enabled',
            summary: req.body?.enabled === false ? 'Turned the channel manager off' : 'Turned the channel manager on',
        }),
    },
    {
        method: 'POST', re: /^\/properties\/([^/]+)\/sync$/, scope: 'property',
        describe: () => ({
            category: 'channel', action: 'channel.listings-synced',
            summary: 'Sent the property and its room types to the channel manager',
        }),
    },
    {
        method: 'POST', re: /^\/properties\/([^/]+)\/push-calendar$/, scope: 'property',
        describe: ({ req, body }) => {
            const queued = Number(body?.queued ?? 0);
            if (!queued) return null;
            return {
                category: 'channel', action: 'channel.calendar-pushed',
                summary: `Sent prices and availability to the channel manager${req.body?.full === true || req.query.full === 'true' ? ' (full rewrite)' : ''}`,
            };
        },
    },
    {
        method: 'POST', re: /^\/properties\/([^/]+)\/reconcile-units$/, scope: 'property',
        describe: ({ body }) => {
            const changes = Array.isArray(body?.changes) ? body!.changes as unknown[] : [];
            if (!changes.length) return null;
            return {
                category: 'channel', action: 'channel.units-reconciled',
                summary: `Updated room counts in the channel manager for ${changes.length} room type(s)`,
            };
        },
    },
    {
        method: 'POST', re: /^\/properties\/([^/]+)\/release-orphans$/, scope: 'property',
        describe: ({ req, body }) => {
            if (req.body?.apply !== true) return null; // a dry run changes nothing
            const list = Array.isArray(body?.released) ? body!.released as { ok?: boolean }[] : [];
            const released = list.filter((r) => r?.ok).length;
            if (released === 0) return null;
            return {
                category: 'channel', action: 'channel.orphans-released',
                summary: `Released ${released} hold(s) in the channel manager that no Lemas booking pointed to`,
            };
        },
    },
    {
        method: 'POST', re: /^\/properties\/([^/]+)\/backfill$/, scope: 'property',
        describe: () => ({
            category: 'channel', action: 'channel.backfilled',
            summary: 'Sent existing bookings to the channel manager',
        }),
    },
];

/**
 * Records successful writes under /api/nestiz. Mount after authentication, so
 * req.user is the person to name.
 */
export function auditNestizWrites(req: Request, res: Response, next: NextFunction): void {
    if (req.method === 'GET') { next(); return; }
    let rule: Rule | undefined;
    let m: RegExpExecArray | null = null;
    for (const r of RULES) {
        if (r.method !== req.method) continue;
        m = r.re.exec(req.path);
        if (m) { rule = r; break; }
    }
    if (!rule || !m) { next(); return; }
    const match = m;
    const actor = actorFrom(req);
    const id = match[1]!;

    const load = async () => (rule!.scope === 'roomType' && mongoose.Types.ObjectId.isValid(id)
        ? await NestizRoomType.findById(id).lean<Record<string, unknown>>()
        : null);

    load().then((before) => {
        let body: Record<string, unknown> | null = null;
        const json = res.json.bind(res);
        res.json = ((payload: unknown) => {
            if (payload && typeof payload === 'object') body = payload as Record<string, unknown>;
            return json(payload);
        }) as typeof res.json;

        res.on('finish', () => {
            if (res.statusCode >= 400) return;
            load().then((after) => {
                const entry = rule!.describe({ req, m: match, before, after, body });
                if (!entry) return;
                const rt = after ?? before;
                const propertyId = rule!.scope === 'roomType' ? rt?.propertyId : id;
                recordAudit({
                    propertyId,
                    category: entry.category,
                    action: entry.action,
                    summary: entry.summary,
                    actor,
                    target: rule!.scope === 'roomType'
                        ? { type: 'roomType', id, label: label(rt) }
                        : { type: 'property', id },
                    ...(entry.changes?.length ? { changes: entry.changes } : {}),
                });
            }).catch((error) => console.error('[audit] nestiz entry failed', (error as Error)?.message));
        });
        next();
    }).catch(() => next());
}
