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
const express_1 = require("express");
const mongoose_1 = __importDefault(require("mongoose"));
const multer_1 = __importDefault(require("multer"));
const property_1 = __importDefault(require("../models/property"));
const Unit_1 = __importDefault(require("../models/Unit"));
const Booking_1 = __importDefault(require("../models/Booking"));
const cloudinary_1 = __importDefault(require("../cloudinary"));
const icalExport_1 = require("../utils/icalExport");
const availability_1 = require("../utils/availability");
const unitRoute_1 = require("./unitRoute");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
// How far ahead to compute occupancy for the Booking.com export - far enough
// to cover realistic advance bookings without an unbounded/expensive scan.
const EXPORT_WINDOW_MONTHS = 18;
const coverImageUpload = (0, multer_1.default)({ storage: multer_1.default.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const ALLOWED_COVER_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
/**
 * Validated before any DB write is attempted - client-side validation in
 * NewPropertyPage.tsx is UX only, this admin-gated route needs its own check.
 */
function validateUnitsList(unitsList) {
    var _a;
    if (!Array.isArray(unitsList) || unitsList.length === 0)
        return 'unitsList must be a non-empty array';
    const seenNames = new Set();
    for (const unit of unitsList) {
        const name = ((_a = unit.name) !== null && _a !== void 0 ? _a : '').trim();
        if (!name)
            return 'Every unit needs a name';
        const price = Number(unit.pricePerNight);
        if (!Number.isFinite(price) || price <= 0)
            return 'Every unit needs a price greater than 0';
        const key = name.toLowerCase();
        if (seenNames.has(key))
            return 'Unit names must be unique';
        seenNames.add(key);
    }
    return null;
}
/**
 * @swagger
 * /api/properties/{id}/ical-export.ics:
 *  get:
 *    summary: Get a live iCal feed of this property's fully-booked date ranges, for pasting into Booking.com's Extranet calendar sync (Rates & Availability -> Sync Calendars -> Import calendar) so it blocks those dates there too.
 *    parameters:
 *      - in: path
 *        name: id
 *        schema:
 *          type: string
 *        required: true
 *      - in: query
 *        name: unitId
 *        schema:
 *          type: string
 *        required: false
 *        description: If given, the feed covers only this unit's own bookings instead of the whole property's aggregate occupancy.
 *    responses:
 *      200:
 *        description: text/calendar feed
 *      404:
 *        description: unitId given but it doesn't belong to this property
 *      500:
 *        description: Error generating the feed
 */
router.get('/:id/ical-export.ics', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // Built with Date.UTC rather than setHours(0,0,0,0) - the latter zeroes
        // to the *server's local* midnight, which drifts from the UTC-midnight
        // boundaries bookings are stored at (e.g. Sri Lanka time is UTC+5:30),
        // shifting which calendar day a booking's occupancy gets attributed to.
        const now = new Date();
        const rangeStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
        const rangeEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + EXPORT_WINDOW_MONTHS, now.getUTCDate()));
        let unitId = req.query.unitId;
        if (Array.isArray(unitId))
            unitId = unitId[0];
        let closedRanges;
        if (unitId) {
            const unit = yield Unit_1.default.findOne({ _id: unitId, propertyId: req.params.id });
            if (!unit) {
                res.status(404).json({ message: 'Unit not found for this property' });
                return;
            }
            // Per-unit occupancy is just that one unit's own bookings - no
            // "how many units are taken" threshold needed.
            closedRanges = yield (0, availability_1.getUnitOccupiedDateRanges)(unit._id, rangeStart, rangeEnd);
        }
        else {
            // A date only counts as "closed" once every unit is taken - a single
            // booking no longer closes a multi-unit property. Booking.com already
            // has its own bookings blocked, so those are naturally still counted
            // toward occupancy here (getFullyOccupiedDateRanges counts all
            // sources) without needing to export them back to Booking.com itself.
            closedRanges = yield (0, availability_1.getFullyOccupiedDateRanges)(req.params.id, rangeStart, rangeEnd);
        }
        const ics = (0, icalExport_1.buildIcsFeed)(closedRanges.map((range) => ({
            _id: `closed-${range.start.getTime()}`,
            checkIn: range.start,
            checkOut: range.end,
        })));
        res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
        res.send(ics);
    }
    catch (error) {
        res.status(500).json({ message: 'Error generating iCal export' });
    }
}));
// Everything below this point requires a logged-in user - the export feed
// above must stay public since Booking.com's own servers fetch it directly.
router.use(auth_1.authenticate);
/**
 * @swagger
 * /api/properties:
 *  get:
 *    summary: Get all properties
 *    responses:
 *      200:
 *        description: A list of properties
 */
