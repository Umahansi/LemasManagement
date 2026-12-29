import { Router, Request, Response } from "express"
import type { Types } from "mongoose"
import Unit from "./Unit"
import Booking from "../bookings/Booking"
import ChannelConnection from "../channels/ChannelConnection"
import { authenticate, requireAdmin, requireStaff } from "../auth/auth"
import { auditUnitRatesChanged, auditUnitUpdated, auditUnitsCreated, auditUnitsDeleted } from '../audit/propertyAudit';

const router = Router();
router.use(authenticate, requireStaff);

/**
 * Villas and bungalows are always sold as one whole property - there's no
 * real "second unit" to sell, so forcing a "Unit 1" record and a unit
 * selector onto every booking for these types would just be friction with no
 * benefit. Every other property type (cabana, resort, hotel, room, etc.) can
 * have multiple independently-bookable units, so the units feature applies
 * to those by default.
 */
export function propertyTypeNeedsUnits(type?: string): boolean {
    if (!type) return true;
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
export async function ensureUnitsForProperty(propertyId: string, desiredCount: number) {
    const existing = await Unit.find({ propertyId });
    const existingNames = new Set(existing.map((u) => u.name));
    const created = [];

    for (let i = 1; i <= desiredCount; i++) {
        const name = `Unit ${i}`;
        if (existingNames.has(name)) continue;
        created.push({ propertyId, name });
    }

    if (created.length > 0) {
        await Unit.insertMany(created);
    }

    return Unit.find({ propertyId });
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
router.get('/', async (req: Request, res: Response) => {
    try {
        let { propertyId } = req.query;
        if (Array.isArray(propertyId)) propertyId = propertyId[0];
        if (!propertyId) {
            res.status(400).json({ message: 'propertyId is required' });
            return;
        }
        const units = await Unit.find({ propertyId: propertyId as string });
        res.json(units);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching units' });
    }
});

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
router.post('/', requireAdmin, async (req: Request, res: Response) => {
    try {
        const { propertyId, name, count, capacity, pricePerNight, icalUrl, type, names: requestedNames } = req.body;
        if (!propertyId) {
            res.status(400).json({ message: 'propertyId is required' });
            return;
        }

        // Rooms of a room type: { type, count, pricePerNight? } creates
        // "<type> N" rooms, numbered after that type's existing rooms and
        // skipping any name already taken in this property.
        const roomType = typeof type === 'string' ? type.trim() : '';

        // Rooms with chosen names, e.g. { type: "Deluxe Room", names: ["100", "101", "102"] }.
        if (roomType && Array.isArray(requestedNames) && requestedNames.length > 0) {
            const cleaned = requestedNames.map((n: unknown) => String(n ?? '').trim()).filter(Boolean);
            if (cleaned.length !== requestedNames.length || cleaned.length > 200) {
                res.status(400).json({ message: 'Every room needs a name (up to 200 at a time)' });
                return;
            }
            const lower = cleaned.map((n) => n.toLowerCase());
            if (new Set(lower).size !== lower.length) {
                res.status(400).json({ message: 'Room names must be different' });
                return;
            }
            const taken = new Set((await Unit.find({ propertyId }).select('name').lean()).map((u) => String(u.name).toLowerCase()));
            const clashes = cleaned.filter((n) => taken.has(n.toLowerCase()));
            if (clashes.length > 0) {
                res.status(409).json({ message: `Already used in this property: ${clashes.slice(0, 5).join(', ')}${clashes.length > 5 ? '…' : ''}` });
                return;
            }
            const units = await Unit.insertMany(
                cleaned.map((roomName) => ({
                    propertyId,
                    name: roomName,
                    type: roomType,
                    ...(pricePerNight != null && pricePerNight !== '' ? { pricePerNight: Number(pricePerNight) } : {}),
                    ...(capacity != null && capacity !== '' ? { capacity: Number(capacity) } : {}),
                }))
            );
            auditUnitsCreated(req, propertyId, units);
            res.status(201).json(units);
            return;
        }

        if (count && roomType) {
            const n = Math.floor(Number(count));
            if (!Number.isFinite(n) || n < 1 || n > 200) {
                res.status(400).json({ message: 'count must be between 1 and 200' });
                return;
            }
            const taken = new Set((await Unit.find({ propertyId }).select('name').lean()).map((u) => String(u.name).toLowerCase()));
            const names: string[] = [];
            for (let i = 1; names.length < n; i++) {
                const candidate = `${roomType} ${i}`;
                if (!taken.has(candidate.toLowerCase())) names.push(candidate);
            }
            const units = await Unit.insertMany(
                names.map((roomName) => ({
                    propertyId,
                    name: roomName,
                    type: roomType,
                    ...(pricePerNight != null && pricePerNight !== '' ? { pricePerNight: Number(pricePerNight) } : {}),
                    ...(capacity != null && capacity !== '' ? { capacity: Number(capacity) } : {}),
                }))
            );
            auditUnitsCreated(req, propertyId, units);
            res.status(201).json(units);
            return;
        }

        if (count) {
            // Bulk-create: name continues after however many units already exist,
            // so calling this repeatedly (e.g. "add 5 more") doesn't collide with
            // existing "Unit N" names. Generic quick-add - no per-unit details.
            const existingCount = await Unit.countDocuments({ propertyId });
            const toCreate = Array.from({ length: Number(count) }, (_, i) => ({
                propertyId,
                name: `Unit ${existingCount + i + 1}`,
            }));
            const units = await Unit.insertMany(toCreate);
            auditUnitsCreated(req, propertyId, units);
            res.status(201).json(units);
            return;
        }

        if (!name) {
            res.status(400).json({ message: 'Either name or count is required' });
            return;
        }

        const unit = await Unit.create({ propertyId, name, capacity, pricePerNight, icalUrl, ...(roomType ? { type: roomType } : {}) });
        auditUnitsCreated(req, propertyId, [unit]);
        res.status(201).json(unit);
    } catch (error) {
        res.status(500).json({ message: 'Error creating unit' });
    }
});

const RATE_KEYS = ['RO', 'BB', 'HB', 'FB', 'extraBed', 'extraBB', 'extraHB', 'extraFB'] as const;

/**
 * @swagger
 * /api/units/rates:
 *  put:
 *    summary: Set the standard rates of some rooms (normally every room of one room type) in one currency. Rates left out or blank are cleared.
 *    requestBody:
 *      required: true
 *      content:
 *        application/json:
 *          schema:
 *            type: object
 *            properties:
 *              propertyId:
 *                type: string
 *              unitIds:
 *                type: array
 *                items:
 *                  type: string
 *              currency:
 *                type: string
 *                enum: [LKR, USD]
 *              rates:
 *                type: object
 *    responses:
 *      200:
 *        description: The updated rooms
 *      400:
 *        description: Invalid currency or amount
 */
router.put('/rates', requireAdmin, async (req: Request, res: Response) => {
    try {
        const { propertyId, unitIds, currency, rates } = req.body ?? {};
        if (!propertyId || !Array.isArray(unitIds) || unitIds.length === 0 || !['LKR', 'USD'].includes(currency)) {
            res.status(400).json({ message: 'propertyId, unitIds and a currency (LKR or USD) are required' });
            return;
        }
        const clean: Record<string, number> = {};
        for (const key of RATE_KEYS) {
            const value = rates?.[key];
            if (value === undefined || value === null || value === '') continue;
            const n = Number(value);
            if (!Number.isFinite(n) || n < 0) {
                res.status(400).json({ message: 'Rates must be positive numbers' });
                return;
            }
            clean[key] = n;
        }
        const filter = { _id: { $in: unitIds }, propertyId };
        const before = await Unit.find(filter).lean();
        await Unit.updateMany(filter, {
            $set: {
                [`rateCard.${currency}`]: clean,
                ...(currency === 'LKR' && clean.RO !== undefined ? { pricePerNight: clean.RO } : {}),
            },
        });
        const after = await Unit.find(filter);
        auditUnitRatesChanged(req, propertyId, before, after, currency);
        res.json(after);
    } catch (error) {
        res.status(500).json({ message: 'Error saving rates' });
    }
});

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
router.put('/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
        const { name, status, type, pricePerNight } = req.body;
        const update: Record<string, unknown> = {};
        if (name !== undefined) {
            const trimmed = String(name).trim();
            if (!trimmed) {
                res.status(400).json({ message: 'Room name cannot be empty' });
                return;
            }
            update.name = trimmed;
        }
        if (status !== undefined) update.status = status;
        // The room's category (room type).
        if (type !== undefined) {
            const trimmedType = String(type).trim();
            if (!trimmedType) {
                res.status(400).json({ message: 'Room type cannot be empty' });
                return;
            }
            update.type = trimmedType;
        }
        if (pricePerNight !== undefined && pricePerNight !== null && pricePerNight !== '') {
            const price = Number(pricePerNight);
            if (!Number.isFinite(price) || price < 0) {
                res.status(400).json({ message: 'Price must be a positive number' });
                return;
            }
            update.pricePerNight = price;
        }

        const before = await Unit.findById(req.params.id).lean();
        const unit = await Unit.findByIdAndUpdate(req.params.id, update, { new: true });
        if (!unit) {
            res.status(404).json({ message: 'Unit not found' });
            return;
        }
        auditUnitUpdated(req, before, unit);
        res.json(unit);
    } catch (error: any) {
        if (error?.code === 11000) {
            res.status(409).json({ message: `A room called "${String(req.body?.name ?? '').trim()}" already exists in this property` });
            return;
        }
        res.status(500).json({ message: 'Error updating unit' });
    }
});

