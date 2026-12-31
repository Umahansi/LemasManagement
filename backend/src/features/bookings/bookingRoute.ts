import { Router, Request, Response } from "express"
import mongoose from "mongoose"
import Booking from "./Booking"
import Property from "../properties/property"
import Guest from "../guests/Guest"
import { isUnitAvailable } from "../properties/availability"
import { authenticate, requireStaff } from "../auth/auth"
import { sendPushToAllUsers, sendPushToPropertyOwners } from "../notifications/pushService"
import { ownerBookingArrived, ownerBookingCancelled } from "../notifications/ownerNotifications"
import { MealPlanError, resolveMealPlan } from "./mealPlan"
import { afterBookingSaved, onBookingCancelled, onBookingChanged, pushNewBookingNow } from "../nestiz/nestizBookingHooks"
import { ExtraPersonError, resolveExtraPerson } from "./extraPerson"
import { roomTypeMoveBlockedReason } from "../nestiz/nestizOutbound"
import { removeBooking } from "./removeBooking"
import { liveRooms } from "./sameReservation"
import { isTypedPlatformBooking, REAL_CANCELLATIONS_ONLY } from "./notCancelled"
import {
    auditBookingCancelled, auditBookingCreated, auditBookingUpdated, auditGroupUpdated,
} from "../audit/bookingAudit"

const router = Router();
router.use(authenticate, requireStaff);

// A malformed per-night meal plan is the caller's mistake, not a server
// fault, so it gets a 400 and its own message instead of being swallowed by
// the generic 500 every write path falls back to. Returns true when it has
// already answered the request.
function handledMealPlanError(error: unknown, res: Response): boolean {
    if (error instanceof MealPlanError || error instanceof ExtraPersonError) {
        res.status(400).json({ message: error.message });
        return true;
    }
    return false;
}

// In a group each room can have its own meal plan; a request that only gives
// one for the whole reservation applies it to every room.
const roomMealPlan = (unit: any, body: any, checkIn: Date, checkOut: Date) =>
    resolveMealPlan(unit?.mealType || unit?.mealNights ? unit : body, checkIn, checkOut);

const isCancelled = (status: unknown) => /^cancel/i.test(String(status ?? ''));

// Cancelling releases the nights in Nestiz for good. Bringing the same row back
// would leave the room on sale there, and Nestiz's own cancel message (matched
// by our booking id) could cancel it again - so it has to be a new booking.
//
// nestizListingId counts too: the outbox clears nestizBookingId once the
// release has gone through, but the listing stays as the record that Lemas
// sent this booking up at all.
const cannotRestore = (
    existing: { status?: string | null; nestizBookingId?: string | null; nestizListingId?: string | null },
    status: unknown
) =>
    isCancelled(existing.status) && !isCancelled(status)
    && Boolean(existing.nestizBookingId || existing.nestizListingId);
const CANNOT_RESTORE_MESSAGE = 'This booking was already released on the connected platforms, so it can\'t be restored. Please create a new booking instead.';

/**
 * @swagger
 * /api/bookings:
 *  get:
 *    summary: Get all Bookings
 *    responses:
 *      200:
 *        description: A list of bookings
 */

router.get('/', async (req: Request, res: Response) => {
    try{
        let propertyId = req.query.propertyId;
        if (Array.isArray(propertyId)) propertyId = propertyId[0];
        const filter: any = {};
        if (propertyId) filter.propertyId = propertyId;
        // Cancelled bookings are hidden by default, since DELETE is a soft
        // cancel. The Bookings page asks for them with ?includeCancelled=true.
        if (req.query.includeCancelled !== 'true') filter.status = { $not: /^cancel/i };
        else Object.assign(filter, REAL_CANCELLATIONS_ONLY);
        const bookings = await Booking.find(filter);
        res.json(bookings);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching bookings' });
    }
});



/**
 * @swagger
 * /api/bookings/booked-units:
 *  get:
 *    summary: Ids of a property's rooms that already have a booking overlapping the given dates. Same rule as the check made when saving.
 *    parameters:
 *      - in: query
 *        name: propertyId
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
 *      - in: query
 *        name: exclude
 *        schema:
 *          type: string
 *        description: Comma-separated booking ids to ignore - the ones being edited.
 *    responses:
 *      200:
 *        description: "{ unitIds: string[] }"
 *      400:
 *        description: Missing or invalid property or dates
 */
