import { Router, Request, Response } from "express"
import Booking from "../models/Booking"

const router = Router();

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
 *              guestName:
 *                type: string
 *              checkIn:
 *                type: string
 *                format: date
 *              checkOut:
 *                type: string
 *                format: date
 *              source:
 *                type: string
 *              status:
 *                type: string
 *    responses:
 *      201:
 *        description: Booking created successfully
 *      500:
 *        description: Error creating booking
 */

router.post('/', async (req: Request, res: Response) => {
    try {
        const { propertyId, guestName, checkIn, checkOut, source, status } = req.body as any;
        const newBooking = new Booking({propertyId, guestName, checkIn, checkOut, source, status });
        await newBooking.save();
        res.status(201).json(newBooking);
    }
    catch (error) {
        res.status(500).json({ message: 'Error creating booking' });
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