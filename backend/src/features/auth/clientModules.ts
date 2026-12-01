/**
 * The sections a client (an "owner" account) can be given. Each one is
 * read-only and served by the scoped /api/owner endpoints - ticking a module
 * never opens the staff API. Guest Details is deliberately not offered: it
 * holds guests' phone numbers and emails.
 */
export const CLIENT_MODULES = ["calendar", "overview", "bookings", "finance"] as const;
export type ClientModule = (typeof CLIENT_MODULES)[number];

// What a new client sees until an admin ticks more.
export const DEFAULT_CLIENT_MODULES: ClientModule[] = ["calendar"];

/** Keeps only known module names, without duplicates, in canonical order. */
export function sanitizeModules(value: unknown): ClientModule[] | null {
    if (!Array.isArray(value)) return null;
    return CLIENT_MODULES.filter((m) => value.includes(m));
}