router.get('/booked-units', async (req: Request, res: Response) => {
    try {
        const { propertyId = '', checkIn, checkOut, exclude } = req.query as Record<string, string | undefined>;
        const from = new Date(checkIn ?? '');
        const to = new Date(checkOut ?? '');
        const skip = (typeof exclude === 'string' ? exclude.split(',') : []).filter((id) => mongoose.isValidObjectId(id));
        if (!mongoose.isValidObjectId(propertyId) || Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) {
            res.status(400).json({ message: 'propertyId, checkIn and checkOut are required' });
            return;
        }
        const bookings = await Booking.find({
            propertyId,
            unitId: { $ne: null },
            status: { $not: /^cancelled$/i },
            checkIn: { $lt: to },
            checkOut: { $gt: from },
            ...(skip.length ? { _id: { $nin: skip } } : {}),
        }).select('unitId').lean();
        res.json({ unitIds: [...new Set(bookings.map((b) => String(b.unitId)))] });
    } catch (error) {
        res.status(500).json({ message: 'Error checking free rooms' });
    }
});

/**
 * @swagger
 * /api/bookings:
 *  post:
 *    summary: Create a new booking
 *    requestBody:
 *      required: true
 *      content:
 *        application/json:
 *          schema:
 *            type: object
 *            properties:
 *              propertyId:
 *                type: string
 *              unitId:
 *                type: string
 *              guestName:
 *                type: string
 *              guestEmail:
 *                type: string
 *              guestCountry:
 *                type: string
 *              guestPhone:
 *                type: string
 *              guests:
 *                type: number
 *              checkIn:
 *                type: string
 *                format: date
 *              checkOut:
 *                type: string
 *                format: date
 *              pricePerNight:
 *                type: number
 *              currency:
 *                type: string
 *              totalPrice:
 *                type: number
 *              advancePayment:
 *                type: number
 *              advancePaymentDate:
 *                type: string
 *                format: date
 *              notes:
 *                type: string
 *              source:
 *                type: string
 *              status:
 *                type: string
 *    responses:
 *      201:
 *        description: Booking created successfully
 *      409:
 *        description: The selected unit is already booked for those dates
 *      500:
 *        description: Error creating booking
 */

router.post('/', async (req: Request, res: Response) => {
    try {
        const {
            propertyId, unitId, guestName, guestEmail, guestCountry, guestPhone, guests,
            checkIn, checkOut, pricePerNight, currency, totalPrice,
            advancePayment, advancePaymentDate, fnbSale, notes, source, status,
        } = req.body as any;

        // unitId is only required for property types that actually have the
        // units feature enabled (see propertyTypeNeedsUnits) - villas/bungalows
        // are always booked as a whole and never send one. Only validate
        // availability when a unit was actually provided.
        if (unitId) {
            const available = await isUnitAvailable(unitId, new Date(checkIn), new Date(checkOut));
            if (!available) {
                res.status(409).json({ message: 'This unit is already booked for those dates' });
                return;
            }
        }

        const mealPlan = resolveMealPlan(req.body, new Date(checkIn), new Date(checkOut));
        const extra = resolveExtraPerson(req.body);

        const newBooking = new Booking({
            propertyId, unitId, guestName, guestEmail, guestCountry, guestPhone, guests,
            checkIn, checkOut, pricePerNight, ...mealPlan, ...extra, currency, totalPrice,
            advancePayment, advancePaymentDate, fnbSale, notes, source, status,
            createdBy: req.user?.email,
        });

        // Nestiz is asked BEFORE the booking is saved, for the one case the
        // outbox cannot cover: the nights having already been sold on another
        // platform. Saving first and discovering that later would mean
        // knowingly holding a reservation for a room that is gone. Mongoose
        // has already assigned newBooking._id, which is what goes up as the
        // reference - so the booking it identifies exists before it is sent.
        const push = await pushNewBookingNow(newBooking);
        if (push.status === 'conflict') {
            res.status(409).json({ message: push.message });
            return;
        }
        if (push.status === 'sent') {
            newBooking.nestizBookingId = push.nestizBookingId;
            newBooking.nestizListingId = push.listingId;
            newBooking.otaReservationCode = String(newBooking._id);
        }

        await newBooking.save();
        // A villa sold whole closes on the platforms when any of its rooms is
        // taken - that is not a per-booking push, so it happens after the save.
        await afterBookingSaved(newBooking.propertyId);

        const newGuest = new Guest({
            bookingId: newBooking._id,
            propertyId,
            guestName,
            country: guestCountry,
            email: guestEmail,
            phoneNumber: guestPhone,
            checkIn,
            checkOut,
        });
        await newGuest.save();
        auditBookingCreated(req, [newBooking]);

        // Fire-and-forget - notification fan-out must never delay the
        // booking-creation response.
        Property.findById(propertyId).then((property) => {
            sendPushToAllUsers({
                title: property?.title ?? "New booking",
                body: `${guestName} — ${new Date(checkIn).toDateString()} to ${new Date(checkOut).toDateString()}`,
                url: `/bookings/${newBooking._id}/edit`,
            });
            // The owners of this one property, told separately and in their
            // own words - the staff line above links to an edit page a
            // client cannot open.
            sendPushToPropertyOwners(propertyId, (modules) => ownerBookingArrived({
                propertyId: String(propertyId),
                propertyTitle: property?.title ?? "Your property",
                guestName,
                checkIn: new Date(checkIn),
                checkOut: new Date(checkOut),
            }, modules));
        }).catch((err) => console.error("[push] send failed", err));

        res.status(201).json(newBooking);
    }
    catch (error) {
        if (handledMealPlanError(error, res)) return;
        res.status(500).json({ message: 'Error creating booking' });
    }
});

