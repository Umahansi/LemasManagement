import {Router} from 'express';
import Property from '../models/property';
import Booking from '../models/Booking';
import { buildIcsFeed } from '../utils/icalExport';

const router = Router();

/**
 * @swagger
 * /api/properties/{id}/ical-export.ics:
 *  get:
 *    summary: Get a live iCal feed of this property's bookings, for pasting into Booking.com's Extranet calendar sync (Rates & Availability -> Sync Calendars -> Import calendar) so it blocks those dates there too.
 *    parameters:
 *      - in: path
 *        name: id
 *        schema:
 *          type: string
 *        required: true
 *    responses:
 *      200:
 *        description: text/calendar feed
 *      500:
 *        description: Error generating the feed
 */
router.get('/:id/ical-export.ics', async (req, res) => {
    try {
        // Bookings already sourced from booking.com are excluded - it already
        // has those dates blocked, so reflecting them back would be redundant.
        const bookings = await Booking.find({
            propertyId: req.params.id,
            source: { $ne: 'booking.com' },
        });
        const ics = buildIcsFeed(bookings);
        res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
        res.send(ics);
    } catch (error) {
        res.status(500).json({ message: 'Error generating iCal export' });
    }
});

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
        res.json(properties);
        
    } catch (error) {
        res.status(500).json({ message: 'Error fetching properties' });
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
 *    responses:
 *      201:
 *        description: Property created successfully
 *      500:
 *        description: Error creating property
 */

router.post('/', async (req, res) => {
    try {
        const { title, location, description, rating, type, price, units, status,icalUrl, images } = req.body;
        const newProperty = new Property({ title, location, description, rating, type, price, units, status,icalUrl, images });
        await newProperty.save();
        res.status(201).json(newProperty);
    }
    catch (error) {
        res.status(500).json({ message: 'Error creating property' });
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

router.put('/:id', async (req, res) => {
    try {
        const { id } = req.params;      
        const { title, location, description, rating, type, price, units, status,icalUrl, images } = req.body;
        const updatedProperty = await Property.findByIdAndUpdate(id, { title, location, description, rating, type, price, units, status,icalUrl, images }, { new: true });
        if (!updatedProperty) {
            return res.status(404).json({ message: 'Property not found' });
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
 *      500:
 *        description: Error deleting property
 */

router.delete('/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const deletedProperty = await Property.findByIdAndDelete(id);
        if (!deletedProperty) {
            return res.status(404).json({ message: 'Property not found' });
        }
        res.json({ message: 'Property deleted successfully' });
    }
    catch (error) {
        res.status(500).json({ message: 'Error deleting property' });
    }
});

export default router;
