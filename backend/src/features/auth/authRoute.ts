import { Router, Request, Response } from "express";
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import User from "./User";
import AllowedEmail from "./AllowedEmail";
import { authenticate } from "./auth";

const router = Router();
const MIN_PASSWORD_LENGTH = 8;
const SALT_ROUNDS = 10;

// propertyIds is deliberately left out of the token: an owner's property
// access is read from the database on every request (see resolveOwnerScope),
// so granting or revoking one takes effect immediately rather than whenever
// the token happens to expire.
function signToken(user: { _id: unknown; email: string; name: string; role: "admin" | "staff" | "owner" }) {
    const authUser = { id: String(user._id), email: user.email, name: user.name, role: user.role };
    const expiresIn = (process.env.JWT_EXPIRES_IN ?? "7d") as Exclude<jwt.SignOptions["expiresIn"], undefined>;
    const token = jwt.sign(authUser, process.env.JWT_SECRET as string, { expiresIn });
    return { token, user: authUser };
}

/**
 * @swagger
 * /api/auth/register:
 *  post:
 *    summary: Create an account. Only emails in ALLOWED_EMAILS may register; role is assigned from ADMIN_EMAILS membership.
 *    requestBody:
 *      required: true
 *      content:
 *        application/json:
 *          schema:
 *            type: object
 *            properties:
 *              name:
 *                type: string
 *              email:
 *                type: string
 *              password:
 *                type: string
 *    responses:
 *      201:
 *        description: Account created - returns { token, user }
 *      400:
 *        description: Missing fields or password too short
 *      403:
 *        description: Email is not in the allowed list
 *      409:
 *        description: An account already exists for this email
 */
router.post("/register", async (req: Request, res: Response) => {
    try {
        const { password, name } = req.body;
        const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";

        if (!email || !password || !name) {
            res.status(400).json({ message: "Name, email, and password are required" });
            return;
        }
        if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
            res.status(400).json({ message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
            return;
        }

        const allowedEntry = await AllowedEmail.findOne({ email });
        if (!allowedEntry) {
            res.status(403).json({ message: "Access denied. Contact Lemas Management admin." });
            return;
        }

        const existing = await User.findOne({ email });
        if (existing) {
            res.status(409).json({ message: "An account already exists for this email. Please sign in instead." });
            return;
        }

        // Owners are external, and their address is often a guessable company
        // one, so being on the allowlist isn't enough on its own - the code
        // proves this is the person Lemas actually invited. Every failure
        // answers the same way: distinguishing "wrong code" from "already
        // used" would confirm to a stranger that the invite exists.
        if (allowedEntry.role === "owner") {
            const inviteCode = typeof req.body.inviteCode === "string" ? req.body.inviteCode.trim().toUpperCase() : "";
            const codeMatches = Boolean(allowedEntry.inviteCode) && inviteCode === allowedEntry.inviteCode;
            const unused = !allowedEntry.inviteUsedAt;
            const unexpired = !allowedEntry.inviteExpiresAt || allowedEntry.inviteExpiresAt > new Date();

            if (!codeMatches || !unused || !unexpired) {
                res.status(403).json({ message: "This invite code is not valid. Contact Lemas Management admin." });
                return;
            }
        }

        const role = allowedEntry.role;
        // Taken from the allowlist entry, never from the request - what an
        // owner may see is decided by the admin who invited them.
        const propertyIds = allowedEntry.propertyIds ?? [];
        const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

        const user = await User.create({ email, name, role, propertyIds, passwordHash });

        if (allowedEntry.role === "owner") {
            allowedEntry.inviteUsedAt = new Date();
            await allowedEntry.save();
        }

        res.status(201).json(signToken(user));
    } catch (error) {
        res.status(500).json({ message: "Error creating account" });
    }
});

/**
 * @swagger
 * /api/auth/login:
 *  post:
 *    summary: Sign in with email and password
 *    requestBody:
 *      required: true
 *      content:
 *        application/json:
 *          schema:
 *            type: object
 *            properties:
 *              email:
 *                type: string
 *              password:
 *                type: string
 *    responses:
 *      200:
 *        description: Login successful - returns { token, user }
 *      401:
 *        description: Invalid email or password (also returned for a revoked/disallowed email, to avoid revealing account state)
 */
router.post("/login", async (req: Request, res: Response) => {
    const invalidCredentials = () => res.status(401).json({ message: "Invalid email or password" });

    try {
        const { password } = req.body;
        const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";

        if (!email || !password) {
            invalidCredentials();
            return;
        }

        // Re-checked on every login (not just at registration) so removing an
        // email from the allowlist actually locks that person out - same
        // generic response as a wrong password, so it doesn't leak whether the
        // email is registered or just no longer allowed.
        const allowedEntry = await AllowedEmail.findOne({ email });
        if (!allowedEntry) {
            invalidCredentials();
            return;
        }

        const user = await User.findOne({ email });
        if (!user) {
            invalidCredentials();
            return;
        }

        const matches = await bcrypt.compare(password, user.passwordHash);
        if (!matches) {
            invalidCredentials();
            return;
        }

        // Re-sync role from the allowlist on every login, so a promotion or
        // demotion takes effect the next time this person signs in.
        if (user.role !== allowedEntry.role) {
            user.role = allowedEntry.role;
            await user.save();
        }

        // Same for an owner's properties, so the allowlist entry stays the
        // single place access is granted or withdrawn. Login is only the
        // backstop here - resolveOwnerScope reads this field per request, so
        // a change already applies without waiting for a new sign-in.
        const allowedPropertyIds = (allowedEntry.propertyIds ?? []).map(String);
        const currentPropertyIds = (user.propertyIds ?? []).map(String);
        const propertiesChanged =
            allowedPropertyIds.length !== currentPropertyIds.length ||
            allowedPropertyIds.some((id) => !currentPropertyIds.includes(id));
        if (propertiesChanged) {
            user.set("propertyIds", allowedEntry.propertyIds ?? []);
            await user.save();
        }

        res.json(signToken(user));
    } catch (error) {
        res.status(500).json({ message: "Error signing in" });
    }
});

/**
 * @swagger
 * /api/auth/me:
 *  get:
 *    summary: Get the current user from the JWT
 *    responses:
 *      200:
 *        description: The current user
 *      401:
 *        description: Missing or invalid token
 */
router.get("/me", authenticate, (req: Request, res: Response) => {
    res.json(req.user);
});

/**
 * @swagger
 * /api/auth/team:
 *  get:
 *    summary: List every registered staff account (name, email, role) for the Team Members dashboard widget. Open to any signed-in user, not admin-only - contrast with /api/admin/allowed-emails which manages access.
 *    responses:
 *      200:
 *        description: The team roster
 *      500:
 *        description: Error fetching team
 */
router.get("/team", authenticate, async (_req: Request, res: Response) => {
    try {
        const team = await User.find().select("name email role createdAt").sort({ createdAt: 1 });
        res.json(team);
    } catch (error) {
        res.status(500).json({ message: "Error fetching team" });
    }
});

/**
 * @swagger
 * /api/auth/logout:
 *  post:
 *    summary: Logout - JWTs are stateless, so this is a no-op; the client discards its own token.
 *    responses:
 *      200:
 *        description: Logged out
 */
router.post("/logout", (_req: Request, res: Response) => {
    res.json({ message: "Logged out" });
});

export default router;