/**
 * @swagger
 * /api/bookings/group:
 *  post:
 *    summary: Create one booking per unit for a single guest booking multiple units of the same property for the same dates, linked by a shared groupId. Atomic - if any unit is unavailable, nothing is created.
 *    requestBody:
 *      required: true
 *      content:
 *        application/json:
 *          schema:
 *            type: object
 *            properties:
 *              propertyId:
 *                type: string
 *              guestName:
 *                type: string
 *              guestEmail:
 *                type: string
 *              guestCountry:
 *                type: string
 *              guestPhone:
 *                type: string
 *              guests:
 *                type: number
 *              checkIn:
 *                type: string
 *                format: date
 *              checkOut:
 *                type: string
 *                format: date
 *              currency:
 *                type: string
 *              advancePayment:
 *                type: number
 *              advancePaymentDate:
 *                type: string
 *                format: date
 *              notes:
 *                type: string
 *              source:
 *                type: string
 *              status:
 *                type: string
 *              units:
 *                type: array
 *                description: One entry per unit being booked - each keeps its own price.
 *                items:
 *                  type: object
 *                  properties:
 *                    unitId:
 *                      type: string
 *                    pricePerNight:
 *                      type: number
 *                    totalPrice:
 *                      type: number
 *    responses:
 *      201:
 *        description: Created bookings + shared groupId
 *      400:
 *        description: Missing propertyId or units
 *      409:
 *        description: At least one selected unit is already booked for those dates
 *      500:
 *        description: Error creating group booking
 */