router.get('/', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const properties = yield property_1.default.find();
        const propertyIds = properties.map((p) => p._id);
        const units = yield Unit_1.default.find({ propertyId: { $in: propertyIds } });
        const unitsByProperty = new Map();
        for (const unit of units) {
            const key = String(unit.propertyId);
            if (!unitsByProperty.has(key))
                unitsByProperty.set(key, []);
            unitsByProperty.get(key).push(unit);
        }
        // Which units have a non-cancelled booking covering "today" - used to
        // compute how many of a property's units are actually free right now.
        //
        // "Today" has to be Sri Lanka's calendar day, not the server's raw
        // UTC date: booking dates are stored as UTC-midnight of the intended
        // *Sri Lanka* day (e.g. checkIn "2026-07-20" -> 2026-07-20T00:00:00Z,
        // same convention as the iCal export above), but `new Date()` reflects
        // the actual current instant - reading its UTC calendar fields
        // directly is wrong for roughly the first 5.5 hours of each Sri Lanka
        // day (00:00-05:30 SLT), during which UTC's own calendar date is
        // still "yesterday". Shifting by the SLT offset before reading the
        // date fields aligns "today" with the same day bookings are stored
        // against, all day long.
        const SRI_LANKA_OFFSET_MS = 5.5 * 60 * 60 * 1000;
        const nowInSriLanka = new Date(Date.now() + SRI_LANKA_OFFSET_MS);
        const todayStart = new Date(Date.UTC(nowInSriLanka.getUTCFullYear(), nowInSriLanka.getUTCMonth(), nowInSriLanka.getUTCDate()));
        const todayEnd = new Date(Date.UTC(nowInSriLanka.getUTCFullYear(), nowInSriLanka.getUTCMonth(), nowInSriLanka.getUTCDate() + 1));
        const unitIds = units.map((u) => u._id);
        const todaysBookings = yield Booking_1.default.find({
            unitId: { $in: unitIds },
            status: { $ne: 'Cancelled' },
            checkIn: { $lt: todayEnd },
            checkOut: { $gt: todayStart },
        });
        const bookedUnitIdsToday = new Set(todaysBookings.map((b) => String(b.unitId)));
        const enriched = properties.map((property) => {
            var _a;
            const propertyUnits = (_a = unitsByProperty.get(String(property._id))) !== null && _a !== void 0 ? _a : [];
            const prices = propertyUnits
                .map((u) => u.pricePerNight)
                .filter((value) => typeof value === 'number');
            const syncedCount = propertyUnits.filter((u) => u.icalUrl).length;
            const activeUnits = propertyUnits.filter((u) => u.status === 'Active');
            const bookedActiveToday = activeUnits.filter((u) => bookedUnitIdsToday.has(String(u._id))).length;
            let priceMin = prices.length ? Math.min(...prices) : null;
            let priceMax = prices.length ? Math.max(...prices) : null;
            if (priceMin === null && typeof property.price === 'number') {
                // Legacy fallback: properties/units created before per-unit
                // pricing existed never got a Unit.pricePerNight, so without
                // this every pre-existing property would regress to showing
                // no price at all.
                priceMin = property.price;
                priceMax = property.price;
            }
            return Object.assign(Object.assign({}, property.toObject()), { unitsSummary: {
                    count: propertyUnits.length,
                    activeCount: activeUnits.length,
                    // null (not 0) when there are no active units to report on
                    // at all, so the frontend can show "N/A" instead of a
                    // misleading "0/0 available".
                    availableToday: activeUnits.length > 0 ? Math.max(0, activeUnits.length - bookedActiveToday) : null,
                    priceMin,
                    priceMax,
                    syncedCount,
                    // icalSync.ts only falls back to Property.icalUrl when zero
                    // units have their own feed - without this flag, such a
                    // property would misleadingly show "0/N synced" even
                    // though it's actively syncing via that fallback.
                    usesLegacyIcalFallback: Boolean(property.icalUrl) && syncedCount === 0,
                } });
        });
        res.json(enriched);
    }
    catch (error) {
        res.status(500).json({ message: 'Error fetching properties' });
    }
}));
/**
 * @swagger
 * /api/properties/{id}/availability:
 *  get:
 *    summary: Check which of a property's Active units are free for a given date range
 *    parameters:
 *      - in: path
 *        name: id
 *        required: true
 *        schema:
 *          type: string
 *      - in: query
 *        name: checkIn
 *        required: true
 *        schema:
 *          type: string
 *          format: date
 *      - in: query
 *        name: checkOut
 *        required: true
 *        schema:
 *          type: string
 *          format: date
 *    responses:
 *      200:
 *        description: One entry per Active unit - { unitId, available }
 *      400:
 *        description: Missing or invalid checkIn/checkOut
 *      500:
 *        description: Error checking availability
 */
