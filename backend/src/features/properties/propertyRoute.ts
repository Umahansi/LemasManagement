import {Router, type Response} from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import Property from './property';
import Unit from './Unit';
import Booking from '../bookings/Booking';
import cloudinary from '../../config/cloudinary';
import { buildIcsFeed } from './icalExport';
import {
    buildDirectIcsFeed,
    roomTypeSlug,
    selectDirectBookings,
    todayInColombo,
    toDirectEvents,
} from './directIcalExport';
import { getFullyOccupiedDateRanges, getUnitOccupiedDateRanges } from './availability';
import { ensureUnitsForProperty, propertyTypeNeedsUnits } from './unitRoute';
import { runAllCalendarSyncs } from '../channels/channelSync';
import { authenticate, requireAdmin, requireStaff } from '../auth/auth';
import { auditPropertyCreated, auditPropertyUpdated, auditUnitsCreated } from '../audit/propertyAudit';

const router = Router();

// How far ahead to compute occupancy for the Booking.com export - far enough
// to cover realistic advance bookings without an unbounded/expensive scan.
const EXPORT_WINDOW_MONTHS = 18;

const coverImageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const ALLOWED_COVER_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

type UnitListInput = { name?: string; type?: string; pricePerNight?: number; icalUrl?: string };

/**
 * Validated before any DB write is attempted - client-side validation in
 * NewPropertyPage.tsx is UX only, this admin-gated route needs its own check.
 */