router.post('/group', async (req: Request, res: Response) => {
    try {
        const {
            propertyId, guestName, guestEmail, guestCountry, guestPhone, guests,
            checkIn, checkOut, currency, advancePayment, advancePaymentDate, fnbSale,
            notes, source, status, units,
        } = req.body as any;

        if (!propertyId || !Array.isArray(units) || units.length === 0) {
            res.status(400).json({ message: 'propertyId and at least one unit are required' });
            return;
        }

        const checkInDate = new Date(checkIn);
        const checkOutDate = new Date(checkOut);
        const pricing = units.map((u: any) => ({
            ...roomMealPlan(u, req.body, checkInDate, checkOutDate),
            ...resolveExtraPerson(u),
        }));

        // Checked up front, before creating anything - a partially-created
        // group (some units booked, others silently skipped) would be worse
        // than rejecting the whole request outright.
        for (const u of units) {
            const available = await isUnitAvailable(u.unitId, checkInDate, checkOutDate);
            if (!available) {
                res.status(409).json({ message: `One of the selected units is already booked for those dates` });
                return;
            }
        }

        const groupId = new mongoose.Types.ObjectId().toString();
        const session = await mongoose.startSession();
        let createdBookings: InstanceType<typeof Booking>[] = [];
        try {
            await session.withTransaction(async () => {
                createdBookings = await Booking.insertMany(
                    units.map((u: any, i: number) => ({
                        propertyId, unitId: u.unitId, guestName, guestEmail, guestCountry, guestPhone, guests,
                        checkIn: checkInDate, checkOut: checkOutDate,
                        pricePerNight: u.pricePerNight, ...pricing[i], currency, totalPrice: u.totalPrice,
                        // On one room only, or it would be counted once per room.
                        advancePayment, advancePaymentDate, fnbSale: i === 0 ? fnbSale : null, notes, source, status, groupId,
                        createdBy: req.user?.email,
                    })),
                    { session, ordered: true }
                );

                await Guest.insertMany(
                    createdBookings.map((b) => ({
                        bookingId: b._id,
                        propertyId,
                        guestName,
                        country: guestCountry,
                        email: guestEmail,
                        phoneNumber: guestPhone,
                        checkIn: checkInDate,
                        checkOut: checkOutDate,
                    })),
                    { session, ordered: true }
                );
            });
        } finally {
            await session.endSession();
        }
        auditBookingCreated(req, createdBookings, { group: true });

        // One combined notification for the whole group, not one per unit -
        // this is a single guest action even though it created N bookings.
        // BookingFormPage detects a booking's groupId and loads the whole
        // group, so linking to any one member's edit page is enough.
        Property.findById(propertyId).then((property) => {
            sendPushToAllUsers({
                title: property?.title ?? "New group booking",
                body: `${guestName} — ${units.length} units, ${checkInDate.toDateString()} to ${checkOutDate.toDateString()}`,
                url: `/bookings/${createdBookings[0]!._id}/edit`,
            });
            sendPushToPropertyOwners(propertyId, (modules) => ownerBookingArrived({
                propertyId: String(propertyId),
                propertyTitle: property?.title ?? "Your property",
                guestName,
                checkIn: checkInDate,
                checkOut: checkOutDate,
                units: units.length,
            }, modules));
        }).catch((err) => console.error("[push] send failed", err));

        // One Nestiz booking per room. Queued rather than pushed inline: the
        // group is created atomically in Lemas and must not be held open on
        // several network calls. A group is a single guest taking several
        // rooms, so each room's nights are closed separately - Nestiz counts
        // units per room type and cannot represent "three of this type" in one
        // booking without losing which is which.
        for (const created of createdBookings) {
            await onBookingChanged((created as any)._id);
        }

        res.status(201).json({ groupId, bookings: createdBookings });
    } catch (error) {
        if (handledMealPlanError(error, res)) return;
        res.status(500).json({ message: 'Error creating group booking' });
    }
});

/**
 * @swagger
 * /api/bookings/group/{groupId}:
 *  get:
 *    summary: Get every booking sharing a groupId - used to build a combined invoice's line items.
 *    parameters:
 *      - in: path
 *        name: groupId
 *        required: true
 *        schema:
 *          type: string
 *    responses:
 *      200:
 *        description: The bookings in this group
 *      500:
 *        description: Error fetching group booking
 */

router.get('/group/:groupId', async (req: Request, res: Response) => {
    try {
        const bookings = await Booking.find({ groupId: req.params.groupId as string });
        res.json(liveRooms(bookings));
    } catch (error) {
        res.status(500).json({ message: 'Error fetching group booking' });
    }
});

/**
 * @swagger
 * /api/bookings/group/{groupId}:
 *  put:
 *    summary: Update a multi-unit group booking - shared fields (dates, guest info, etc.) apply to every unit; the units array can add, remove, or just re-price units. Existing units keep their own booking record (updated in place); units no longer in the list are deleted; new ones are created. Atomic.
 *    parameters:
 *      - in: path
 *        name: groupId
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
 *              propertyId:
 *                type: string
 *              guestName:
 *                type: string
 *              guestEmail:
 *                type: string
 *              guestCountry:
 *                type: string
 *              guestPhone:
 *                type: string
 *              guests:
 *                type: number
 *              checkIn:
 *                type: string
 *                format: date
 *              checkOut:
 *                type: string
 *                format: date
 *              currency:
 *                type: string
 *              advancePayment:
 *                type: number
 *              advancePaymentDate:
 *                type: string
 *                format: date
 *              notes:
 *                type: string
 *              source:
 *                type: string
 *              status:
 *                type: string
 *              units:
 *                type: array
 *                items:
 *                  type: object
 *                  properties:
 *                    unitId:
 *                      type: string
 *                    pricePerNight:
 *                      type: number
 *                    totalPrice:
 *                      type: number
 *    responses:
 *      200:
 *        description: The group's bookings after the update
 *      400:
 *        description: Missing propertyId or units
 *      404:
 *        description: No bookings found for this groupId
 *      409:
 *        description: A newly-added or re-dated unit is already booked for those dates
 *      500:
 *        description: Error updating group booking
 */

