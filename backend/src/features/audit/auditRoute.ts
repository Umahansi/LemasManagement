import { Router, type Request, type Response } from 'express';
import mongoose from 'mongoose';
import AuditLog, { AUDIT_CATEGORIES } from './AuditLog';
import { authenticate, requireAdmin } from '../auth/auth';

// Reading the audit log. Admin-only: it names staff, shows prices and guest
// details side by side, and records owner access changes.

const router = Router();
router.use(authenticate, requireAdmin);

const MAX_LIMIT = 200;

/**
 * @swagger
 * /api/audit:
 *  get:
 *    summary: One property's audit log, newest first. Filter by category, actor (a user id, or "system"), and a from/to date range. Page with `before`, the createdAt of the last row already shown.
 *    parameters:
 *      - { in: query, name: propertyId, required: true, schema: { type: string } }
 *      - { in: query, name: category, schema: { type: string, enum: [booking, rates, channel, property] } }
 *      - { in: query, name: actor, schema: { type: string } }
 *      - { in: query, name: from, schema: { type: string, format: date } }
 *      - { in: query, name: to, schema: { type: string, format: date } }
 *      - { in: query, name: q, schema: { type: string }, description: Text to look for in the summary }
 *      - { in: query, name: before, schema: { type: string, format: date-time } }
 *      - { in: query, name: limit, schema: { type: integer, maximum: 200 } }
 *    responses:
 *      200:
 *        description: "{ entries, nextBefore } - nextBefore is null on the last page"
 */
router.get('/', async (req: Request, res: Response) => {
    try {
        const propertyId = String(req.query.propertyId ?? '');
        if (!mongoose.Types.ObjectId.isValid(propertyId)) {
            res.status(400).json({ message: 'propertyId is required' });
            return;
        }

        const filter: Record<string, unknown> = { propertyId: new mongoose.Types.ObjectId(propertyId) };

        const category = String(req.query.category ?? '');
        if (category && (AUDIT_CATEGORIES as readonly string[]).includes(category)) filter.category = category;

        const actor = String(req.query.actor ?? '');
        if (actor === 'system') filter['actor.kind'] = 'system';
        else if (actor) filter['actor.id'] = actor;

        const q = String(req.query.q ?? '').trim();
        if (q) filter.summary = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };

        const createdAt: Record<string, Date> = {};
        const from = req.query.from ? new Date(String(req.query.from)) : null;
        const to = req.query.to ? new Date(String(req.query.to)) : null;
        if (from && !Number.isNaN(from.getTime())) createdAt.$gte = from;
        if (to && !Number.isNaN(to.getTime())) {
            // "to" is a day: include all of it.
            createdAt.$lt = new Date(to.getTime() + 24 * 60 * 60 * 1000);
        }
        const before = req.query.before ? new Date(String(req.query.before)) : null;
        if (before && !Number.isNaN(before.getTime())) {
            createdAt.$lt = createdAt.$lt && createdAt.$lt < before ? createdAt.$lt : before;
        }
        if (Object.keys(createdAt).length) filter.createdAt = createdAt;

        const limit = Math.min(MAX_LIMIT, Math.max(1, Number(req.query.limit) || 50));
        const rows = await AuditLog.find(filter).sort({ createdAt: -1 }).limit(limit + 1).lean();
        const more = rows.length > limit;
        const entries = more ? rows.slice(0, limit) : rows;
        const last = entries[entries.length - 1] as { createdAt?: Date } | undefined;

        res.json({ entries, nextBefore: more && last?.createdAt ? last.createdAt : null });
    } catch (error) {
        res.status(500).json({ message: 'Error fetching the audit log' });
    }
});

/**
 * @swagger
 * /api/audit/actors:
 *  get:
 *    summary: The people who appear in one property's audit log, for the filter list.
 */
router.get('/actors', async (req: Request, res: Response) => {
    try {
        const propertyId = String(req.query.propertyId ?? '');
        if (!mongoose.Types.ObjectId.isValid(propertyId)) {
            res.status(400).json({ message: 'propertyId is required' });
            return;
        }
        const people = await AuditLog.aggregate([
            { $match: { propertyId: new mongoose.Types.ObjectId(propertyId), 'actor.kind': 'user' } },
            { $group: { _id: '$actor.id', name: { $last: '$actor.name' }, email: { $last: '$actor.email' } } },
            { $sort: { name: 1 } },
        ]);
        res.json(people.map((p) => ({ id: p._id, name: p.name, email: p.email })));
    } catch (error) {
        res.status(500).json({ message: 'Error fetching the audit log' });
    }
});

export default router;
