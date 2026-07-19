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
const Booking_1 = __importDefault(require("../models/Booking"));
const Guest_1 = __importDefault(require("../models/Guest"));
const availability_1 = require("../utils/availability");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
router.use(auth_1.authenticate);
/**
 * @swagger
 * /api/bookings:
 *  get:
 *    summary: Get all Bookings
 *    responses:
 *      200:
 *        description: A list of bookings
 */
router.get('/', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        let propertyId = req.query.propertyId;
        if (Array.isArray(propertyId))
            propertyId = propertyId[0];
        const filter = {};
        if (propertyId)
            filter.propertyId = propertyId;
        const bookings = yield Booking_1.default.find(filter);
        res.json(bookings);
    }
    catch (error) {
        res.status(500).json({ message: 'Error fetching bookings' });
    }
}));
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
router.post('/', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { propertyId, unitId, guestName, guestEmail, guestCountry, guestPhone, guests, checkIn, checkOut, pricePerNight, currency, totalPrice, advancePayment, advancePaymentDate, notes, source, status, } = req.body;
        // unitId is only required for property types that actually have the
        // units feature enabled (see propertyTypeNeedsUnits) - villas/bungalows
        // are always booked as a whole and never send one. Only validate
        // availability when a unit was actually provided.
        if (unitId) {
            const available = yield (0, availability_1.isUnitAvailable)(unitId, new Date(checkIn), new Date(checkOut));
            if (!available) {
                res.status(409).json({ message: 'This unit is already booked for those dates' });
                return;
            }
        }
        const newBooking = new Booking_1.default({
            propertyId, unitId, guestName, guestEmail, guestCountry, guestPhone, guests,
            checkIn, checkOut, pricePerNight, currency, totalPrice,
            advancePayment, advancePaymentDate, notes, source, status,
        });
        yield newBooking.save();
        const newGuest = new Guest_1.default({
            bookingId: newBooking._id,
            propertyId,
            guestName,
            country: guestCountry,
            email: guestEmail,
            phoneNumber: guestPhone,
            checkIn,
            checkOut,
        });
        yield newGuest.save();
        res.status(201).json(newBooking);
    }
    catch (error) {
        res.status(500).json({ message: 'Error creating booking' });
    }
}));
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
router.delete('/:id', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        yield Booking_1.default.findByIdAndDelete(req.params.id);
        res.json({ message: 'Booking deleted successfully' });
    }
    catch (error) {
        res.status(500).json({ message: 'Error deleting booking' });
    }
}));
exports.default = router;
//# sourceMappingURL=bookingRoute.js.map