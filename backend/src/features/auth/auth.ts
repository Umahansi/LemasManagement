import { Request, Response, NextFunction, RequestHandler } from "express";
import jwt from "jsonwebtoken";

export type AuthUser = {
    id: string;
    email: string;
    name: string;
    role: "admin" | "staff";
};

declare global {
    namespace Express {
        interface Request {
            user?: AuthUser;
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
