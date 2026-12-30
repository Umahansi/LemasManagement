// Connecting a room type's listing to a platform, and everything that has to
// be true before that is safe.
//
// Activation is the irreversible-feeling step: the moment a platform goes
// live, it starts selling from whatever Nestiz holds. If the calendar is
// empty, nothing sells. If Lemas's existing reservations have not been pushed
// up, rooms that are already occupied get sold. So `preflight` gates the
// Activate button on the five things that actually matter, and says which are
// missing rather than just refusing.

import type { Types } from 'mongoose';
import Booking from '../bookings/Booking';
import Property from '../properties/property';
import NestizRoomType, { NESTIZ_CHANNELS, type NestizChannel } from './NestizRoomType';
import NestizOutbox from './NestizOutbox';
import { isUsableInMode } from './nestizRules';
import { CALENDAR_WINDOW_DAYS, NestizSyncError, todayInColombo } from './nestizSync';
import { effectiveRateUSD } from './nestizRateCalendar';
import { unitsOfType } from './nestizWholeUnit';
import type { NestizChannelOption, NestizClient, NestizMode } from './nestizClient';

/** Nights of calendar a platform needs before it is worth activating. */
export const MIN_CALENDAR_DAYS = 365;

export type PreflightCheck = {
    id: string;
    label: string;
    ok: boolean;
    detail?: string;
};

export type Preflight = {
    roomTypeId: string;
    roomTypeLabel: string;
    ready: boolean;
    checks: PreflightCheck[];
};

/**
 * The five conditions for activating a platform on one room type.
 *
 * Ordered the way they have to be fixed, so the first failing row is the next
 * thing to do.
 */