router.put('/group/:groupId', async (req: Request, res: Response) => {
    try {
        const groupId = req.params.groupId as string;
        const {
            propertyId, guestName, guestEmail, guestCountry, guestPhone, guests,
            checkIn, checkOut, currency, advancePayment, advancePaymentDate, fnbSale,
            notes, source, status, units,
        } = req.body as any;

        if (!propertyId || !Array.isArray(units) || units.length === 0) {
            res.status(400).json({ message: 'propertyId and at least one unit are required' });
            return;
        }

        const existing = liveRooms(await Booking.find({ groupId }));
        if (existing.length === 0) {
            res.status(404).json({ message: 'Group booking not found' });
            return;
        }
        if (existing.some((b) => cannotRestore(b, status))) {
            res.status(409).json({ message: CANNOT_RESTORE_MESSAGE });
            return;
        }

        const checkInDate = new Date(checkIn);
        const checkOutDate = new Date(checkOut);
        const pricingFor = new Map<string, ReturnType<typeof resolveMealPlan> & ReturnType<typeof resolveExtraPerson>>(
            units.map((u: any) => [String(u.unitId), {
                ...roomMealPlan(u, req.body, checkInDate, checkOutDate),
                ...resolveExtraPerson(u),
            }])
        );
        const requestedUnitIds = new Set(units.map((u: any) => String(u.unitId)));

        // Every requested unit is checked against the new dates - existing
        // members of this group exclude their own current booking from the
        // conflict check (they're not "someone else" occupying the unit),
        // which also correctly re-validates them if the shared dates changed.
        for (const u of isCancelled(status) ? [] : units) {
            const existingForThisUnit = existing.find((b) => String(b.unitId) === String(u.unitId));
            const available = await isUnitAvailable(
                u.unitId,
                checkInDate,
                checkOutDate,
                existingForThisUnit ? String(existingForThisUnit._id) : undefined
            );
            if (!available) {
                res.status(409).json({ message: 'One of the selected units is already booked for those dates' });
                return;
            }
        }

        const toUpdate = existing.filter((b) => requestedUnitIds.has(String(b.unitId)));
        const dropped = existing.filter((b) => !requestedUnitIds.has(String(b.unitId)));
        const toDeleteIds = dropped.map((b) => b._id);
        const toCreateUnits = units.filter((u: any) => !existing.some((b) => String(b.unitId) === String(u.unitId)));

        const session = await mongoose.startSession();
        try {
            await session.withTransaction(async () => {
                for (const [i, booking] of toUpdate.entries()) {
                    const u = units.find((x: any) => String(x.unitId) === String(booking.unitId));
                    const pricing = pricingFor.get(String(booking.unitId))!;
                    await Booking.updateOne(
                        { _id: booking._id },
                        {
                            $set: {
                                propertyId, guestName, guestEmail, guestCountry, guestPhone, guests,
                                checkIn: checkInDate, checkOut: checkOutDate,
                                pricePerNight: u.pricePerNight, ...pricing, currency, totalPrice: u.totalPrice,
                                // On one room only, or it would be counted once per room.
                                advancePayment, advancePaymentDate, fnbSale: i === 0 ? fnbSale : null, notes, source, status,
                            },
                            // Spreading the resolved plan can't clear a field it
                            // leaves out, so going back to one plan for the whole
                            // stay has to remove the old rows explicitly - without
                            // this they'd survive the edit and keep overriding the
                            // uniform fields on every later read.
                            ...(pricing.mealNights ? {} : { $unset: { mealNights: '' } }),
                        },
                        { session }
                    );
                    await Guest.findOneAndUpdate(
                        { bookingId: booking._id },
                        { guestName, country: guestCountry, email: guestEmail, phoneNumber: guestPhone, checkIn: checkInDate, checkOut: checkOutDate },
                        { session }
                    );
                }

                if (toDeleteIds.length > 0) {
                    await Booking.deleteMany({ _id: { $in: toDeleteIds } }, { session });
                    await Guest.deleteMany({ bookingId: { $in: toDeleteIds } }, { session });
                }

                if (toCreateUnits.length > 0) {
                    const createdBookings = await Booking.insertMany(
                        toCreateUnits.map((u: any, i: number) => ({
                            propertyId, unitId: u.unitId, guestName, guestEmail, guestCountry, guestPhone, guests,
                            checkIn: checkInDate, checkOut: checkOutDate,
                            pricePerNight: u.pricePerNight, ...pricingFor.get(String(u.unitId)), currency, totalPrice: u.totalPrice,
                            advancePayment, advancePaymentDate, fnbSale: i === 0 && toUpdate.length === 0 ? fnbSale : null,
                            notes, source, status, groupId,
                            createdBy: req.user?.email,
                        })),
                        { session, ordered: true }
                    );
                    await Guest.insertMany(
                        createdBookings.map((b) => ({
                            bookingId: b._id, propertyId, guestName, country: guestCountry,
                            email: guestEmail, phoneNumber: guestPhone, checkIn: checkInDate, checkOut: checkOutDate,
                        })),
                        { session, ordered: true }
                    );
                }
            });
        } finally {
            await session.endSession();
        }

        // Read before the delete: once the row is gone so is its
        // nestizBookingId, and Nestiz would keep that room sold on every
        // platform with nothing left to release it by.
        for (const gone of dropped) {
            if (gone.nestizBookingId) await onBookingCancelled(gone as never);
        }

        const finalBookings = liveRooms(await Booking.find({ groupId }));
        auditGroupUpdated(req, existing, finalBookings);
        for (const booking of finalBookings) {
            await onBookingChanged((booking as any)._id);
        }

        res.json({ groupId, bookings: finalBookings });
    } catch (error) {
        if (handledMealPlanError(error, res)) return;
        res.status(500).json({ message: 'Error updating group booking' });
    }
});