function validateUnitsList(unitsList: UnitListInput[]): string | null {
    if (!Array.isArray(unitsList) || unitsList.length === 0) return 'unitsList must be a non-empty array';
    const seenNames = new Set<string>();
    for (const unit of unitsList) {
        const name = (unit.name ?? '').trim();
        if (!name) return 'Every unit needs a name';
        // Price is optional - the rate can be set on each booking instead.
        if (unit.pricePerNight != null && (unit.pricePerNight as unknown) !== '') {
            const price = Number(unit.pricePerNight);
            if (!Number.isFinite(price) || price < 0) return 'Prices must be 0 or more';
        }
        const key = name.toLowerCase();
        if (seenNames.has(key)) return 'Unit names must be unique';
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
const EXPORT_CHANNELS = ['booking.com', 'airbnb', 'expedia', 'agoda'];

// "booking", "bookingcom" and "booking.com" all mean Booking.com.
const normalizeExportChannel = (raw: unknown) => {
    const value = String(raw ?? 'booking.com').toLowerCase();
    const key = value === 'booking' || value === 'bookingcom' ? 'booking.com' : value;
    return EXPORT_CHANNELS.includes(key) ? key : 'booking.com';
};

router.get('/:id/ical-export.ics', async (req, res) => {
    let unitId = req.query.unitId;
    if (Array.isArray(unitId)) unitId = unitId[0];
    const channel = Array.isArray(req.query.channel) ? req.query.channel[0] : req.query.channel;
    await sendIcalExport(req.params.id, unitId ? String(unitId) : undefined, normalizeExportChannel(channel), res);
});

/**
 * @swagger
 * /api/properties/{id}/ical/nestiz/direct.ics:
 *  get:
 *    summary: Live iCal feed of this property's DIRECT bookings only - everything created inside Lemas (direct, phone, walk-in, agent, website, and staff-entered closures), with everything imported from a platform left out. For a channel manager (Nestiz) to import so it closes those nights on every platform it manages.
 *    description: Public and unauthenticated, so it carries dates only - no guest names, contact details or prices. One VEVENT per booking with a UID stable across regenerations. Returns a valid empty VCALENDAR when there is nothing to block.
 *    parameters:
 *      - in: path
 *        name: id
 *        schema:
 *          type: string
 *        required: true
 *    responses:
 *      200:
 *        description: text/calendar feed
 *      404:
 *        description: Unknown property
 */
// Registered BEFORE /:id/ical/:channel/:scope.ics on purpose. That route
// would also match this path (channel "nestiz", scope "direct"), and since
// normalizeExportChannel falls back to "booking.com" for anything it does not
// recognise, it would quietly serve the merged-occupancy Booking.com feed
// instead of this one. Express takes the first match, so this must come first.
router.get('/:id/ical/nestiz/direct.ics', async (req, res) => {
    await sendDirectIcalExport(req.params.id, undefined, res);
});

/**
 * @swagger
 * /api/properties/{id}/room-types/{roomTypeId}/ical/nestiz/direct.ics:
 *  get:
 *    summary: As /ical/nestiz/direct.ics, but covering one room type only - a channel manager keeps a separate calendar per room type. roomTypeId is the slug of the room type's name ("deluxe-room"), since room types are the distinct Unit.type values of a property rather than their own records with ids.
 *    responses:
 *      200:
 *        description: text/calendar feed
 *      404:
 *        description: Unknown property, or no room type of this property matches that slug
 */
router.get('/:id/room-types/:roomTypeId/ical/nestiz/direct.ics', async (req, res) => {
    await sendDirectIcalExport(req.params.id, String(req.params.roomTypeId), res);
});

/**
 * Builds the direct-only feed. Pass roomTypeId to narrow it to the units of
 * one room type; leave it undefined for the whole property.
 */
async function sendDirectIcalExport(propertyId: string, roomTypeId: string | undefined, res: Response) {
    try {
        // A malformed id is a 404, not a 500 - findById would otherwise throw
        // a CastError on anything that isn't a valid ObjectId.
        if (!mongoose.Types.ObjectId.isValid(propertyId)) {
            res.status(404).json({ message: 'Property not found' });
            return;
        }

        // Checked explicitly so an unknown property 404s. Serving it an empty
        // calendar instead would be read by the channel manager as "nothing is
        // booked here" and open every night for sale.
        const property = await Property.findById(propertyId).select('_id').lean();
        if (!property) {
            res.status(404).json({ message: 'Property not found' });
            return;
        }

        const query: Record<string, unknown> = { propertyId };

        if (roomTypeId !== undefined) {
            const wanted = roomTypeSlug(roomTypeId);
            const units = await Unit.find({ propertyId }).select('_id type').lean<{ _id: mongoose.Types.ObjectId; type?: string }[]>();
            const matching = units.filter((unit) => roomTypeSlug(unit.type) === wanted);
            if (matching.length === 0) {
                res.status(404).json({ message: 'Room type not found for this property' });
                return;
            }
            // Bookings with no unitId are deliberately left out of a room-type
            // feed - there is nothing to say which room type they belong to,
            // and guessing would block the wrong calendar.
            query.unitId = { $in: matching.map((unit) => unit._id) };
        }

        const today = todayInColombo();
        // Narrow on the indexed, selective fields here and apply the
        // source/status rules in selectDirectBookings: those two fields have
        // never been normalised (both "Confirmed" and "confirmed" exist in the
        // data), so they need case-insensitive comparison that is far clearer
        // - and easier to test - in one place than as query regexes.
        query.checkOut = { $gte: today };

        const bookings = await Booking.find(query)
            .select('_id checkIn checkOut icalUid source status')
            .sort({ checkIn: 1 })
            .lean<{ _id: mongoose.Types.ObjectId; checkIn: Date; checkOut: Date; icalUid?: string; source?: string; status?: string }[]>();

        const ics = buildDirectIcsFeed(toDirectEvents(selectDirectBookings(bookings, today)));
        res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(ics);
    } catch (error) {
        res.status(500).json({ message: 'Error generating direct iCal export' });
    }
}

/**
 * @swagger
 * /api/properties/{id}/ical/{channel}/{scope}.ics:
 *  get:
 *    summary: Same feed as ical-export.ics, as a plain path ending in .ics with no query string - some sites (e.g. Agoda) reject calendar links that contain "?". scope is a unit id, or "all" for the whole property.
 */
router.get('/:id/ical/:channel/:scope.ics', async (req, res) => {
    const scope = String(req.params.scope);
    await sendIcalExport(req.params.id, scope === 'all' ? undefined : scope, normalizeExportChannel(req.params.channel), res);
});

async function sendIcalExport(propertyId: string, unitId: string | undefined, forChannel: string, res: Response) {
    try {
        // Built with Date.UTC rather than setHours(0,0,0,0) - the latter zeroes
        // to the *server's local* midnight, which drifts from the UTC-midnight
        // boundaries bookings are stored at (e.g. Sri Lanka time is UTC+5:30),
        // shifting which calendar day a booking's occupancy gets attributed to.
        const now = new Date();
        const rangeStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
        const rangeEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + EXPORT_WINDOW_MONTHS, now.getUTCDate()));

        // forChannel = the site this link is pasted into (default booking.com,
        // the original behaviour); its own reservations aren't sent back to it.

        let closedRanges;
        if (unitId) {
            const unit = await Unit.findOne({ _id: unitId, propertyId });
            if (!unit) {
                res.status(404).json({ message: 'Unit not found for this property' });
                return;
            }
            // Per-unit occupancy is just that one unit's own bookings - no
            // "how many units are taken" threshold needed.
            closedRanges = await getUnitOccupiedDateRanges(unit._id, rangeStart, rangeEnd, forChannel);
        } else {
            // A date only counts as "closed" once every unit is taken - a single
            // booking no longer closes a multi-unit property. Booking.com-sourced
            // bookings still count toward that "every unit taken" threshold, but
            // a day fully occupied purely by its own reservations is never
            // exported back to it - see getFullyOccupiedDateRanges.
            closedRanges = await getFullyOccupiedDateRanges(propertyId, rangeStart, rangeEnd, forChannel);
        }

        const ics = buildIcsFeed(closedRanges.map((range) => ({
            _id: `closed-${range.start.getTime()}`,
            checkIn: range.start,
            checkOut: range.end,
        })));
        res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
        res.send(ics);
    } catch (error) {
        res.status(500).json({ message: 'Error generating iCal export' });
    }
}

