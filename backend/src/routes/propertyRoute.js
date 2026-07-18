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
const property_1 = __importDefault(require("../models/property"));
const Unit_1 = __importDefault(require("../models/Unit"));
const icalExport_1 = require("../utils/icalExport");
const availability_1 = require("../utils/availability");
const unitRoute_1 = require("./unitRoute");
const router = (0, express_1.Router)();
// How far ahead to compute occupancy for the Booking.com export - far enough
// to cover realistic advance bookings without an unbounded/expensive scan.
const EXPORT_WINDOW_MONTHS = 18;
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
        res.json(properties);
    }
    catch (error) {
        res.status(500).json({ message: 'Error fetching properties' });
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
 *    responses:
 *      201:
 *        description: Property created successfully
 *      500:
 *        description: Error creating property
 */
router.post('/', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { title, location, description, rating, type, price, units, status, icalUrl, images, manageUnitsManually } = req.body;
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
router.put('/:id', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { id } = req.params;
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
router.delete('/:id', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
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