/**
 * @swagger
 * /api/bookings/{id}:
 *  get:
 *    summary: Get a single booking
 *    parameters:
 *      - in: path
 *        name: id
 *        required: true
 *        schema:
 *          type: string
 *    responses:
 *      200:
 *        description: The booking
 *      404:
 *        description: Booking not found
 *      500:
 *        description: Error fetching booking
 */

router.get('/:id', async (req: Request, res: Response) => {
    try {
        const booking = await Booking.findById(req.params.id);
        if (!booking) {
            res.status(404).json({ message: 'Booking not found' });
            return;
        }
        res.json(booking);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching booking' });
    }
});

/**
 * @swagger
 * /api/bookings/{id}:
 *  put:
 *    summary: Update a booking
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
 *              propertyId:
 *                type: string
 *              unitId:
 *                type: string
 *              guestName:
 *                type: string
 *              guestEmail:
 *                type: string
 *              guestCountry:
 *                type: string
 *              guestPhone:
 *                type: string
 *              guests:
 *                type: number
 *              checkIn:
 *                type: string
 *                format: date
 *              checkOut:
 *                type: string
 *                format: date
 *              pricePerNight:
 *                type: number
 *              currency:
 *                type: string
 *              totalPrice:
 *                type: number
 *              advancePayment:
 *                type: number
 *              advancePaymentDate:
 *                type: string
 *                format: date
 *              notes:
 *                type: string
 *              source:
 *                type: string
 *              status:
 *                type: string
 *    responses:
 *      200:
 *        description: Booking updated successfully
 *      404:
 *        description: Booking not found
 *      409:
 *        description: The selected unit is already booked for those dates
 *      500:
 *        description: Error updating booking
 */

