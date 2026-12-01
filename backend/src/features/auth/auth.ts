import { Request, Response, NextFunction, RequestHandler } from "express";
import jwt from "jsonwebtoken";
import User from "./User";
import AllowedEmail from "./AllowedEmail";
import { DEFAULT_CLIENT_MODULES, type ClientModule } from "./clientModules";

export type AuthUser = {
    id: string;
    email: string;
    name: string;
    role: "admin" | "staff" | "owner";
};

declare global {
    namespace Express {
        interface Request {
            user?: AuthUser;
            // Set by resolveOwnerScope only - the properties this owner is
            // allowed to see, read fresh from the database. Never populated
            // from the request or the token.
            ownerPropertyIds?: string[];
            // Set by resolveOwnerScope only - the portal sections this owner
            // may open, read fresh from the allowlist.
            ownerModules?: ClientModule[];
        }
    }
}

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
export const authenticate: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined;

    if (!token) {
        res.status(401).json({ message: "Missing authentication token" });
        return;
    }

    try {
        const payload = jwt.verify(token, process.env.JWT_SECRET as string) as AuthUser;
        req.user = { id: payload.id, email: payload.email, name: payload.name, role: payload.role };
        next();
    } catch {
        res.status(401).json({ message: "Invalid or expired authentication token" });
    }
};

/**
 * Must run after authenticate - checks the role it already attached.
 */
export const requireAdmin: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
    if (req.user?.role !== "admin") {
        res.status(403).json({ message: "Admin access required" });
        return;
    }
    next();
};

/**
 * Blocks property owners from the staff-facing routers, which read across
 * every property and return full guest contact details.
 *
 * Applied per router rather than per route on purpose. None of those ~20 read
 * endpoints scopes by user - req.user is only ever used for attribution - so
 * scoping them individually would mean twenty chances to miss one, with
 * nothing to catch the omission. Shutting the whole surface to owners is one
 * line each and cannot be partially right. Anything an owner is meant to see
 * is served instead by its own purpose-built, scoped endpoints.
 */
export const requireStaff: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
    if (req.user?.role !== "admin" && req.user?.role !== "staff") {
        res.status(403).json({ message: "Staff access required" });
        return;
    }
    next();
};

/**
 * Must run after authenticate, on owner-facing routes only. Loads the
 * properties this owner may see and attaches them to the request.
 *
 * Deliberately a database read rather than a claim carried in the JWT.
 * authenticate is stateless by design - a note in its own comment accepts
 * that a role change only lands at the user's next login, which was fine
 * when the worst case was a staff member keeping privileges for a few hours.
 * It is not fine when the same staleness is the only thing keeping one
 * client's data from another: removing a property would otherwise leave the
 * old access working until the token expired, up to a week later.
 */
export const resolveOwnerScope: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    if (req.user?.role !== "owner") {
        res.status(403).json({ message: "Owner access required" });
        return;
    }

    try {
        const [user, entry] = await Promise.all([
            User.findById(req.user.id).select("propertyIds"),
            AllowedEmail.findOne({ email: req.user.email }).select("modules"),
        ]);
        if (!user) {
            res.status(401).json({ message: "Account no longer exists" });
            return;
        }
        // Revoking access removes the allowlist entry; without this an
        // existing token would keep working until it expired.
        if (!entry) {
            res.status(401).json({ message: "Your access has been removed" });
            return;
        }
        req.ownerPropertyIds = (user.propertyIds ?? []).map(String);
        req.ownerModules = (entry.modules as ClientModule[] | undefined) ?? [...DEFAULT_CLIENT_MODULES];
        next();
    } catch {
        res.status(500).json({ message: "Error resolving account access" });
    }
};

/**
 * Must run after resolveOwnerScope. Lets the request through only when the
 * owner has been given at least one of the listed portal modules.
 */
export const requireModule =
    (...modules: ClientModule[]): RequestHandler =>
    (req: Request, res: Response, next: NextFunction) => {
        if (!modules.some((m) => req.ownerModules?.includes(m))) {
            res.status(403).json({ message: "This section isn't enabled for your account" });
            return;
        }
        next();
    };