// Rooms that still have a current or future booking can't be deleted - the
// booking would lose its room. Past bookings are history and keep working.
async function roomsWithUpcomingBookings(unitIds: Types.ObjectId[]) {
    return Booking.countDocuments({
        unitId: { $in: unitIds },
        checkOut: { $gt: new Date() },
        status: { $not: /^cancelled$/i },
    });
}

/**
 * @swagger
 * /api/units/{id}:
 *  delete:
 *    summary: Delete one room. Admin only. Refused (409) while it has a current or future booking.
 */
router.delete('/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
        const unit = await Unit.findById(req.params.id);
        if (!unit) {
            res.status(404).json({ message: 'Room not found' });
            return;
        }
        const upcoming = await roomsWithUpcomingBookings([unit._id]);
        if (upcoming > 0) {
            res.status(409).json({ message: `${unit.name} has ${upcoming} upcoming booking${upcoming === 1 ? '' : 's'} - move or cancel ${upcoming === 1 ? 'it' : 'them'} first, or mark the room Inactive.` });
            return;
        }
        await ChannelConnection.deleteMany({ unitId: unit._id });
        await unit.deleteOne();
        auditUnitsDeleted(req, unit.propertyId, [unit]);
        res.json({ deleted: 1 });
    } catch (error) {
        res.status(500).json({ message: 'Error deleting room' });
    }
});