export async function preflight(
    client: NestizClient,
    roomTypeId: string,
    mode: NestizMode
): Promise<Preflight> {
    const roomType = await NestizRoomType.findById(roomTypeId);
    if (!roomType) throw new NestizSyncError('Room type not found');
    const property = await Property.findById(roomType.propertyId)
        .select('title nestizEnabled nestizMode nestizPropertyId')
        .lean<{ _id: Types.ObjectId; title: string; nestizEnabled?: boolean; nestizMode?: string; nestizPropertyId?: string } | null>();
    if (!property) throw new NestizSyncError('Property not found');

    const checks: PreflightCheck[] = [];

    // 1. The ids we hold must belong to the key we are holding. A sandbox
    //    listing id means nothing to a live key.
    const modeOk = Boolean(property.nestizEnabled)
        && isUsableInMode(property, property.nestizPropertyId, mode)
        && isUsableInMode({ nestizMode: roomType.nestizMode }, roomType.nestizListingId, mode);
    checks.push({
        id: 'mode',
        label: `Property and listing exist in ${mode} mode`,
        ok: modeOk,
        ...(modeOk ? {} : {
            detail: !property.nestizEnabled
                ? `${property.title} is not Nestiz-enabled`
                : `stored ids were created in ${roomType.nestizMode ?? property.nestizMode ?? 'no'} mode - press Send to Nestiz to recreate them`,
        }),
    });

    // 2. No price means nothing for sale, and activation itself fails with
    //    409 no_rates.
    // Dated prices count. A room type with $280 on its dates and no base
    // rate sells perfectly well, and failing it here told the admin to "set
    // it above" a price that was already set - with no field up there to set.
    const priced = effectiveRateUSD(roomType);
    const rateOk = priced.rate !== null;
    checks.push({
        id: 'rate',
        label: 'A price is set for this room type',
        ok: rateOk,
        detail: priced.source === 'base'
            ? `$${priced.rate}/night`
            : priced.source === 'dated'
                ? `no base price, but dated prices from $${priced.rate}/night - nights with neither are sent closed`
                : 'Set a base price, or a price on some dates - Nestiz will not sell a night without one',
    });

    // 3. A calendar that stops in three weeks sells nothing beyond it, and
    //    Nestiz's own checklist asks for at least 300 days.
    const today = todayInColombo();
    const through = roomType.calendarPushedThrough;
    const daysCovered = through ? Math.floor((through.getTime() - today.getTime()) / 86_400_000) : 0;
    const calendarOk = daysCovered >= MIN_CALENDAR_DAYS;
    checks.push({
        id: 'calendar',
        label: `Calendar pushed at least ${MIN_CALENDAR_DAYS} days ahead`,
        ok: calendarOk,
        detail: through
            ? `covered to ${through.toISOString().slice(0, 10)} (${daysCovered} days)`
            : 'never pushed - press Push prices',
    });

    // 4. Existing Lemas reservations must already be up there. This is the
    //    one that causes real damage if skipped: activating first opens the
    //    whole calendar with none of them known, and the first hours sell
    //    rooms that are already occupied.
    const futureFrom = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    const wholeUnitIds = (await Promise.all(
        (await NestizRoomType.find({ propertyId: property._id, soldWhole: true }).select('unitTypeSlug').lean<{ unitTypeSlug: string }[]>())
            .map((rt) => unitsOfType(property._id, rt.unitTypeSlug))
    )).flat();
    const unsent = await Booking.countDocuments({
        propertyId: property._id,
        // Checking out today: no nights left to send (see backfillProperty).
        checkOut: { $gt: futureFrom },
        status: { $not: /^cancel/i },
        nestizBookingId: null,
        // Rooms of a type sold whole are held together, not one by one, so
        // they never carry an id of their own (nestizWholeUnit.ts).
        ...(wholeUnitIds.length ? { unitId: { $nin: wholeUnitIds } } : {}),
        // Only the ones Nestiz could not know about by itself.
        $or: [{ icalUid: null }, { icalUid: { $exists: false } }, { source: { $not: /^(booking\.com|airbnb|expedia|agoda)$/i } }],
    });
    const pending = await NestizOutbox.countDocuments({ propertyId: property._id, status: 'pending' });
    const failed = await NestizOutbox.countDocuments({ propertyId: property._id, status: 'failed' });
    const backfillOk = pending === 0 && failed === 0;
    checks.push({
        id: 'backfill',
        label: 'Existing bookings have been sent (queue is empty)',
        ok: backfillOk,
        ...(backfillOk
            ? (unsent > 0
                ? { detail: `${unsent} booking(s) still carry no Nestiz id - run Push existing bookings` }
                : { detail: 'nothing queued, nothing failed' })
            : { detail: `${pending} pending, ${failed} failed in the queue - drain them first` }),
    });
    // A non-empty queue is a hard block; bookings merely not yet sent are
    // reported in the detail above and also block, because that is exactly the
    // damage this check exists to prevent.
    if (backfillOk && unsent > 0) checks[checks.length - 1]!.ok = false;

    // 5. The listing's own occupancy has to match what Lemas is about to
    //    send. A listing created before maxGuestsOverride was set keeps the
    //    old figure, and activation is then refused with "guests_included
    //    cannot be more than max_guests" - a 422 that reads like a bug rather
    //    than a setting nobody pushed.
    const wantMaxGuests = roomType.maxGuestsOverride ?? 2;
    let occupancyOk = true;
    let occupancyDetail = `max guests ${wantMaxGuests}`;
    if (roomType.nestizListingId) {
        try {
            const live = await client.getListing(roomType.nestizListingId);
            occupancyOk = live.max_guests === wantMaxGuests;
            occupancyDetail = occupancyOk
                ? `max guests ${wantMaxGuests}, matching the listing`
                : `Lemas has ${wantMaxGuests} but the listing has ${live.max_guests} - press Send to Nestiz`;
        } catch (error) {
            occupancyOk = true;   // unreachable is not the same as wrong
            occupancyDetail = `could not read the listing: ${(error as Error).message}`;
        }
    }
    checks.push({ id: 'occupancy', label: 'The listing accepts this many guests', ok: occupancyOk, detail: occupancyDetail });

    // 6. Without a webhook, reservations only arrive on the 5-minute poll, and
    //    a platform going live is the worst moment to be learning about
    //    bookings late.
    let webhookOk = false;
    let webhookDetail = 'could not reach Nestiz';
    try {
        const hooks = await client.listWebhooks();
        const live = (hooks.data ?? []).filter((h) => h.enabled !== false);
        webhookOk = live.length > 0;
        webhookDetail = webhookOk
            ? `${live.length} endpoint(s): ${live.map((h) => h.url).join(', ')}`
            : 'no enabled webhook - run scripts/register-nestiz-webhook.js';
    } catch (error) {
        webhookDetail = `could not list webhooks: ${(error as Error).message}`;
    }
    checks.push({ id: 'webhook', label: 'A webhook is registered for this mode', ok: webhookOk, detail: webhookDetail });

    return {
        roomTypeId: String(roomType._id),
        roomTypeLabel: roomType.unitTypeLabel,
        ready: checks.every((c) => c.ok),
        checks,
    };
}