/**
 * @swagger
 * /api/properties/sync-ical:
 *  get:
 *    summary: Manually trigger the Booking.com iCal sync (normally runs on server startup + hourly via cron). Meant to be hit by an external scheduler (cron-job.org, UptimeRobot, etc.) so syncing keeps happening even if the host's free tier lets the server sleep between requests - node-cron can't fire while the process itself is asleep, but an external HTTP ping wakes it back up.
 *    parameters:
 *      - in: query
 *        name: secret
 *        required: true
 *        schema:
 *          type: string
 *        description: Must match ICAL_SYNC_SECRET - this endpoint is public (an external pinger has no user session), so the secret is what keeps it from being triggered by anyone who finds the URL.
 *    responses:
 *      200:
 *        description: Sync triggered (or already running - see server logs for the actual per-property results)
 *      401:
 *        description: Missing or wrong secret
 *      500:
 *        description: Error running the sync
 */
router.get('/sync-ical', async (req, res) => {
    const expectedSecret = process.env.ICAL_SYNC_SECRET;
    if (!expectedSecret || req.query.secret !== expectedSecret) {
        res.status(401).json({ message: 'Missing or invalid secret' });
        return;
    }

    try {
        // Airbnb / Expedia / Agoda direct links, then the Booking.com sync.
        await runAllCalendarSyncs();
        res.json({ message: 'iCal sync complete' });
    } catch (error) {
        res.status(500).json({ message: 'Error running iCal sync' });
    }
});

// Everything below this point requires a logged-in user - the export feed
// above must stay public since Booking.com's own servers fetch it directly.
router.use(authenticate, requireStaff);

/**
 * @swagger
 * /api/properties:
 *  get:
 *    summary: Get all properties
 *    responses:
 *      200:
 *        description: A list of properties
 */

