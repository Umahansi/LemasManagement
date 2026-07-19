import { RequestHandler } from "express";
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
export declare const authenticate: RequestHandler;
/**
 * Must run after authenticate - checks the role it already attached.
 */
export declare const requireAdmin: RequestHandler;
//# sourceMappingURL=auth.d.ts.map