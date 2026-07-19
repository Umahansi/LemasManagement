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
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const bcrypt_1 = __importDefault(require("bcrypt"));
const User_1 = __importDefault(require("../models/User"));
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
const MIN_PASSWORD_LENGTH = 8;
const SALT_ROUNDS = 10;
function parseEmailList(value) {
    return (value !== null && value !== void 0 ? value : "")
        .split(",")
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean);
}
function signToken(user) {
    var _a;
    const authUser = { id: String(user._id), email: user.email, name: user.name, role: user.role };
    const expiresIn = ((_a = process.env.JWT_EXPIRES_IN) !== null && _a !== void 0 ? _a : "7d");
    const token = jsonwebtoken_1.default.sign(authUser, process.env.JWT_SECRET, { expiresIn });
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
router.post("/register", (req, res) => __awaiter(void 0, void 0, void 0, function* () {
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
        const existing = yield User_1.default.findOne({ email });
        if (existing) {
            res.status(409).json({ message: "An account already exists for this email. Please sign in instead." });
            return;
        }
        const adminEmails = parseEmailList(process.env.ADMIN_EMAILS);
        const role = adminEmails.includes(email) ? "admin" : "staff";
        const passwordHash = yield bcrypt_1.default.hash(password, SALT_ROUNDS);
        const user = yield User_1.default.create({ email, name, role, passwordHash });
        res.status(201).json(signToken(user));
    }
    catch (error) {
        res.status(500).json({ message: "Error creating account" });
    }
}));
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
router.post("/login", (req, res) => __awaiter(void 0, void 0, void 0, function* () {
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
        const user = yield User_1.default.findOne({ email });
        if (!user) {
            invalidCredentials();
            return;
        }
        const matches = yield bcrypt_1.default.compare(password, user.passwordHash);
        if (!matches) {
            invalidCredentials();
            return;
        }
        // Re-sync role from ADMIN_EMAILS on every login, so a promotion or
        // demotion takes effect the next time this person signs in.
        const adminEmails = parseEmailList(process.env.ADMIN_EMAILS);
        const role = adminEmails.includes(email) ? "admin" : "staff";
        if (user.role !== role) {
            user.role = role;
            yield user.save();
        }
        res.json(signToken(user));
    }
    catch (error) {
        res.status(500).json({ message: "Error signing in" });
    }
}));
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
router.get("/me", auth_1.authenticate, (req, res) => {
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
router.post("/logout", (_req, res) => {
    res.json({ message: "Logged out" });
});
exports.default = router;
//# sourceMappingURL=authRoute.js.map