export type OccupancyPlan = {
    pricing: string;
    /** What will actually be sent to Nestiz, for the admin to read before activating. */
    willSend: Record<string, unknown>;
    explanation: string;
    /** The biggest party the platform itself prices, which need not be ours. */
    platformMaxOccupancy?: number;
    /** Set when that number is bigger than ours, so some parties are priced by the platform. */
    warning?: string;
    occupancies?: number[];
};

/**
 * Works out what a per-person option means for a flat USD rate.
 *
 * Booking.com prices the Bungalow per guest, up to 10. Nestiz sends one rate
 * per night, so "per person" has to be resolved into something unambiguous:
 * either the rate is the price for ONE guest and the platform multiplies it,
 * or the rate is the price for the room however many people are in it.
 *
 * Lemas prices whole units, not heads - a bungalow at $400 is $400 whether two
 * people or eight are in it - so the second reading is the correct one. The way
 * to say that to a per-person platform is `guests_included = max_guests`: every
 * occupancy up to the maximum is included in the base rate, so no per-guest
 * supplement is added. Left at the default, Booking.com would show $400 for one
 * guest and multiply upwards, and a family of six would be quoted $2,400.
 */
export function planOccupancy(
    option: Pick<NestizChannelOption, 'pricing' | 'occupancies'>,
    maxGuests: number,
    /** null when nothing prices this room type yet. Never coerce it to 0. */
    rateUSD: number | null,
    override?: { guestsIncluded?: number; extraGuestFee?: number }
): OccupancyPlan {
    const pricing = String(option.pricing ?? 'per_room');
    const platformMax = platformMaxOccupancy(option);
    const gap = occupancyGap(platformMax, maxGuests);
    const warning = gap ? ' ' + gap : '';

    // Without a price there is no quote to explain. "$0 per night" reads as a
    // decision somebody made rather than a field nobody has filled in, and it
    // is the figure the Agoda room list was showing.
    if (rateUSD === null || !(rateUSD > 0)) {
        return {
            pricing,
            willSend: {},
            explanation: 'No price is set for this room type yet, so there is nothing to quote here. '
                + 'Set a base price, or a price on some dates, before activating.' + warning,
            ...(platformMax ? { platformMaxOccupancy: platformMax } : {}),
            ...(gap ? { warning: gap } : {}),
            ...(option.occupancies ? { occupancies: option.occupancies } : {}),
        };
    }

    if (pricing !== 'per_person') {
        return {
            pricing,
            willSend: {},
            explanation: `This rate is priced per room, so $${rateUSD} is the nightly price for the whole ${maxGuests === 1 ? 'unit' : 'room'} regardless of how many guests stay. Nothing extra needs sending.` + warning,
            ...(platformMax ? { platformMaxOccupancy: platformMax } : {}),
            ...(gap ? { warning: gap } : {}),
            ...(option.occupancies ? { occupancies: option.occupancies } : {}),
        };
    }

    const guestsIncluded = override?.guestsIncluded ?? maxGuests;
    const extraGuestFee = override?.extraGuestFee ?? 0;
    const everyoneIncluded = guestsIncluded >= maxGuests && extraGuestFee === 0;

    return {
        pricing,
        willSend: { guests_included: guestsIncluded, extra_guest_fee: extraGuestFee },
        explanation: everyoneIncluded
            ? `This rate is priced PER GUEST on the platform, up to ${maxGuests}. Lemas prices whole units, so `
                + `guests_included is set to ${guestsIncluded} and extra_guest_fee to 0 - meaning $${rateUSD} per night `
                + `for any number of guests up to ${maxGuests}. Without this the platform would treat $${rateUSD} as the `
                + `one-guest price and quote $${rateUSD * maxGuests} for ${maxGuests} guests.` + warning
            : `Priced PER GUEST up to ${maxGuests}. $${rateUSD} per night covers ${guestsIncluded} guest(s); each `
                + `additional guest adds $${extraGuestFee}, so ${maxGuests} guests would be quoted `
                + `$${rateUSD + Math.max(0, maxGuests - guestsIncluded) * extraGuestFee}.` + warning,
        ...(platformMax ? { platformMaxOccupancy: platformMax } : {}),
        ...(gap ? { warning: gap } : {}),
        ...(option.occupancies ? { occupancies: option.occupancies } : {}),
    };
}