/**
 * @swagger
 * /api/units:
 *  delete:
 *    summary: Delete a whole room type (every room of that type in the property). Admin only. Refused (409) while any of them has a current or future booking.
 *    parameters:
 *      - in: query
 *        name: propertyId
 *        required: true
 *      - in: query
 *        name: type
 *        required: true
 */
router.delete('/', requireAdmin, async (req: Request, res: Response) => {
    const propertyId = String(req.query.propertyId ?? '');
    const type = String(req.query.type ?? '').trim();
    if (!propertyId || !type) {
        res.status(400).json({ message: 'propertyId and type are required' });
        return;
    }
    try {
        const units = await Unit.find({ propertyId, type });
        if (units.length === 0) {
            res.status(404).json({ message: 'No rooms of that type' });
            return;
        }
        const ids = units.map((u) => u._id);
        const upcoming = await roomsWithUpcomingBookings(ids);
        if (upcoming > 0) {
            res.status(409).json({ message: `${type} rooms have ${upcoming} upcoming booking${upcoming === 1 ? '' : 's'} - move or cancel ${upcoming === 1 ? 'it' : 'them'} first, or mark the rooms Inactive.` });
            return;
        }
        await ChannelConnection.deleteMany({ unitId: { $in: ids } });
        const result = await Unit.deleteMany({ _id: { $in: ids } });
        auditUnitsDeleted(req, propertyId, units, type);
        res.json({ deleted: result.deletedCount ?? 0 });
    } catch (error) {
        res.status(500).json({ message: 'Error deleting room type' });
    }
});

export default router