router.get('/:id/availability', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const id = req.params.id;
        const { checkIn, checkOut } = req.query;
        if (!checkIn || !checkOut) {
            res.status(400).json({ message: 'checkIn and checkOut are required' });
            return;
        }
        const checkInDate = new Date(checkIn);
        const checkOutDate = new Date(checkOut);
        if (Number.isNaN(checkInDate.getTime()) || Number.isNaN(checkOutDate.getTime()) || checkOutDate <= checkInDate) {
            res.status(400).json({ message: 'checkOut must be a valid date after checkIn' });
            return;
        }
        const propertyUnits = yield Unit_1.default.find({ propertyId: id, status: 'Active' });
        const unitIds = propertyUnits.map((u) => u._id);
        // Same isUnitAvailable semantics as the real booking-creation conflict
        // check (excludes Cancelled bookings) - so this checker never tells
        // staff a unit is free when POST /bookings would actually reject it.
        const overlapping = yield Booking_1.default.find({
            unitId: { $in: unitIds },
            status: { $ne: 'Cancelled' },
            checkIn: { $lt: checkOutDate },
            checkOut: { $gt: checkInDate },
        });
        const bookedUnitIds = new Set(overlapping.map((b) => String(b.unitId)));
        res.json(propertyUnits.map((unit) => ({
            unitId: String(unit._id),
            available: !bookedUnitIds.has(String(unit._id)),
        })));
    }
    catch (error) {
        res.status(500).json({ message: 'Error checking availability' });
    }
}));
/**
 * @swagger
 * /api/properties:
 *  post:
 *    summary: Create a new property
 *    requestBody:
 *      required: true
 *      content:
 *        application/json:
 *          schema:
 *            type: object
 *            properties:
 *              title:
 *                type: string
 *              location:
 *                type: string
 *              description:
 *                type: string
 *              rating:
 *                type: number
 *              type:
 *                type: string
 *              price:
 *                type: number
 *              units:
 *                type: number
 *              status:
 *                type: string
 *              icalUrl:
 *                type: string
 *              images:
 *                type: array
 *                items:
 *                  type: string
 *              manageUnitsManually:
 *                type: boolean
 *                description: If true, skip auto-creating generic "Unit N" records - the caller will create its own units via POST /api/units right after.
 *              unitsList:
 *                type: array
 *                description: Create the property and exactly these named units together, atomically (a transaction) - if any unit fails validation/creation, nothing is created. Takes priority over manageUnitsManually/units-count auto-creation when present and non-empty.
 *                items:
 *                  type: object
 *                  properties:
 *                    name:
 *                      type: string
 *                    type:
 *                      type: string
 *                    pricePerNight:
 *                      type: number
 *                    icalUrl:
 *                      type: string
 *    responses:
 *      201:
 *        description: Property created successfully
 *      400:
 *        description: Invalid unitsList (missing/duplicate name, non-positive price)
 *      500:
 *        description: Error creating property
 */
