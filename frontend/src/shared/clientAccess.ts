/**
 * Client ("owner") accounts use the same app as staff, but read-only and
 * limited to the sections an admin enabled. The server enforces all of this;
 * here it only decides which endpoints to call and what to show.
 */
export type ClientModule = 'calendar' | 'overview' | 'bookings' | 'finance'

let clientMode = false

// Set by AuthContext whenever the signed-in user changes.
export function setClientMode(on: boolean) {
    clientMode = on
}

/** True while a client is signed in - services then use the /owner endpoints. */
export const isClientMode = () => clientMode

/** Where a client lands: Overview if allowed, else the first allowed property page. */
export function clientHomePath(modules: ClientModule[], propertyId: string | null): string {
    if (modules.includes('overview')) return '/'
    const first = (['calendar', 'bookings', 'finance'] as const).find((m) => modules.includes(m))
    if (!first || !propertyId) return '/'
    return `/properties/${propertyId}/${first}`
}

/** Which section a path belongs to, or null if clients may never open it. */
export function moduleForPath(pathname: string): ClientModule | null {
    if (pathname === '/') return 'overview'
    const m = pathname.match(/^\/properties\/[^/]+\/(calendar|bookings|finance)\/?$/)
    return m ? (m[1] as ClientModule) : null
}
