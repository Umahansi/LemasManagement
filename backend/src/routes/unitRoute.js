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
exports.propertyTypeNeedsUnits = propertyTypeNeedsUnits;
exports.ensureUnitsForProperty = ensureUnitsForProperty;
const express_1 = require("express");
const Unit_1 = __importDefault(require("../models/Unit"));
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
router.use(auth_1.authenticate);
/**
 * Villas and bungalows are always sold as one whole property - there's no
 * real "second unit" to sell, so forcing a "Unit 1" record and a unit
 * selector onto every booking for these types would just be friction with no
 * benefit. Every other property type (cabana, resort, hotel, room, etc.) can
 * have multiple independently-bookable units, so the units feature applies
 * to those by default.
 */
function propertyTypeNeedsUnits(type) {
    if (!type)
        return true;
    const lower = type.toLowerCase();
    return !(lower.includes('villa') || lower.includes('bungalow'));
}
/**
 * Creates any missing "Unit N" documents for a property up to desiredCount,
 * skipping ones that already exist by name. Only ever adds units, never
 * removes them (shrinking a property's unit count shouldn't silently delete
 * a unit that might have booking history). Shared by property creation/update
 * and the one-time backfill for properties that existed before units did.
 */
function ensureUnitsForProperty(propertyId, desiredCount) {
    return __awaiter(this, void 0, void 0, function* () {
        const existing = yield Unit_1.default.find({ propertyId });
        const existingNames = new Set(existing.map((u) => u.name));
        const created = [];
        for (let i = 1; i <= desiredCount; i++) {
            const name = `Unit ${i}`;
            if (existingNames.has(name))
                continue;
            created.push({ propertyId, name });
        }
        if (created.length > 0) {
            yield Unit_1.default.insertMany(created);
        }
        return Unit_1.default.find({ propertyId });
    });
}
/**
 * @swagger
 * /api/units:
 *  get:
 *    summary: Get units for a property
 *    parameters:
 *      - in: query
 *        name: propertyId
 *        required: true
 *        schema:
 *          type: string
 *    responses:
 *      200:
 *        description: A list of units
 */
router.get('/', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        let { propertyId } = req.query;
        if (Array.isArray(propertyId))
            propertyId = propertyId[0];
        if (!propertyId) {
            res.status(400).json({ message: 'propertyId is required' });
            return;
        }
        const units = yield Unit_1.default.find({ propertyId: propertyId });
        res.json(units);
    }
    catch (error) {
        res.status(500).json({ message: 'Error fetching units' });
    }
}));
/**
 * @swagger
 * /api/units:
 *  post:
 *    summary: Create a unit, or bulk-create several at once
 *    requestBody:
 *      required: true
 *      content:
 *        application/json:
 *          schema:
 *            type: object
 *            properties:
 *              propertyId:
 *                type: string
 *              name:
 *                type: string
 *              count:
 *                type: number
 *              capacity:
 *                type: number
 *              pricePerNight:
 *                type: number
 *              icalUrl:
 *                type: string
 *    responses:
 *      201:
 *        description: Unit(s) created successfully
 *      400:
 *        description: Missing propertyId, or neither name nor count provided
 *      500:
 *        description: Error creating unit(s)
 */
router.post('/', auth_1.requireAdmin, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { propertyId, name, count, capacity, pricePerNight, icalUrl } = req.body;
        if (!propertyId) {
            res.status(400).json({ message: 'propertyId is required' });
            return;
        }
        if (count) {
            // Bulk-create: name continues after however many units already exist,
            // so calling this repeatedly (e.g. "add 5 more") doesn't collide with
            // existing "Unit N" names. Generic quick-add - no per-unit details.
            const existingCount = yield Unit_1.default.countDocuments({ propertyId });
            const toCreate = Array.from({ length: Number(count) }, (_, i) => ({
                propertyId,
                name: `Unit ${existingCount + i + 1}`,
            }));
            const units = yield Unit_1.default.insertMany(toCreate);
            res.status(201).json(units);
            return;
        }
        if (!name) {
            res.status(400).json({ message: 'Either name or count is required' });
            return;
        }
        const unit = yield Unit_1.default.create({ propertyId, name, capacity, pricePerNight, icalUrl });
        res.status(201).json(unit);
    }
    catch (error) {
        res.status(500).json({ message: 'Error creating unit' });
    }
}));
/**
 * @swagger
 * /api/units/{id}:
 *  put:
 *    summary: Rename a unit or change its status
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
 *              name:
 *                type: string
 *              status:
 *                type: string
 *    responses:
 *      200:
 *        description: Unit updated successfully
 *      404:
 *        description: Unit not found
 *      500:
 *        description: Error updating unit
 */
router.put('/:id', auth_1.requireAdmin, (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { name, status } = req.body;
        const update = {};
        if (name !== undefined)
            update.name = name;
        if (status !== undefined)
            update.status = status;
        const unit = yield Unit_1.default.findByIdAndUpdate(req.params.id, update, { new: true });
        if (!unit) {
            res.status(404).json({ message: 'Unit not found' });
            return;
        }
        res.json(unit);
    }
    catch (error) {
        res.status(500).json({ message: 'Error updating unit' });
    }
}));
exports.default = router;
//# sourceMappingURL=unitRoute.js.map