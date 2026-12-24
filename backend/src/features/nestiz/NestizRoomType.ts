import mongoose from 'mongoose';

// Maps one Lemas room type to one Nestiz listing, and records how that
// listing is connected to each platform.
//
// A "room type" is not a record in Lemas - it is the set of Unit documents
// sharing a Unit.type value ("Deluxe Room" x4). The slug of that value is the
// stable handle, the same one the public iCal feed already uses
// (roomTypeSlug in directIcalExport.ts), so a URL and a mapping row agree on
// what a room type is called.
//
// This supersedes ChannelConnection for Nestiz-managed properties. The old
// model stays in place for the properties still on iCal (Leopard Eye,
// Victoria Hideout) - nothing is migrated until each is switched over.

export const NESTIZ_CHANNELS = ['booking', 'airbnb', 'expedia', 'agoda'] as const;
export type NestizChannel = (typeof NESTIZ_CHANNELS)[number];

// Nestiz's own connection lifecycle, stored verbatim so a value we do not yet
// handle is still visible rather than coerced into something wrong.
export const NESTIZ_CHANNEL_STATUSES = [
    'authorizing', 'verifying', 'authorized', 'connected', 'failed', 'disconnected',
] as const;

const channelState = new mongoose.Schema({
    channel: { type: String, enum: NESTIZ_CHANNELS, required: true },
    // The property's id on the platform (Booking.com's hotel id). Every room
    // type of one property shares it and then picks its own room.
    hotelId: { type: String },
    // Booking.com: "{room_id}-{rate_plan_id}", from
    // GET /listings/{id}/channels/booking/options.
    optionId: { type: String },
    status: { type: String, enum: NESTIZ_CHANNEL_STATUSES },
    // Booking.com prices per guest for this property rather than per room, so
    // Phase 6 has to read it rather than assume. Captured from the option's
    // `pricing` field when the mapping is chosen.
    pricing: { type: String },
    // The largest party the platform's own grid prices, from the chosen
    // option's `occupancies`. Worth keeping because it is routinely NOT the
    // same as this room type's max_guests - Expedia had the Bungalow at 12
    // while Lemas had it at 10 - and the difference decides which parties
    // Lemas prices and which the platform prices from its own table.
    maxOccupancy: { type: Number },

    // ---- per-platform pricing -------------------------------------------
    //
    // What this platform is paid relative to the Lemas calendar, as a flat
    // USD figure per night. Positive sells dearer here than elsewhere, which
    // is the usual direction: a platform taking 18% commission has to be
    // quoted more to net the same. Absent or 0 means the platform is fed the
    // standard calendar directly.
    priceAdjustmentUSD: { type: Number },
    // The Nestiz derived rate plan that carries that adjustment, created the
    // first time a non-zero adjustment is saved and reused afterwards. Kept
    // so a second save updates the plan rather than littering the listing
    // with one plan per edit - and because a plan feeding a platform cannot
    // be deleted, so they would accumulate for good.
    ratePlanId: { type: String },
    // The mode ratePlanId was created in, for the same reason nestizMode
    // exists on the room type: a sandbox plan id means nothing to a live key.
    ratePlanMode: { type: String, enum: ['test', 'live'] },
    // The platform's OTHER rates we feed, beyond the main one. Booking.com
    // calls them non-refundable, breakfast-included and so on; each is one of
    // the platform's own options, fed by one of our derived plans.
    extraRates: [new mongoose.Schema({
        optionId: { type: String, required: true },
        ratePlanId: { type: String, required: true },
        label: { type: String },
        adjustmentUSD: { type: Number },
    }, { _id: false })],

    // ---- the safe price switch -------------------------------------------
    //
    // Set while a platform is deliberately paused so its prices in Lemas can
    // be changed under it. Agoda is the case this exists for: it is live and
    // selling at prices that ARE the Lemas calendar, and the plan is to raise
    // the Lemas calendar to Booking.com's figures and give Agoda a negative
    // adjustment that lands it back exactly where it is now. Between those
    // two edits the platform would be selling the Booking.com price, so it
    // must not be selling at all - and it must not be let back in until the
    // arithmetic has been checked against what it was quoting beforehand.
    priceSwitch: new mongoose.Schema({
        startedAt: { type: Date },
        // The status the channel had before it was paused, so resuming puts
        // it back where it was rather than somewhere assumed.
        wasStatus: { type: String },
        // Every figure the platform was quoting at the moment it was paused:
        // the thing that has to still be true before it may sell again.
        quoted: [new mongoose.Schema({
            date: { type: String, required: true },
            guests: { type: Number, required: true },
            price: { type: Number },
            closed: { type: Boolean },
        }, { _id: false })],
    }, { _id: false }),

    lastError: { type: String },
    lastSyncAt: { type: Date },
}, { _id: false });