router.post('/', auth_1.requireAdmin, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { title, location, description, rating, type, price, units, status, icalUrl, images, manageUnitsManually, unitsList } = req.body;
    if (Array.isArray(unitsList) && unitsList.length > 0) {
        const validationError = validateUnitsList(unitsList);
        if (validationError) {
            res.status(400).json({ message: validationError });
            return;
        }
        // Atomic: the property and all of its units are created together, or
        // not at all. Uses a transaction rather than a manual
        // create-then-delete-on-failure rollback - Atlas (including the free
        // M0 tier) always runs as a replica set, so transactions are
        // available, and they close two gaps a manual rollback can't: a
        // concurrent GET could observe the half-created property in the
        // window before rollback runs, and a crash between the failed insert
        // and the cleanup delete would leave an orphaned property behind.
        const session = yield mongoose_1.default.startSession();
        try {
            let createdProperty;
            let createdUnits = [];
            yield session.withTransaction(() => __awaiter(void 0, void 0, void 0, function* () {
                const [property] = yield property_1.default.create([{ title, location, description, rating, type, price, status, icalUrl, images, units: unitsList.length }], { session });
                if (!property)
                    throw new Error('Failed to create property');
                createdProperty = property;
                createdUnits = yield Unit_1.default.insertMany(unitsList.map((unit) => {
                    var _a;
                    return ({
                        propertyId: property._id,
                        name: unit.name.trim(),
                        type: unit.type,
                        pricePerNight: Number(unit.pricePerNight),
                        icalUrl: ((_a = unit.icalUrl) === null || _a === void 0 ? void 0 : _a.trim()) || undefined,
                    });
                }), { session, ordered: true });
            }));
            res.status(201).json(Object.assign(Object.assign({}, createdProperty.toObject()), { units: createdUnits }));
        }
        catch (error) {
            const message = (error === null || error === void 0 ? void 0 : error.code) === 11000
                ? 'A unit with that name already exists for this property'
                : 'Could not create the property and its units';
            res.status(400).json({ message });
        }
        finally {
            yield session.endSession();
        }
        return;
    }
    try {
        const newProperty = new property_1.default({ title, location, description, rating, type, price, units, status, icalUrl, images });
        yield newProperty.save();
        // A new property should be immediately bookable without a separate
        // manual "add units" step - create its Unit records up front. Skipped
        // for villas/bungalows, which are always sold as one whole property,
        // and skipped entirely when the caller is about to create its own
        // named units via POST /api/units (manageUnitsManually).
        if (!manageUnitsManually && (0, unitRoute_1.propertyTypeNeedsUnits)(type)) {
            yield (0, unitRoute_1.ensureUnitsForProperty)(String(newProperty._id), units);
        }
        res.status(201).json(newProperty);
    }
    catch (error) {
        res.status(500).json({ message: 'Error creating property' });
    }
}));
/**
 * @swagger
 * /api/properties/{id}/cover-image:
 *  post:
 *    summary: Upload (or replace) a property's cover image. Stored on Cloudinary - only the resulting URL is saved on the property.
 *    parameters:
 *      - in: path
 *        name: id
 *        required: true
 *        schema:
 *          type: string
 *    requestBody:
 *      required: true
 *      content:
 *        multipart/form-data:
 *          schema:
 *            type: object
 *            properties:
 *              file:
 *                type: string
 *                format: binary
 *    responses:
 *      200:
 *        description: Property updated with the new coverImage URL
 *      400:
 *        description: Missing file or unsupported image type
 *      404:
 *        description: Property not found
 *      500:
 *        description: Error uploading cover image
 */
router.post('/:id/cover-image', auth_1.requireAdmin, coverImageUpload.single('file'), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const id = req.params.id;
        if (!req.file) {
            res.status(400).json({ message: 'file is required' });
            return;
        }
        if (!ALLOWED_COVER_IMAGE_TYPES.includes(req.file.mimetype)) {
            res.status(400).json({ message: 'Only JPG, PNG, or WEBP images are allowed' });
            return;
        }
        const dataUri = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
        const result = yield cloudinary_1.default.uploader.upload(dataUri, { folder: 'lemas-properties' });
        const updated = yield property_1.default.findByIdAndUpdate(id, { coverImage: result.secure_url }, { new: true });
        if (!updated) {
            res.status(404).json({ message: 'Property not found' });
            return;
        }
        res.json(updated);
    }
    catch (error) {
        res.status(500).json({ message: 'Error uploading cover image' });
    }
}));
/**
 * @swagger
 * /api/properties/{id}/cover-image-position:
 *  put:
 *    summary: Set which part of the cover image stays visible when it's cropped (a CSS object-position value, e.g. "50% 30%" or "center").
 *    parameters:
 *      - in: path
 *        name: id
 *        required: true
 *        schema:
 *          type: string
 *    requestBody:
 *      required: true
 *      content:
 *        application/json:
 *          schema:
 *            type: object
 *            properties:
 *              position:
 *                type: string
 *    responses:
 *      200:
 *        description: Property updated with the new coverImagePosition
 *      400:
 *        description: Missing or invalid position
 *      404:
 *        description: Property not found
 *      500:
 *        description: Error updating cover image position
 */
