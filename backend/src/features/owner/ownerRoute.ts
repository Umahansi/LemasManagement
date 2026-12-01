import { Router, Request, Response } from "express";
import Property from "../properties/property";
import Unit from "../properties/Unit";
import Booking from "../bookings/Booking";
import { authenticate, requireModule, resolveOwnerScope } from "../auth/auth";

const router = Router();
// Every route below is owner-only and property-scoped. resolveOwnerScope
// reads the owner's properties from the database on each request and puts
// them on req.ownerPropertyIds; nothing here ever trusts a propertyId the
// browser supplies without checking it against that list first.
router.use(authenticate, resolveOwnerScope);

// An allowlist, not a blocklist: a field is invisible to owners unless it is
// named here, so a sensitive field added to Booking later stays hidden by
// default instead of leaking the moment it is introduced. Guest contact
// details (guestEmail, guestPhone), internal notes, createdBy and icalUid are
// deliberately absent - an owner sees who is staying and what it earned, not
// how to contact them or who on the team touched the record.
const BOOKING_FIELDS = [
    "propertyId",
    "unitId",
    "groupId",
    "guestName",
    "guests",
    "guestCountry",
    "checkIn",
    "checkOut",
    "source",
    "status",
    "mealType",
    // Kept alongside mealType: with per-night meals that field only carries
    // the first night's plan, so projecting one without the other would show
    // an owner "HB" for a stay that was actually sold HB then FB.
    "mealNights",
    "createdAt",
].join(" ");
// Money fields - only sent to owners who have the Finance module.
const MONEY_FIELDS = ["currency", "totalPrice", "pricePerNight", "advancePayment", "amountLKR", "amountUSD", "fnbSale"].join(" ");

/**
 * @swagger
 * /api/owner/access:
 *  get:
 *    summary: The portal sections this owner may open.
 *    responses:
 *      200:
 *        description: "{ modules: string[] }"
 */
router.get("/access", (req: Request, res: Response) => {
    res.json({ modules: req.ownerModules ?? [] });
});

/**
 * @swagger
 * /api/owner/properties:
 *  get:
 *    summary: The properties this owner has been granted, with their units. Never returns a property they do not own, and returns an empty list rather than an error when they have none.
 *    responses:
 *      200:
 *        description: The owner's properties
 *      403:
 *        description: Not an owner account
 *      500:
 *        description: Error fetching properties
 */
router.get("/properties", async (req: Request, res: Response) => {
    try {
        const owned = req.ownerPropertyIds ?? [];
        const properties = await Property.find({ _id: { $in: owned } }).select(
            "title location type coverImage coverImagePosition mealPlanEnabled"
        );
        const units = await Unit.find({ propertyId: { $in: owned } }).select("propertyId status");

        // Same shape as the staff GET /api/properties (units as a count plus
        // unitsSummary), so the staff pages can render it unchanged.
        res.json(
            properties.map((property) => {
                const own = units.filter((unit) => String(unit.propertyId) === String(property._id));
                return {
                    _id: property._id,
                    title: property.title,
                    location: property.location,
                    type: property.type,
                    coverImage: property.coverImage,
                    coverImagePosition: property.coverImagePosition,
                    mealPlanEnabled: property.mealPlanEnabled,
                    units: own.length,
                    unitsSummary: { count: own.length, activeCount: own.filter((u) => u.status === "Active").length },
                };
            })
        );
    } catch (error) {
        res.status(500).json({ message: "Error fetching properties" });
    }
});

/**
 * @swagger
 * /api/owner/units:
 *  get:
 *    summary: Rooms of one of the owner's properties (no prices or calendar feed links).
 *    parameters:
 *      - in: query
 *        name: propertyId
 *        required: true
 *        schema:
 *          type: string
 *    responses:
 *      200:
 *        description: The property's rooms
 *      403:
 *        description: That property belongs to someone else
 */
router.get("/units", async (req: Request, res: Response) => {
    try {
        const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : "";
        if (!(req.ownerPropertyIds ?? []).includes(propertyId)) {
            res.status(403).json({ message: "You don't have access to that property" });
            return;
        }
        const units = await Unit.find({ propertyId }).select("propertyId name type status capacity");
        res.json(units);
    } catch (error) {
        res.status(500).json({ message: "Error fetching rooms" });
    }
});

/**
 * @swagger
 * /api/owner/bookings:
 *  get:
 *    summary: Bookings for the owner's properties, with guest contact details and internal fields stripped. Without propertyId it spans every property they own; with one, that property must be theirs.
 *    parameters:
 *      - in: query
 *        name: propertyId
 *        schema:
 *          type: string
 *      - in: query
 *        name: from
 *        schema:
 *          type: string
 *          format: date
 *        description: Together with `to`, returns stays overlapping the range rather than only those starting inside it, so a booking spanning the edge of a calendar month is still included.
 *      - in: query
 *        name: to
 *        schema:
 *          type: string
 *          format: date
 *    responses:
 *      200:
 *        description: Matching bookings
 *      403:
 *        description: Not an owner account, or that property belongs to someone else
 *      500:
 *        description: Error fetching bookings
 */
router.get("/bookings", requireModule("calendar", "overview", "bookings", "finance"), async (req: Request, res: Response) => {
    try {
        const owned = req.ownerPropertyIds ?? [];
        const requested = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;

        if (requested && !owned.includes(requested)) {
            res.status(403).json({ message: "You don't have access to that property" });
            return;
        }

        // Scoped either way: a specific property only after it has been
        // checked against the owner's list, otherwise every property they
        // own. An owner with none gets an empty $in, which matches nothing.
        const filter: Record<string, unknown> = requested
            ? { propertyId: requested }
            : { propertyId: { $in: owned } };

        // Overlap, not containment - a stay that started last month and runs
        // into this one still belongs on this month's calendar.
        const from = typeof req.query.from === "string" ? new Date(req.query.from) : null;
        const to = typeof req.query.to === "string" ? new Date(req.query.to) : null;
        if (from && !Number.isNaN(from.getTime())) filter.checkOut = { $gt: from };
        if (to && !Number.isNaN(to.getTime())) filter.checkIn = { $lt: to };

        const fields = req.ownerModules?.includes("finance") ? `${BOOKING_FIELDS} ${MONEY_FIELDS}` : BOOKING_FIELDS;
        const bookings = await Booking.find(filter).select(fields).sort({ checkIn: 1 });
        res.json(bookings);
    } catch (error) {
        res.status(500).json({ message: "Error fetching bookings" });
    }
});

export default router;