router.put('/:id', async (req: Request, res: Response) => {
    try {
        const id = req.params.id as string;
        const {
            propertyId, unitId, guestName, guestEmail, guestCountry, guestPhone, guests,
            checkIn, checkOut, pricePerNight, currency, totalPrice,
            advancePayment, advancePaymentDate, fnbSale, notes, source, status,
        } = req.body as any;

        // Before anything is saved: once the booking sits in the new room
        // there is no way back that Nestiz would notice. A booking being
        // cancelled holds no room, so where it is filed does not matter.
        if (!isCancelled(status)) {
            const blocked = await roomTypeMoveBlockedReason(id, unitId);
            if (blocked) {
                res.status(409).json({ message: blocked });
                return;
            }
        }

        // A cancelled booking doesn't hold the room, so it can still be edited
        // after someone else has taken those dates.
        if (unitId && !isCancelled(status)) {
            const available = await isUnitAvailable(unitId, new Date(checkIn), new Date(checkOut), id);
            if (!available) {
                res.status(409).json({ message: 'This unit is already booked for those dates' });
                return;
            }
        }

        // The whole row, not just the fields cannotRestore reads: it is also
        // the "before" the audit log compares the saved booking against.
        const current = await Booking.findById(id).lean();
        if (current && cannotRestore(current, status)) {
            res.status(409).json({ message: CANNOT_RESTORE_MESSAGE });
            return;
        }

        const mealPlan = resolveMealPlan(req.body, new Date(checkIn), new Date(checkOut));
        const extra = resolveExtraPerson(req.body);

        const updatedBooking = await Booking.findByIdAndUpdate(
            id,
            {
                $set: {
                    propertyId, unitId, guestName, guestEmail, guestCountry, guestPhone, guests,
                    checkIn, checkOut, pricePerNight, ...mealPlan, ...extra, currency, totalPrice,
                    advancePayment, advancePaymentDate, fnbSale, notes, source, status,
                },
                // See the group update above: a plan that no longer varies by
                // night has to have its old rows removed, not merely omitted.
                ...(mealPlan.mealNights ? {} : { $unset: { mealNights: '' } }),
            },
            { new: true }
        );
        if (!updatedBooking) {
            res.status(404).json({ message: 'Booking not found' });
            return;
        }

        // Keep the linked Guest record's snapshot of this booking in sync -
        // it's created alongside the booking on POST, so a stale copy would
        // otherwise sit on the Guests page after every edit.
        await Guest.findOneAndUpdate(
            { bookingId: updatedBooking._id },
            { guestName, country: guestCountry, email: guestEmail, phoneNumber: guestPhone, checkIn, checkOut }
        );

        // Queued rather than sent inline: the edit is already saved, so a slow
        // or unreachable Nestiz must not make the save look like it failed.
        // onBookingChanged decides what Nestiz actually needs - a patch for new
        // dates or guests, a cancel-and-create if the room TYPE changed, and
        // nothing at all for a move between two units of the same type, which
        // Nestiz cannot see.
        await onBookingChanged(updatedBooking._id);
        auditBookingUpdated(req, current, updatedBooking);

        res.json(updatedBooking);
    } catch (error) {
        if (handledMealPlanError(error, res)) return;
        res.status(500).json({ message: 'Error updating booking' });
    }
});

/**
 * @swagger
 * /api/bookings/{id}/income:
 *  patch:
 *    summary: Update the actual amount received for a booking (LKR/USD), as entered on the property's Income tab. Independent of pricePerNight/totalPrice/currency, which describe what the booking was priced at rather than what was actually collected.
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
 *              amountLKR:
 *                type: number
 *                nullable: true
 *              amountUSD:
 *                type: number
 *                nullable: true
 *    responses:
 *      200:
 *        description: Updated booking
 *      404:
 *        description: Booking not found
 *      500:
 *        description: Error updating income
 */
router.patch('/:id/income', async (req: Request, res: Response) => {
    try {
        const { amountLKR, amountUSD } = req.body as { amountLKR?: number | null; amountUSD?: number | null };
        const update: Record<string, unknown> = {};
        if (amountLKR !== undefined) update.amountLKR = amountLKR;
        if (amountUSD !== undefined) update.amountUSD = amountUSD;

        const before = await Booking.findById(req.params.id).lean();
        const updated = await Booking.findByIdAndUpdate(req.params.id, update, { new: true });
        if (!updated) {
            res.status(404).json({ message: 'Booking not found' });
            return;
        }
        auditBookingUpdated(req, before, updated, 'amount received');
        res.json(updated);
    } catch (error) {
        res.status(500).json({ message: 'Error updating income' });
    }
});

/**
 * @swagger
 * /api/bookings/{id}:
 *  delete:
 *    summary: Cancel a booking. The record is kept with status Cancelled, so there is a history of what was cancelled.
 *    parameters:
 *      - in: path
 *        name: id
 *        required: true
 *        schema:
 *          type: string
 *    responses:
 *      200:
 *        description: Booking cancelled
 *      404:
 *        description: Booking not found
 *      500:
 *        description: Error cancelling booking
 */

