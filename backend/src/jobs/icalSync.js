"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.startIcalSync = exports.syncIcalBookings = void 0;
const node_cron_1 = __importDefault(require("node-cron"));
const node_ical_1 = __importDefault(require("node-ical"));
const property_1 = __importDefault(require("../models/property"));
const Unit_1 = __importDefault(require("../models/Unit"));
const Booking_1 = __importDefault(require("../models/Booking"));
const availability_1 = require("../utils/availability");
// Guards against overlapping runs (e.g. the immediate startup sync in index.ts
// racing a cron tick) - without this, two concurrent runs could each fetch the
// same feed and both try to create bookings for the same events.
let isSyncRunning = false;
// If we export our own (non-booking.com) bookings to Booking.com's calendar
// sync (see utils/icalExport.ts) so it blocks those dates, Booking.com will
// very likely reflect that block back into its own exported feed - which we
// pull from right here. Without this guard, that would come back around as a
// brand new "Booking.com Guest" booking duplicating an existing manual one.
// Booking.com assigns its own UID to the reflected block, so we can't match
// by UID - matching by date range is the only signal available. A day of
// slack absorbs timezone-of-day differences between how we store a date and
// how Booking.com re-encodes an imported all-day block.
const DATE_MATCH_TOLERANCE_MS = 24 * 60 * 60 * 1000;
function isLikelySelfReflectedBooking(propertyId, checkIn, checkOut) {
    return __awaiter(this, void 0, void 0, function* () {
        const existing = yield Booking_1.default.findOne({
            propertyId,
            source: { $ne: 'booking.com' },
            checkIn: {
                $gte: new Date(checkIn.getTime() - DATE_MATCH_TOLERANCE_MS),
                $lte: new Date(checkIn.getTime() + DATE_MATCH_TOLERANCE_MS),
            },
            checkOut: {
                $gte: new Date(checkOut.getTime() - DATE_MATCH_TOLERANCE_MS),
                $lte: new Date(checkOut.getTime() + DATE_MATCH_TOLERANCE_MS),
            },
        });
        return !!existing;
    });
}
/**
 * Syncs one iCal feed's events into Bookings, but does NOT delete stale ones -
 * that happens in a second pass across all of a property's feeds (see
 * syncIcalBookings) so one unit's cleanup can never race another unit's (or
 * the legacy property-level feed's) create/update step within the same run.
 */
