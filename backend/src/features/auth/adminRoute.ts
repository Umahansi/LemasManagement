import { Router, Request, Response } from "express";
import AllowedEmail from "./AllowedEmail";
import User from "./User";
import { authenticate, requireAdmin } from "./auth";
import { DEFAULT_CLIENT_MODULES, sanitizeModules } from "./clientModules";
import { auditOwnerAccess } from "../audit/propertyAudit";

const router = Router();
router.use(authenticate, requireAdmin);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES = ["admin", "staff", "owner"] as const;
type Role = (typeof ROLES)[number];
const isRole = (value: unknown): value is Role => ROLES.includes(value as Role);

const INVITE_VALID_DAYS = 14;
// Ambiguous characters (0/O, 1/I) left out - these get read off a screen and
// typed by hand, often from a WhatsApp message.
const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateInviteCode(): string {
    const block = (length: number) =>
        Array.from({ length }, () => INVITE_ALPHABET[Math.floor(Math.random() * INVITE_ALPHABET.length)]).join("");
    return `${block(4)}-${block(4)}`;
}

function inviteExpiry(): Date {
    return new Date(Date.now() + INVITE_VALID_DAYS * 24 * 60 * 60 * 1000);
}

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
                    propertyIds: entry.propertyIds ?? [],
                    modules: entry.role === "owner" ? entry.modules ?? DEFAULT_CLIENT_MODULES : undefined,
                    addedBy: entry.addedBy,
                    createdAt: entry.createdAt,
                    registered: Boolean(user),
                    name: user?.name,
                    // The code itself is returned so an admin can re-read it
                    // to pass on; it stops being usable once claimed.
                    inviteCode: entry.inviteCode,
                    inviteExpiresAt: entry.inviteExpiresAt,
                    inviteUsedAt: entry.inviteUsedAt,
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
        if (!isRole(role)) {
            res.status(400).json({ message: 'role must be "admin", "staff" or "owner"' });
            return;
        }

        // An owner with no property would sign in to an empty portal, so the
        // binding is required up front rather than left to be filled in later.
        const propertyIds = Array.isArray(req.body.propertyIds) ? req.body.propertyIds : [];
        if (role === "owner" && propertyIds.length === 0) {
            res.status(400).json({ message: "An owner needs at least one property" });
            return;
        }

        const entry = await AllowedEmail.create({
            email,
            role,
            propertyIds: role === "owner" ? propertyIds : [],
            // Calendar only unless the admin ticked more.
            modules: role === "owner" ? sanitizeModules(req.body.modules) ?? DEFAULT_CLIENT_MODULES : DEFAULT_CLIENT_MODULES,
            inviteCode: role === "owner" ? generateInviteCode() : null,
            inviteExpiresAt: role === "owner" ? inviteExpiry() : null,
            addedBy: req.user!.email,
        });
        auditOwnerAccess(req, email, [], entry.propertyIds ?? []);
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
        if (!isRole(role)) {
            res.status(400).json({ message: 'role must be "admin", "staff" or "owner"' });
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

        // Only applied when the caller actually sent the field, so an edit
        // that just changes a role doesn't silently wipe an owner's
        // properties.
        const propertyIds = Array.isArray(req.body.propertyIds) ? req.body.propertyIds : undefined;
        if (role === "owner" && (propertyIds ?? entry.propertyIds ?? []).length === 0) {
            res.status(400).json({ message: "An owner needs at least one property" });
            return;
        }

        const propertiesBefore = (entry.propertyIds ?? []).map(String);
        entry.role = role;
        if (propertyIds) entry.set("propertyIds", propertyIds);
        // A demoted owner keeps no stale binding, and a staff member promoted
        // to owner starts from whatever was just assigned.
        if (role !== "owner") entry.set("propertyIds", []);
        await entry.save();

        // Reflect immediately if they've already registered, rather than
        // waiting for their next login's own re-sync (see authRoute.ts).
        await User.findOneAndUpdate(
            { email: entry.email },
            { role, propertyIds: entry.propertyIds ?? [] }
        );
        auditOwnerAccess(req, entry.email, propertiesBefore, entry.propertyIds ?? []);

        res.json(entry);
    } catch (error) {
        res.status(500).json({ message: "Error updating allowed email" });
    }
});

