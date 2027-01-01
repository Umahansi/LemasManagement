// One row per reservation, however many rooms it has. Rooms belong together
// when they share a groupId, or a platform's reservation code (a synced
// Booking.com reservation arrives as one booking per room type).
//
// The first room stands for the reservation, with the room price and F&B of all its rooms.
// groupBookingIds carries every room's booking id, so cancelling the row
// cancels them all. A room that was cancelled while others remain is left out.
export type GroupedForDisplay<T> = T & { groupBookingIds?: string[] };

type Groupable = {
    _id: string;
    propertyId?: string;
    groupId?: string;
    otaReservationCode?: string;
    checkIn?: string;
    checkOut?: string;
    status?: string;
    totalPrice?: number;
    fnbSale?: number | null;
};

// A 24-character id is our own booking id sent back by the sync, not a platform's code.
const OUR_ID = /^[0-9a-f]{24}$/i;
const isCancelled = (b: Groupable) => /^cancel/i.test(b.status ?? '');

function platformKey(b: Groupable): string | null {
    if (!b.otaReservationCode || OUR_ID.test(b.otaReservationCode)) return null;
    return ['ota', b.propertyId, b.otaReservationCode, b.checkIn, b.checkOut].join('|');
}

export function groupBookingsForDisplay<T extends Groupable>(bookings: T[]): GroupedForDisplay<T>[] {
    // A groupId wins; a room with only the platform's code joins the group that has that code.
    const groupOfCode = new Map<string, string>();
    for (const b of bookings) {
        const code = platformKey(b);
        if (code && b.groupId) groupOfCode.set(code, b.groupId);
    }
    const reservations = new Map<string, T[]>();
    for (const b of bookings) {
        const code = platformKey(b);
        const key = b.groupId ?? (code ? (groupOfCode.get(code) ?? code) : b._id);
        const rooms = reservations.get(key);
        if (rooms) rooms.push(b);
        else reservations.set(key, [b]);
    }
    return [...reservations.values()].map((all) => {
        const live = all.filter((b) => !isCancelled(b));
        const rooms = live.length > 0 ? live : all;
        const first = rooms[0]!;
        if (rooms.length === 1) return first;
        const sum = (field: 'totalPrice' | 'fnbSale') => {
            const amounts = rooms.map((b) => b[field]).filter((n) => n != null);
            return amounts.length ? { [field]: Math.round(amounts.reduce((a, n) => a + n, 0) * 100) / 100 } : {};
        };
        return { ...first, ...sum('totalPrice'), ...sum('fnbSale'), groupBookingIds: rooms.map((b) => b._id) };
    });
}