router.get('/', async (req, res) => {
    try{
        const properties = await Property.find();
        const propertyIds = properties.map((p) => p._id);
        const units = await Unit.find({ propertyId: { $in: propertyIds } });

        const unitsByProperty = new Map<string, typeof units>();
        for (const unit of units) {
            const key = String(unit.propertyId);
            if (!unitsByProperty.has(key)) unitsByProperty.set(key, []);
            unitsByProperty.get(key)!.push(unit);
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
        const todaysBookings = await Booking.find({
            unitId: { $in: unitIds },
            status: { $not: /^cancelled$/i },
            checkIn: { $lt: todayEnd },
            checkOut: { $gt: todayStart },
        });
        const bookedUnitIdsToday = new Set(todaysBookings.map((b) => String(b.unitId)));

        const enriched = properties.map((property) => {
            const propertyUnits = unitsByProperty.get(String(property._id)) ?? [];
            const prices = propertyUnits
                .map((u) => u.pricePerNight)
                .filter((value): value is number => typeof value === 'number');
            const syncedCount = propertyUnits.filter((u) => u.icalUrl).length;
            const activeUnits = propertyUnits.filter((u) => u.status === 'Active');
            const bookedActiveToday = activeUnits.filter((u) => bookedUnitIdsToday.has(String(u._id))).length;

            let priceMin: number | null = prices.length ? Math.min(...prices) : null;
            let priceMax: number | null = prices.length ? Math.max(...prices) : null;
            if (priceMin === null && typeof property.price === 'number') {
                // Legacy fallback: properties/units created before per-unit
                // pricing existed never got a Unit.pricePerNight, so without
                // this every pre-existing property would regress to showing
                // no price at all.
                priceMin = property.price;
                priceMax = property.price;
            }

            return {
                ...property.toObject(),
                unitsSummary: {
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
                },
            };
        });

        res.json(enriched);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching properties' });
    }
});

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
router.get('/:id/availability', async (req, res) => {
    try {
        const id = req.params.id as string;
        const { checkIn, checkOut } = req.query;
        if (!checkIn || !checkOut) {
            res.status(400).json({ message: 'checkIn and checkOut are required' });
            return;
        }

        const checkInDate = new Date(checkIn as string);
        const checkOutDate = new Date(checkOut as string);
        if (Number.isNaN(checkInDate.getTime()) || Number.isNaN(checkOutDate.getTime()) || checkOutDate <= checkInDate) {
            res.status(400).json({ message: 'checkOut must be a valid date after checkIn' });
            return;
        }

        const propertyUnits = await Unit.find({ propertyId: id, status: 'Active' });
        const unitIds = propertyUnits.map((u) => u._id);
        // Same isUnitAvailable semantics as the real booking-creation conflict
        // check (excludes Cancelled bookings) - so this checker never tells
        // staff a unit is free when POST /bookings would actually reject it.
        const overlapping = await Booking.find({
            unitId: { $in: unitIds },
            status: { $not: /^cancelled$/i },
            checkIn: { $lt: checkOutDate },
            checkOut: { $gt: checkInDate },
        });
        const bookedUnitIds = new Set(overlapping.map((b) => String(b.unitId)));

        res.json(propertyUnits.map((unit) => ({
            unitId: String(unit._id),
            available: !bookedUnitIds.has(String(unit._id)),
        })));
    } catch (error) {
        res.status(500).json({ message: 'Error checking availability' });
    }
});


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
 *        description: Invalid unitsList (missing/duplicate name, negative price)
 *      500:
 *        description: Error creating property
 */

router.post('/', requireAdmin, async (req, res) => {
    const { title, location, description, rating, type, price, units, status, icalUrl, images, manageUnitsManually, unitsList, mealPlanEnabled } = req.body;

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
        const session = await mongoose.startSession();
        try {
            let createdProperty: InstanceType<typeof Property> | undefined;
            let createdUnits: InstanceType<typeof Unit>[] = [];

            await session.withTransaction(async () => {
                const [property] = await Property.create(
                    [{ title, location, description, rating, type, price, status, icalUrl, images, units: unitsList.length, mealPlanEnabled }],
                    { session }
                );
                if (!property) throw new Error('Failed to create property');
                createdProperty = property;
                createdUnits = await Unit.insertMany(
                    unitsList.map((unit: UnitListInput) => ({
                        propertyId: property._id,
                        name: unit.name!.trim(),
                        type: unit.type,
                        ...(unit.pricePerNight != null && (unit.pricePerNight as unknown) !== '' && Number(unit.pricePerNight) > 0
                            ? { pricePerNight: Number(unit.pricePerNight) }
                            : {}),
                        icalUrl: unit.icalUrl?.trim() || undefined,
                    })),
                    { session, ordered: true }
                );
            });

            auditPropertyCreated(req, createdProperty);
            auditUnitsCreated(req, createdProperty!._id, createdUnits);
            res.status(201).json({ ...createdProperty!.toObject(), units: createdUnits });
        } catch (error: any) {
            const message = error?.code === 11000
                ? 'A unit with that name already exists for this property'
                : 'Could not create the property and its units';
            res.status(400).json({ message });
        } finally {
            await session.endSession();
        }
        return;
    }

    try {
        const newProperty = new Property({ title, location, description, rating, type, price, units, status,icalUrl, images, mealPlanEnabled });
        await newProperty.save();
        // A new property should be immediately bookable without a separate
        // manual "add units" step - create its Unit records up front. Skipped
        // for villas/bungalows, which are always sold as one whole property,
        // and skipped entirely when the caller is about to create its own
        // named units via POST /api/units (manageUnitsManually).
        if (!manageUnitsManually && propertyTypeNeedsUnits(type)) {
            await ensureUnitsForProperty(String(newProperty._id), units);
        }
        auditPropertyCreated(req, newProperty);
        res.status(201).json(newProperty);
    }
    catch (error) {
        res.status(500).json({ message: 'Error creating property' });
    }
});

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
router.post('/:id/cover-image', requireAdmin, coverImageUpload.single('file'), async (req, res) => {
    try {
        const id = req.params.id as string;
        if (!req.file) {
            res.status(400).json({ message: 'file is required' });
            return;
        }
        if (!ALLOWED_COVER_IMAGE_TYPES.includes(req.file.mimetype)) {
            res.status(400).json({ message: 'Only JPG, PNG, or WEBP images are allowed' });
            return;
        }

        const dataUri = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
        const result = await cloudinary.uploader.upload(dataUri, { folder: 'lemas-properties' });

        const updated = await Property.findByIdAndUpdate(id, { coverImage: result.secure_url }, { new: true });
        if (!updated) {
            res.status(404).json({ message: 'Property not found' });
            return;
        }
        auditPropertyUpdated(req, updated, updated, 'Changed the cover photo');
        res.json(updated);
    } catch (error) {
        res.status(500).json({ message: 'Error uploading cover image' });
    }
});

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
router.put('/:id/cover-image-position', requireAdmin, async (req, res) => {
    try {
        const id = req.params.id as string;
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

        const updated = await Property.findByIdAndUpdate(id, { coverImagePosition: position }, { new: true });
        if (!updated) {
            res.status(404).json({ message: 'Property not found' });
            return;
        }
        res.json(updated);
    } catch (error) {
        res.status(500).json({ message: 'Error updating cover image position' });
    }
});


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

