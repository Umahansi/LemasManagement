import { Router, Request, Response } from "express"
import Booking from "./Booking"
import Guest from "../guests/Guest"
import { isUnitAvailable } from "../properties/availability"
import { authenticate } from "../auth/auth"

const router = Router();
router.use(authenticate);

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
        const bookings = await Booking.find(filter);
        res.json(bookings);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching bookings' });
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
            advancePayment, advancePaymentDate, notes, source, status,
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

        const newBooking = new Booking({
            propertyId, unitId, guestName, guestEmail, guestCountry, guestPhone, guests,
            checkIn, checkOut, pricePerNight, currency, totalPrice,
            advancePayment, advancePaymentDate, notes, source, status,
        });
        await newBooking.save();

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

        res.status(201).json(newBooking);
    }
    catch (error) {
        res.status(500).json({ message: 'Error creating booking' });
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
            advancePayment, advancePaymentDate, notes, source, status,
        } = req.body as any;

        if (unitId) {
            const available = await isUnitAvailable(unitId, new Date(checkIn), new Date(checkOut), id);
            if (!available) {
                res.status(409).json({ message: 'This unit is already booked for those dates' });
                return;
            }
        }

        const updatedBooking = await Booking.findByIdAndUpdate(
            id,
            {
                propertyId, unitId, guestName, guestEmail, guestCountry, guestPhone, guests,
                checkIn, checkOut, pricePerNight, currency, totalPrice,
                advancePayment, advancePaymentDate, notes, source, status,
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

        res.json(updatedBooking);
    } catch (error) {
        res.status(500).json({ message: 'Error updating booking' });
    }
});

/**
 * @swagger
 * /api/bookings/{id}:
 *  delete:
 *    summary: Delete a booking
 *    parameters:
 *      - in: path
 *        name: id
 *        required: true
 *        schema:
 *          type: string
 *    responses:
 *      200:
 *        description: Booking deleted successfully
 *      500:
 *        description: Error deleting booking
 */

router.delete('/:id', async (req: Request, res: Response) => {
    try {
        await Booking.findByIdAndDelete(req.params.id);
        res.json({ message: 'Booking deleted successfully' });
    } catch (error) {
        res.status(500).json({ message: 'Error deleting booking' });
    }
});

export default router