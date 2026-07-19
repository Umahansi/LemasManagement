import { Router, Request, Response } from "express";
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import User from "../models/User";
import { authenticate } from "../middleware/auth";

const router = Router();
const MIN_PASSWORD_LENGTH = 8;
const SALT_ROUNDS = 10;

function parseEmailList(value: string | undefined): string[] {
    return (value ?? "")
        .split(",")
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean);
}

function signToken(user: { _id: unknown; email: string; name: string; role: "admin" | "staff" }) {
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

        const allowedEmails = parseEmailList(process.env.ALLOWED_EMAILS);
        if (!allowedEmails.includes(email)) {
            res.status(403).json({ message: "Access denied. Contact Lemas Management admin." });
            return;
        }

        const existing = await User.findOne({ email });
        if (existing) {
            res.status(409).json({ message: "An account already exists for this email. Please sign in instead." });
            return;
        }

        const adminEmails = parseEmailList(process.env.ADMIN_EMAILS);
        const role: "admin" | "staff" = adminEmails.includes(email) ? "admin" : "staff";
        const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

        const user = await User.create({ email, name, role, passwordHash });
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
        // email from ALLOWED_EMAILS actually locks that person out - same
        // generic response as a wrong password, so it doesn't leak whether the
        // email is registered or just no longer allowed.
        const allowedEmails = parseEmailList(process.env.ALLOWED_EMAILS);
        if (!allowedEmails.includes(email)) {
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

        // Re-sync role from ADMIN_EMAILS on every login, so a promotion or
        // demotion takes effect the next time this person signs in.
        const adminEmails = parseEmailList(process.env.ADMIN_EMAILS);
        const role: "admin" | "staff" = adminEmails.includes(email) ? "admin" : "staff";
        if (user.role !== role) {
            user.role = role;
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
