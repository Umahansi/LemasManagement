import { Router, Request, Response } from "express"
import Guest from "./Guest"
import { authenticate, requireStaff } from "../auth/auth"

const router = Router();
router.use(authenticate, requireStaff);

/**
 * @swagger
 * /api/guests:
 *  get:
 *    summary: Get all Guests
 *    parameters:
 *      - in: query
 *        name: propertyId
 *        schema:
 *          type: string
 *    responses:
 *      200:
 *        description: A list of guests
 */

router.get('/', async (req: Request, res: Response) => {
    try {
        let propertyId = req.query.propertyId;
        if (Array.isArray(propertyId)) propertyId = propertyId[0];
        const filter: any = {};
        if (propertyId) filter.propertyId = propertyId;
        const guests = await Guest.find(filter);
        res.json(guests);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching guests' });
    }
});

export default router