router.put('/:id/cover-image-position', auth_1.requireAdmin, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const id = req.params.id;
        const { position } = req.body;
        // Only ever set by the click-to-reposition UI as "<0-100>% <0-100>%"
        // or "center" - reject anything else rather than storing arbitrary
        // CSS that would flow straight into a style attribute.
        const isValid = typeof position === 'string'
            && (position === 'center' || /^\d{1,3}(\.\d+)?% \d{1,3}(\.\d+)?%$/.test(position));
        if (!isValid) {
            res.status(400).json({ message: 'position must be "center" or "<x>% <y>%"' });
            return;
        }
        const updated = yield property_1.default.findByIdAndUpdate(id, { coverImagePosition: position }, { new: true });
        if (!updated) {
            res.status(404).json({ message: 'Property not found' });
            return;
        }
        res.json(updated);
    }
    catch (error) {
        res.status(500).json({ message: 'Error updating cover image position' });
    }
}));
/**
 * @swagger
 * /api/properties/{id}:
 *  put:
 *    summary: Update a property
 *    parameters:
 *      - in: path
 *        name: id
 *        schema:
 *          type: string
 *        required: true
 *    requestBody:
 *      required: true
 *      content:
 *        application/json:
 *          schema:
 *            type: object
 *            properties:
 *              title:
 *                type: string
 *              location:
 *                type: string
 *              description:
 *                type: string
 *              rating:
 *                type: number
 *              type:
 *                type: string
 *              price:
 *                type: number
 *              units:
 *                type: number
 *              status:
 *                type: string
 *              icalUrl:
 *                type: string
 *              images:
 *                type: array
 *                items:
 *                  type: string
 *    responses:
 *      200:
 *        description: Property updated successfully
 *      500:
 *        description: Error updating property
 */
router.put('/:id', auth_1.requireAdmin, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const id = req.params.id;
        const { title, location, description, rating, type, price, units, status, icalUrl, images, manageUnitsManually } = req.body;
        const updatedProperty = yield property_1.default.findByIdAndUpdate(id, { title, location, description, rating, type, price, units, status, icalUrl, images }, { new: true });
        if (!updatedProperty) {
            return res.status(404).json({ message: 'Property not found' });
        }
        // If the unit count went up, top up with new "Unit N" records. Never
        // removes units on a decrease - an existing unit may have booking history.
        // Skipped for villas/bungalows - see propertyTypeNeedsUnits - and
        // skipped when the caller manages units itself (manageUnitsManually).
        if (units !== undefined && !manageUnitsManually && (0, unitRoute_1.propertyTypeNeedsUnits)(type)) {
            yield (0, unitRoute_1.ensureUnitsForProperty)(id, units);
        }
        res.json(updatedProperty);
    }
    catch (error) {
        res.status(500).json({ message: 'Error updating property' });
    }
}));
/**
 * @swagger
 * /api/properties/{id}:
 *  delete:
 *    summary: Delete a property
 *    parameters:
 *      - in: path
 *        name: id
 *        schema:
 *          type: string
 *        required: true
 *    responses:
 *      200:
 *        description: Property deleted successfully
 *      500:
 *        description: Error deleting property
 */
router.delete('/:id', auth_1.requireAdmin, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { id } = req.params;
        const deletedProperty = yield property_1.default.findByIdAndDelete(id);
        if (!deletedProperty) {
            return res.status(404).json({ message: 'Property not found' });
        }
        res.json({ message: 'Property deleted successfully' });
    }
    catch (error) {
        res.status(500).json({ message: 'Error deleting property' });
    }
}));
exports.default = router;
//# sourceMappingURL=propertyRoute.js.map