"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireAdmin = exports.authenticate = void 0;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
/**
 * Verifies the JWT and sets req.user directly from its payload - no DB
 * lookup per request. This is stateless by design: a role change (e.g. an
 * admin demoting someone) only takes effect on that user's next login, not
 * immediately. Acceptable for a small internal staff tool.
 */
// Typed as RequestHandler (rather than plain (req,res,next) params) so
// Express's route-method overloads still specialize req.params from the
// route path string when this is chained alongside other handlers (e.g.
// router.put('/:id', requireAdmin, async (req, res) => ...) - without this,
// TS falls back to an unspecialized overload and req.params values widen to
// string | string[] | undefined even for routes with no repeated params.
const authenticate = (req, res, next) => {
    const header = req.headers.authorization;
    const token = (header === null || header === void 0 ? void 0 : header.startsWith("Bearer ")) ? header.slice("Bearer ".length) : undefined;
    if (!token) {
        res.status(401).json({ message: "Missing authentication token" });
        return;
    }
    try {
        const payload = jsonwebtoken_1.default.verify(token, process.env.JWT_SECRET);
        req.user = { id: payload.id, email: payload.email, name: payload.name, role: payload.role };
        next();
    }
    catch (_a) {
        res.status(401).json({ message: "Invalid or expired authentication token" });
    }
};
exports.authenticate = authenticate;
/**
 * Must run after authenticate - checks the role it already attached.
 */
const requireAdmin = (req, res, next) => {
    var _a;
    if (((_a = req.user) === null || _a === void 0 ? void 0 : _a.role) !== "admin") {
        res.status(403).json({ message: "Admin access required" });
        return;
    }
    next();
};
exports.requireAdmin = requireAdmin;
//# sourceMappingURL=auth.js.map