/**
 * The largest party the platform's own grid prices, when the option says.
 *
 * Nestiz sends one rate per night. A platform that keeps a price per party
 * size applies that rate to one row of its grid and holds its own figures for
 * the rest, so this number is the difference between "Lemas sets the price"
 * and "Lemas sets one of the platform's prices".
 */
export function platformMaxOccupancy(option: Pick<NestizChannelOption, 'occupancies'>): number | undefined {
    const usable = (option.occupancies ?? []).filter((n) => typeof n === 'number' && Number.isFinite(n) && n > 0);
    if (usable.length === 0) return undefined;
    return Math.max(...usable);
}

/**
 * Says so when the platform sells to bigger parties than this room type
 * admits, and returns null when it does not.
 *
 * Found the hard way on Expedia: the Bungalow's listing said 10 guests, the
 * Expedia room said 12, and the nightly rate Lemas sent landed on the
 * 12-guest row while parties of 1 to 11 kept whatever Expedia's own table
 * already held. Nothing failed and nothing was logged - the only symptom was
 * a price nobody in Lemas had chosen, visible only in Expedia's extranet.
 */
export function occupancyGap(platformMax: number | undefined, maxGuests: number): string | null {
    if (!platformMax || platformMax <= maxGuests) return null;
    return `The platform sells this room to parties of up to ${platformMax}, but Lemas has it at ${maxGuests}. `
        + `Set Max guests to ${platformMax} so the price Lemas sends is the one those parties are quoted.`;
}

/** Loose comparison of two room names: case, spacing and punctuation aside. */
const sameName = (a: string, b: string): boolean => {
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const x = norm(a);
    const y = norm(b);
    return x === y || x.includes(y) || y.includes(x);
};

/**
 * What does not line up between a platform option and the Lemas room type.
 *
 * Not a block - platforms genuinely name rooms differently, and only the
 * person connecting knows which is which. But "Deluxe Twin" quietly chosen
 * for "Deluxe Family room" is the kind of thing nobody notices until the
 * wrong beds have been sold, so it is said out loud.
 */
export function optionMismatch(
    option: Pick<NestizChannelOption, 'room_title' | 'title' | 'occupancies'>,
    roomTypeLabel: string,
    maxGuests: number
): string | null {
    const notes: string[] = [];

    const platformName = option.room_title ?? option.title;
    if (platformName && !sameName(platformName, roomTypeLabel)) {
        notes.push(`the platform calls this "${platformName}", Lemas calls it "${roomTypeLabel}"`);
    }

    const platformMax = platformMaxOccupancy(option);
    if (platformMax && platformMax !== maxGuests) {
        notes.push(`it sleeps ${platformMax} there and ${maxGuests} here`);
    }

    if (notes.length === 0) return null;
    return `Check this is the same room - ${notes.join(', ')}.`;
}

/** Normalises whatever shape an option comes back in to a single id. */
export const optionIdOf = (option: NestizChannelOption): string | undefined =>
    option.option_id ?? option.id
    ?? (option.room_id && option.rate_id ? `${option.room_id}-${option.rate_id}` : undefined);

/**
 * Records a channel's state on the room type. Replaces the whole entry for
 * that channel rather than merging, so a stale error cannot survive a
 * successful reconnect.
 */
export type ChannelStatePatch = {
    status?: string;
    hotelId?: string;
    optionId?: string;
    pricing?: string;
    maxOccupancy?: number;
    lastError?: string;
    priceAdjustmentUSD?: number;
    ratePlanId?: string;
    ratePlanMode?: string;
    extraRates?: { optionId: string; ratePlanId: string; label?: string; adjustmentUSD?: number }[];
    /**
     * An open safe price switch, or `null` to close one. Null rather than
     * undefined on purpose: undefined means "nothing to say", and a finished
     * switch has something to say - that it is over.
     */
    priceSwitch?: {
        startedAt: Date;
        wasStatus?: string | null;
        quoted: { date: string; guests: number; price?: number; closed: boolean }[];
    } | null;
};

/**
 * Records what we now know about one platform on one room type.
 *
 * MERGES. It used to pull the channel entry and push a fresh one, which
 * quietly dropped every field the caller did not happen to pass - that is why
 * no connected channel in production still has its `hotelId`: activation
 * passes status, optionId, pricing and maxOccupancy, and the hotel id went
 * with the old entry. Harmless-looking until something needs to reconnect.
 *
 * Written field by field with the positional operator so two of these
 * racing cannot lose one another's work, and so a field nobody mentioned
 * keeps its value.
 */