type CancelOutcome = 'cancelled' | 'already-cancelled' | 'not-found';

/**
 * Cancelling one booking, as the bin button does it - shared by DELETE /:id
 * and POST /bulk-cancel so a batch is exactly a run of single cancellations.
 */
async function cancelOne(req: Request, id: string, wantsPlatformCancelled: boolean): Promise<{ outcome: CancelOutcome; nestiz?: unknown }> {
    const booking = await Booking.findById(id);
    if (!booking) return { outcome: 'not-found' };
    // Already cancelled: don't notify the owners or release it twice.
    if (isCancelled(booking.status)) return { outcome: 'already-cancelled' };

    const cancelled = {
        propertyId: booking.propertyId,
        guestName: booking.guestName ?? 'A guest',
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
    };
    const tellTheOwners = () => {
        Property.findById(cancelled.propertyId).then((property) => {
            sendPushToPropertyOwners(cancelled.propertyId, (modules) => ownerBookingCancelled({
                propertyId: String(cancelled.propertyId),
                propertyTitle: property?.title ?? 'Your property',
                guestName: cancelled.guestName,
                checkIn: new Date(cancelled.checkIn),
                checkOut: new Date(cancelled.checkOut),
            }, modules));
        }).catch((err) => console.error('[push] send failed', err));
    };

    // Taken before removeBooking changes the row, for the audit log.
    const before = booking.toObject();

    // What cancelling involves is decided in removeBooking - see there.
    const typed = isTypedPlatformBooking(booking);
    const platformCancelled = typed && wantsPlatformCancelled;
    if (platformCancelled) booking.platformCancelled = true;
    const removal = await removeBooking(booking);
    auditBookingCancelled(req, before, {
        platformCancelled,
        ...(typed && !platformCancelled ? { why: 'removed from Lemas only; the guest is still booked on the platform' } : {}),
    });
    // Otherwise the guest is still booked on the platform, so nobody is told it was cancelled.
    if (!typed || platformCancelled) tellTheOwners();
    return { outcome: 'cancelled', nestiz: removal.nestiz };
}

router.delete('/:id', async (req: Request, res: Response) => {
    try {
        const result = await cancelOne(req, String(req.params.id), req.query.platformCancelled === 'true');
        if (result.outcome === 'not-found') { res.json({ message: 'Booking deleted successfully' }); return; }
        if (result.outcome === 'already-cancelled') { res.json({ message: 'Booking already cancelled', cancelled: true }); return; }
        res.json({ message: 'Booking cancelled', cancelled: true, nestiz: result.nestiz });
    } catch (error) {
        res.status(500).json({ message: 'Error cancelling booking' });
    }
});

/**
 * @swagger
 * /api/bookings/bulk-cancel:
 *  post:
 *    summary: Cancel several bookings at once, each exactly as DELETE /bookings/{id} would.
 *    requestBody:
 *      content:
 *        application/json:
 *          schema:
 *            type: object
 *            properties:
 *              ids: { type: array, items: { type: string }, maxItems: 200 }
 *              platformCancelled: { type: boolean, description: For bookings staff typed in from a platform - true if the guest cancelled there too }
 *    responses:
 *      200:
 *        description: What happened to each id
 */
const BULK_LIMIT = 200;
router.post('/bulk-cancel', async (req: Request, res: Response) => {
    const raw: unknown[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = [...new Set(raw.map(String))].filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (ids.length === 0) { res.status(400).json({ message: 'Choose at least one booking' }); return; }
    if (ids.length > BULK_LIMIT) { res.status(400).json({ message: `At most ${BULK_LIMIT} bookings at a time` }); return; }
    const platformCancelled = req.body?.platformCancelled === true;

    // One at a time: each cancellation can release nights on the channel
    // manager, and those calls are rate limited.
    const result = { cancelled: [] as string[], alreadyCancelled: [] as string[], notFound: [] as string[], failed: [] as { id: string; message: string }[] };
    for (const id of ids) {
        try {
            const { outcome } = await cancelOne(req, id, platformCancelled);
            if (outcome === 'cancelled') result.cancelled.push(id);
            else if (outcome === 'already-cancelled') result.alreadyCancelled.push(id);
            else result.notFound.push(id);
        } catch (error) {
            result.failed.push({ id, message: (error as Error).message });
        }
    }
    res.json(result);
});

export default router