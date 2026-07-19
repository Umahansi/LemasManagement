import { Router, Request, Response } from "express";
import AllowedEmail from "./AllowedEmail";
import User from "./User";
import { authenticate, requireAdmin } from "./auth";

const router = Router();
router.use(authenticate, requireAdmin);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * @swagger
 * /api/admin/allowed-emails:
 *  get:
 *    summary: List every allowed email and its role, admin only. Each entry is enriched with whether that email has actually registered a User account yet.
 *    responses:
 *      200:
 *        description: List of allowed emails
 *      500:
 *        description: Error fetching allowed emails
 */
router.get("/allowed-emails", async (req: Request, res: Response) => {
    try {
        const entries = await AllowedEmail.find().sort({ createdAt: 1 });
        const users = await User.find({ email: { $in: entries.map((e) => e.email) } });
        const userByEmail = new Map(users.map((u) => [u.email, u]));

        res.json(
            entries.map((entry) => {
                const user = userByEmail.get(entry.email);
                return {
                    _id: entry._id,
                    email: entry.email,
                    role: entry.role,
                    addedBy: entry.addedBy,
                    createdAt: entry.createdAt,
                    registered: Boolean(user),
                    name: user?.name,
                };
            })
        );
    } catch (error) {
        res.status(500).json({ message: "Error fetching allowed emails" });
    }
});

/**
 * @swagger
 * /api/admin/allowed-emails:
 *  post:
 *    summary: Grant an email access (staff can then register with it), admin only.
 *    requestBody:
 *      required: true
 *      content:
 *        application/json:
 *          schema:
 *            type: object
 *            properties:
 *              email:
 *                type: string
 *              role:
 *                type: string
 *    responses:
 *      201:
 *        description: Allowed email created
 *      400:
 *        description: Missing/invalid email or role
 *      409:
 *        description: That email is already allowed
 *      500:
 *        description: Error creating allowed email
 */
router.post("/allowed-emails", async (req: Request, res: Response) => {
    try {
        const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
        const role = req.body.role;

        if (!EMAIL_PATTERN.test(email)) {
            res.status(400).json({ message: "A valid email is required" });
            return;
        }
        if (role !== "admin" && role !== "staff") {
            res.status(400).json({ message: 'role must be "admin" or "staff"' });
            return;
        }

        const entry = await AllowedEmail.create({ email, role, addedBy: req.user!.email });
        res.status(201).json(entry);
    } catch (error: any) {
        if (error?.code === 11000) {
            res.status(409).json({ message: "That email is already allowed" });
            return;
        }
        res.status(500).json({ message: "Error creating allowed email" });
    }
});

/**
 * @swagger
 * /api/admin/allowed-emails/{id}:
 *  put:
 *    summary: Change an allowed email's role, admin only. Can't be used on your own account.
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
 *              role:
 *                type: string
 *    responses:
 *      200:
 *        description: Updated allowed email
 *      400:
 *        description: Invalid role, or target is your own account
 *      404:
 *        description: Allowed email not found
 *      500:
 *        description: Error updating allowed email
 */
router.put("/allowed-emails/:id", async (req: Request, res: Response) => {
    try {
        const role = req.body.role;
        if (role !== "admin" && role !== "staff") {
            res.status(400).json({ message: 'role must be "admin" or "staff"' });
            return;
        }

        const entry = await AllowedEmail.findById(req.params.id as string);
        if (!entry) {
            res.status(404).json({ message: "Allowed email not found" });
            return;
        }
        if (entry.email === req.user?.email) {
            res.status(400).json({ message: "You can't change your own role here" });
            return;
        }

        entry.role = role;
        await entry.save();

        // Reflect immediately if they've already registered, rather than
        // waiting for their next login's own re-sync (see authRoute.ts).
        await User.findOneAndUpdate({ email: entry.email }, { role });

        res.json(entry);
    } catch (error) {
        res.status(500).json({ message: "Error updating allowed email" });
    }
});

/**
 * @swagger
 * /api/admin/allowed-emails/{id}:
 *  delete:
 *    summary: Revoke an email's access, admin only. Can't be used on your own account. Their account (if already registered) is left as-is but can no longer log in.
 *    parameters:
 *      - in: path
 *        name: id
 *        required: true
 *        schema:
 *          type: string
 *    responses:
 *      200:
 *        description: Access revoked
 *      400:
 *        description: Target is your own account
 *      404:
 *        description: Allowed email not found
 *      500:
 *        description: Error revoking access
 */
router.delete("/allowed-emails/:id", async (req: Request, res: Response) => {
    try {
        const entry = await AllowedEmail.findById(req.params.id as string);
        if (!entry) {
            res.status(404).json({ message: "Allowed email not found" });
            return;
        }
        if (entry.email === req.user?.email) {
            res.status(400).json({ message: "You can't revoke your own access" });
            return;
        }

        await entry.deleteOne();
        res.json({ message: "Access revoked" });
    } catch (error) {
        res.status(500).json({ message: "Error revoking access" });
    }
});

export default router;