router.put('/:id', requireAdmin, async (req, res) => {
    try {
        const id = req.params.id as string;
        const { title, location, description, rating, type, price, units, status,icalUrl, images, manageUnitsManually, mealPlanEnabled } = req.body;
        const before = await Property.findById(id).lean();
        const updatedProperty = await Property.findByIdAndUpdate(id, { title, location, description, rating, type, price, units, status,icalUrl, images, mealPlanEnabled }, { new: true });
        if (!updatedProperty) {
            return res.status(404).json({ message: 'Property not found' });
        }
        auditPropertyUpdated(req, before, updatedProperty);
        // If the unit count went up, top up with new "Unit N" records. Never
        // removes units on a decrease - an existing unit may have booking history.
        // Skipped for villas/bungalows - see propertyTypeNeedsUnits - and
        // skipped when the caller manages units itself (manageUnitsManually).
        if (units !== undefined && !manageUnitsManually && propertyTypeNeedsUnits(type)) {
            await ensureUnitsForProperty(id, units);
        }
        res.json(updatedProperty);
    }
    catch (error) {
        res.status(500).json({ message: 'Error updating property' });
    }
});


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
 *      404:
 *        description: Property not found
 *      409:
 *        description: The property still has bookings and can't be deleted
 *      500:
 *        description: Error deleting property
 */

router.delete('/:id', requireAdmin, async (req, res) => {
    try {
        const id = req.params.id as string;

        // Refuse rather than silently orphaning booking history, which
        // includes cancelled bookings.
        const hasBookings = await Booking.exists({ propertyId: id });
        if (hasBookings) {
            res.status(409).json({ message: 'This property has bookings (cancelled ones are kept for the record too), so it can\'t be deleted.' });
            return;
        }

        const deletedProperty = await Property.findByIdAndDelete(id);
        if (!deletedProperty) {
            return res.status(404).json({ message: 'Property not found' });
        }
        // Safe to cascade now - we've just confirmed no booking references
        // any of this property's units.
        await Unit.deleteMany({ propertyId: id });
        res.json({ message: 'Property deleted successfully' });
    }
    catch (error) {
        res.status(500).json({ message: 'Error deleting property' });
    }
});

export default router;