function syncOneFeed(_a) {
    return __awaiter(this, arguments, void 0, function* ({ url, propertyId, unitId, label }) {
        var _b, _c;
        console.log(`[iCal Sync] Fetching ${label}...`);
        let created = 0;
        let updated = 0;
        const seenUids = [];
        const events = yield node_ical_1.default.async.fromURL(url);
        // Some feeds repeat the same reservation as more than one VEVENT block -
        // de-dupe by UID before touching the database.
        const eventsByUid = new Map();
        for (const event of Object.values(events)) {
            if (!event || event.type !== 'VEVENT' || !event.uid)
                continue;
            eventsByUid.set(event.uid, event);
        }
        for (const event of eventsByUid.values()) {
            seenUids.push(event.uid);
            try {
                const checkIn = event.start;
                const checkOut = event.end;
                if (yield isLikelySelfReflectedBooking(propertyId, checkIn, checkOut)) {
                    console.log(`[iCal Sync]   ${label}: skipping event ${event.uid} - matches an existing non-booking.com booking for these dates, likely our own export reflected back`);
                    continue;
                }
                // Looked up by {propertyId, source, icalUid} only - NOT scoped by
                // unitId. The unique index backing this data is {propertyId,
                // icalUid}, not {propertyId, unitId, icalUid}: a booking synced
                // before this unit had its own feed (or synced via the legacy
                // property-level fallback with a guessed/unset unitId) still
                // needs to be found here so it's updated in place rather than
                // colliding with a duplicate-key error on create.
                const existingBooking = yield Booking_1.default.findOne({
                    propertyId,
                    source: 'booking.com',
                    icalUid: event.uid,
                });
                if (existingBooking) {
                    existingBooking.checkIn = checkIn;
                    existingBooking.checkOut = checkOut;
                    // Opportunistically attach the now-confident unit assignment
                    // (a per-unit feed always knows the answer) if this booking
                    // doesn't already belong to a different unit.
                    if (unitId && (!existingBooking.unitId || String(existingBooking.unitId) === String(unitId))) {
                        existingBooking.unitId = unitId;
                    }
                    yield existingBooking.save();
                    updated++;
                }
                else {
                    // A per-unit feed already knows which unit sold it. Only the
                    // legacy property-level feed (unitId === null) needs to guess
                    // via findAvailableUnit, same as before per-unit feeds existed.
                    const resolvedUnitId = (_c = unitId !== null && unitId !== void 0 ? unitId : (_b = (yield (0, availability_1.findAvailableUnit)(propertyId, checkIn, checkOut))) === null || _b === void 0 ? void 0 : _b._id) !== null && _c !== void 0 ? _c : null;
                    yield Booking_1.default.create({
                        propertyId,
                        unitId: resolvedUnitId,
                        guestName: 'Booking.com Guest',
                        checkIn,
                        checkOut,
                        source: 'booking.com',
                        status: 'confirmed',
                        icalUid: event.uid,
                    });
                    created++;
                }
            }
            catch (upsertError) {
                // Two processes syncing the same shared database at once (e.g. a
                // local dev run and the deployed instance) can both try to insert
                // the same new event - the unique index on (propertyId, icalUid)
                // turns that race into a duplicate-key error instead of a
                // duplicate row. The document already exists at that point, so
                // it's safe to just move on.
                if ((upsertError === null || upsertError === void 0 ? void 0 : upsertError.code) !== 11000)
                    throw upsertError;
            }
        }
        return { unitId, propertyId, seenUids, created, updated };
    });
}
const syncIcalBookings = () => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    if (isSyncRunning) {
        console.log('iCal sync already in progress, skipping this run');
        return;
    }
    isSyncRunning = true;
    try {
        console.log('Starting iCal sync...');
        const properties = yield property_1.default.find();
        for (const property of properties) {
            const unitsWithFeed = yield Unit_1.default.find({ propertyId: property._id, icalUrl: { $exists: true, $ne: '' } });
            // Phase 1: sync every feed for this property (per-unit feeds if any
            // exist, else the legacy property-level feed as a fallback).
            const results = [];
            if (unitsWithFeed.length > 0) {
                for (const unit of unitsWithFeed) {
                    try {
                        const result = yield syncOneFeed({
                            url: unit.icalUrl,
                            propertyId: property._id,
                            unitId: unit._id,
                            label: `unit "${unit.name}" of property ${property._id}`,
                        });
                        results.push(result);
                    }
                    catch (error) {
                        console.error(`Failed to sync unit "${unit.name}" (${unit._id}) of property ${property._id}:`, error);
                    }
                }
            }
            else if (property.icalUrl) {
                // Backward compatible: properties that haven't set up any
                // per-unit feeds keep syncing through their single
                // property-level feed exactly as before.
                try {
                    const result = yield syncOneFeed({
                        url: property.icalUrl,
                        propertyId: property._id,
                        unitId: null,
                        label: `property ${property._id} (legacy property-level feed)`,
                    });
                    results.push(result);
                }
                catch (error) {
                    console.error(`Failed to sync property ${property._id}:`, error);
                }
            }
            else {
                continue;
            }
            // Phase 2: cleanup, only after every feed for this property has
            // synced - so one unit's cleanup can't delete a booking that a
            // later-processed unit or the legacy feed was about to claim.
            for (const result of results) {
                const deleteQuery = {
                    propertyId: result.propertyId,
                    source: 'booking.com',
                    icalUid: { $nin: result.seenUids },
                    // booking.com's feed is a rolling window of
                    // current/upcoming reservations, not a full history, so a
                    // past stay disappearing from the feed just means it aged
                    // out of that window, not that it was cancelled.
                    checkOut: { $gte: new Date() },
                };
                if (result.unitId) {
                    // Scoped to this exact unit - can only ever prune bookings
                    // this unit's own feed already owns.
                    deleteQuery.unitId = result.unitId;
                }
                const deleted = yield Booking_1.default.deleteMany(deleteQuery);
                const label = result.unitId
                    ? `unit ${result.unitId} of property ${result.propertyId}`
                    : `property ${result.propertyId} (legacy property-level feed)`;
                console.log(`[iCal Sync] ${label}: ${result.created} created, ${result.updated} updated, ${(_a = deleted.deletedCount) !== null && _a !== void 0 ? _a : 0} removed`);
            }
        }
    }
    finally {
        isSyncRunning = false;
    }
});
exports.syncIcalBookings = syncIcalBookings;
const startIcalSync = () => {
    node_cron_1.default.schedule('0 * * * *', () => {
        console.log('Running iCal sync...');
        (0, exports.syncIcalBookings)();
    });
};
exports.startIcalSync = startIcalSync;
//# sourceMappingURL=icalSync.js.map