export async function recordChannelState(
    roomTypeId: string | Types.ObjectId,
    channel: NestizChannel | string,
    state: ChannelStatePatch
): Promise<void> {
    const fields: Record<string, unknown> = { lastSyncAt: new Date() };
    // Only keys the caller actually supplied. `undefined` means "nothing to
    // say about this", never "clear it".
    for (const [key, value] of Object.entries(state)) {
        if (value !== undefined) fields[key] = value;
    }

    const positional: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) positional[`channels.$.${key}`] = value;

    const updated = await NestizRoomType.updateOne(
        { _id: roomTypeId, 'channels.channel': channel } as any,
        { $set: positional }
    );
    if (updated.matchedCount === 0) {
        // First time this platform has been touched for this room type.
        await NestizRoomType.updateOne(
            { _id: roomTypeId, channels: { $not: { $elemMatch: { channel } } } } as any,
            { $push: { channels: { channel, ...fields } } } as any
        );
    }
}

/** Forgets one platform's pricing attachments without touching the rest. */
export async function clearChannelRatePlan(
    roomTypeId: string | Types.ObjectId,
    channel: NestizChannel | string
): Promise<void> {
    await NestizRoomType.updateOne(
        { _id: roomTypeId, 'channels.channel': channel } as any,
        {
            $unset: {
                'channels.$.priceAdjustmentUSD': '',
                'channels.$.ratePlanId': '',
                'channels.$.ratePlanMode': '',
            },
        }
    );
}

/**
 * True when Nestiz is managing that channel for that property, so Lemas's own
 * iCal import for it must stand down.
 *
 * Two writers on one calendar flap against each other, and a reservation
 * imported by both paths would be created twice. Checked per property rather
 * than per room type because the iCal feeds are property- or unit-scoped and
 * cannot be narrowed to a room type: if ANY room type of the property has that
 * channel connected, the property's feed for it is no longer the authority.
 */
export async function isChannelManagedByNestiz(
    propertyId: string | Types.ObjectId,
    channel: string
): Promise<boolean> {
    const property = await Property.findById(propertyId).select('nestizEnabled').lean<{ nestizEnabled?: boolean } | null>();
    if (!property?.nestizEnabled) return false;

    const nestizChannel = channel === 'booking.com' ? 'booking' : channel;
    const count = await NestizRoomType.countDocuments({
        propertyId,
        channels: { $elemMatch: { channel: nestizChannel, status: 'connected' } },
    });
    return count > 0;
}

/** Every channel Nestiz currently manages for a property. */
export async function nestizManagedChannels(propertyId: string | Types.ObjectId): Promise<string[]> {
    const property = await Property.findById(propertyId).select('nestizEnabled').lean<{ nestizEnabled?: boolean } | null>();
    if (!property?.nestizEnabled) return [];
    const rows = await NestizRoomType.find({ propertyId }).select('channels').lean<{ channels?: { channel: string; status?: string }[] }[]>();
    const managed = new Set<string>();
    for (const row of rows) {
        for (const c of row.channels ?? []) {
            if (c.status === 'connected') managed.add(c.channel);
        }
    }
    return [...managed];
}

export const CHANNEL_FROM_LEMAS_SOURCE: Record<string, NestizChannel> = {
    'booking.com': 'booking',
    airbnb: 'airbnb',
    expedia: 'expedia',
    agoda: 'agoda',
};

export { NESTIZ_CHANNELS };

/**
 * The base URL to register a webhook against.
 *
 * `req.protocol` reports "http" behind Render, Vercel and every other platform
 * that terminates TLS at its own proxy and forwards the request onward in the
 * clear. Express only believes X-Forwarded-Proto when `trust proxy` is set,
 * which this app does not set - so the header is read directly rather than
 * changing how the whole app treats proxies.
 *
 * The header can carry a list ("https, http") when there is more than one hop;
 * the first entry is the one the client actually used.
 */
export function resolveWebhookBase(input: {
    provided?: string | undefined;
    forwardedProto?: string | undefined;
    protocol?: string | undefined;
    host?: string | undefined;
}): string {
    const provided = (input.provided ?? '').trim();
    if (provided) return provided.replace(/\/+$/, '');

    const forwarded = String(input.forwardedProto ?? '').split(',')[0]?.trim();
    const protocol = forwarded || input.protocol || 'http';
    return `${protocol}://${input.host ?? ''}`.replace(/\/+$/, '');
}