/**
 * @swagger
 * /api/admin/allowed-emails/{id}/modules:
 *  put:
 *    summary: Choose which client-portal sections an owner can open (calendar, overview, bookings, finance), admin only. Applies on the owner's next request.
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
 *              modules:
 *                type: array
 *                items:
 *                  type: string
 *    responses:
 *      200:
 *        description: Updated allowed email
 *      400:
 *        description: Not an owner, or no module chosen
 *      404:
 *        description: Allowed email not found
 *      500:
 *        description: Error updating modules
 */
router.put("/allowed-emails/:id/modules", async (req: Request, res: Response) => {
    try {
        const modules = sanitizeModules(req.body.modules);
        if (!modules || modules.length === 0) {
            res.status(400).json({ message: "Choose at least one section" });
            return;
        }
        const entry = await AllowedEmail.findById(req.params.id as string);
        if (!entry) {
            res.status(404).json({ message: "Allowed email not found" });
            return;
        }
        if (entry.role !== "owner") {
            res.status(400).json({ message: "Sections are only chosen for clients" });
            return;
        }
        const modulesBefore = [...(entry.modules ?? [])].sort().join(', ');
        entry.set("modules", modules);
        await entry.save();
        const modulesAfter = [...modules].sort().join(', ');
        if (modulesAfter !== modulesBefore) {
            auditOwnerAccess(req, entry.email, entry.propertyIds ?? [], entry.propertyIds ?? [],
                `Changed visible sections (${modulesBefore || 'none'} -> ${modulesAfter})`);
        }
        res.json(entry);
    } catch (error) {
        res.status(500).json({ message: "Error updating modules" });
    }
});

/**
 * @swagger
 * /api/admin/allowed-emails/{id}/invite:
 *  post:
 *    summary: Issue a fresh single-use invite code for an owner, admin only. Use when the original expired, was lost, or needs to be withdrawn - issuing a new one immediately invalidates the previous code.
 *    parameters:
 *      - in: path
 *        name: id
 *        required: true
 *        schema:
 *          type: string
 *    responses:
 *      200:
 *        description: The new code and its expiry
 *      400:
 *        description: Not an owner entry, or that account has already registered
 *      404:
 *        description: Allowed email not found
 *      500:
 *        description: Error issuing invite code
 */
router.post("/allowed-emails/:id/invite", async (req: Request, res: Response) => {
    try {
        const entry = await AllowedEmail.findById(req.params.id as string);
        if (!entry) {
            res.status(404).json({ message: "Allowed email not found" });
            return;
        }
        if (entry.role !== "owner") {
            res.status(400).json({ message: "Invite codes are only used for owners" });
            return;
        }

        // Once the account exists the code has done its job, and handing out
        // a new one would be a way to register a second time.
        const registered = await User.findOne({ email: entry.email });
        if (registered) {
            res.status(400).json({ message: "This owner has already registered" });
            return;
        }

        entry.inviteCode = generateInviteCode();
        entry.inviteExpiresAt = inviteExpiry();
        entry.inviteUsedAt = null;
        await entry.save();

        res.json({ inviteCode: entry.inviteCode, inviteExpiresAt: entry.inviteExpiresAt });
    } catch (error) {
        res.status(500).json({ message: "Error issuing invite code" });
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
        auditOwnerAccess(req, entry.email, entry.propertyIds ?? [], []);
        res.json({ message: "Access revoked" });
    } catch (error) {
        res.status(500).json({ message: "Error revoking access" });
    }
});

export default router;