const nestizRoomType = new mongoose.Schema({
    propertyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    // roomTypeSlug(Unit.type), e.g. "deluxe-room".
    unitTypeSlug: { type: String, required: true },
    // Unit.type exactly as it read when this mapping was made. Kept because
    // renaming a Unit.type changes its slug, which would otherwise look like a
    // brand new room type with the old one silently orphaned - comparing these
    // two is how that drift gets noticed.
    unitTypeLabel: { type: String, required: true },
    // What we sent as Nestiz's external_id: `${propertyId}:${unitTypeSlug}`.
    // Unique per Nestiz account, so a retried create returns 409 with the
    // existing listing id instead of making a second listing - the mapping
    // repairs itself after a timeout rather than duplicating.
    externalId: { type: String, required: true },
    nestizListingId: { type: String },
    // The mode nestizListingId was created in. Same rule as on Property: a
    // listing id from the sandbox is meaningless to a live key, so when the
    // key's mode stops matching this the listing counts as not created and is
    // made again. Stored per room type rather than inherited from the property
    // so a half-migrated state is visible rather than assumed.
    nestizMode: { type: String, enum: ['test', 'live'] },
    // Identical rooms of this type. Must track the live count of Active Units:
    // if a fifth Deluxe Room is added and this stays at 4, Nestiz under-sells;
    // if a room is removed and this stays high, it oversells.
    units: { type: Number },
    // Explicit USD rate for the OTAs. Never derived from Unit.pricePerNight,
    // which is LKR and internal - no conversion happens anywhere in this
    // integration. Unset means this room type is not ready: no calendar push
    // and no activation (Nestiz answers 409 no_rates without rates, and a
    // night with no price is never for sale).
    otaRateUSD: { type: Number },
    otaMinStay: { type: Number },
    // Dated exceptions to the base rate: a season, a holiday, one weekend.
    // Nights with no override are sold at otaRateUSD. A later entry wins over
    // an earlier one where they overlap, so a narrow rule added on top of a
    // wide one behaves the way someone means it to.
    rateRanges: {
        type: [new mongoose.Schema({
            // Both inclusive: `to` is a night the guest sleeps, not a
            // checkout date. The calendar push converts to whatever each
            // endpoint wants.
            from: { type: Date, required: true },
            to: { type: Date, required: true },
            rateUSD: { type: Number, required: true },
            minStay: { type: Number },
            // Shut for these nights. The rate is still stored and still sent:
            // Nestiz carries price and availability on the same range, and
            // reopening should give back the price the nights were closed at
            // rather than quietly reverting to the standard one.
            closed: { type: Boolean },
            label: { type: String },
        }, { _id: false })],
        default: undefined,
    },
    // Occupancy pricing, for platforms whose rate plan is per guest.
    //
    // Nestiz carries one rate per night plus these two, so the ladder it can
    // express rises by the same step for every guest past the included
    // count. A platform grid that steps unevenly cannot be sent this way and
    // stays in that platform's own extranet.
    //
    // Left unset, everyone is included and no supplement is added - which is
    // how Lemas prices whole units, and what stops a flat rate being read as
    // a one-guest price and multiplied.
    guestsIncluded: { type: Number, min: 1, max: 30 },
    extraGuestFee: { type: Number, min: 0 },
    // And the other direction: taken off for every guest BELOW the included
    // count, which is how the platforms quote a smaller party in a whole
    // unit. One figure, so the discount is the same step each guest down -
    // Booking's own table sets a separate percentage per occupancy and that
    // shape has nowhere to go here.
    fewerGuestDiscount: { type: Number, min: 0 },
    // Overrides the max_guests sent to Nestiz, which otherwise comes from
    // Unit.capacity. Needed because the platform's own idea of occupancy can
    // differ from the room's: Booking.com sells the Bungalow per guest up to
    // 10, while Unit.capacity describes how many beds it actually has.
    maxGuestsOverride: { type: Number, min: 1, max: 30 },
    channels: { type: [channelState], default: [] },
    // Rooms deliberately withheld from sale, on dates where real demand is
    // expected but not yet booked - a walk-in allowance, a block being
    // negotiated. Default is no entries, which is 0 held everywhere: a room
    // type that has never touched this feature behaves exactly as before it
    // existed. Sent to Nestiz as a synthetic booking.create for the held
    // quantity (see nestizRoomsHeld.ts) - Nestiz has no per-night "available"
    // field to set directly, only units minus real stays.
    heldRanges: {
        type: [new mongoose.Schema({
            from: { type: Date, required: true },
            to: { type: Date, required: true },
            held: { type: Number, required: true, min: 0 },
        }, { _id: false })],
        default: undefined,
    },
    // The synthetic hold bookings currently on Nestiz, so a later save only
    // changes what actually changed instead of cancelling and recreating
    // everything every time.
    heldBookings: {
        type: [new mongoose.Schema({
            from: { type: Date, required: true },
            to: { type: Date, required: true },
            held: { type: Number, required: true },
            nestizBookingId: { type: String, required: true },
        }, { _id: false })],
        default: undefined,
    },
    // How far ahead rates have been written, so a push can extend the window
    // instead of rewriting all 730 nights every time.
    calendarPushedThrough: { type: Date },
    lastCalendarPushAt: { type: Date },
}, { timestamps: true });

// One mapping per room type.
nestizRoomType.index({ propertyId: 1, unitTypeSlug: 1 }, { unique: true });
// And one room type per Nestiz listing. Partial, because the row exists
// before the listing does - every unmapped row would otherwise collide on null.
nestizRoomType.index(
    { nestizListingId: 1 },
    { unique: true, partialFilterExpression: { nestizListingId: { $type: 'string' } } }
);
nestizRoomType.index({ externalId: 1 }, { unique: true });

const NestizRoomType = mongoose.model('NestizRoomType', nestizRoomType);

export default NestizRoomType;

/** True when this room type has everything it needs to go live. */
export function isRoomTypeReady(doc: { otaRateUSD?: number | null; units?: number | null }): boolean {
    return typeof doc.otaRateUSD === 'number' && doc.otaRateUSD > 0
        && typeof doc.units === 'number' && doc.units > 0;
}
