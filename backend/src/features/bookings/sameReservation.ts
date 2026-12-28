import Booking from './Booking';

/** The rooms of a reservation that count: cancelled ones only when nothing else is left. */
export function liveRooms<T extends { status?: string | null }>(rooms: T[]): T[] {
    const live = rooms.filter((r) => !/^cancel/i.test(String(r.status ?? '')));
    return live.length > 0 ? live : rooms;
}

/**
 * A platform reservation for several rooms reaches us as one booking per room
 * type, all carrying the platform's reservation code. Gives those rooms one
 * groupId so they are listed, opened and invoiced as one reservation.
 *
 * Called after each room is saved. The id is built from the code, so two rooms
 * arriving at the same moment still end up in the same group.
 */
export async function linkSameReservation(propertyId: unknown, code: string, checkIn: Date, checkOut: Date): Promise<number> {
    const same = { propertyId, otaReservationCode: code, checkIn, checkOut, status: { $not: /^cancel/i } };
    const rooms = await Booking.find(same as any).select('_id groupId').lean<{ _id: unknown; groupId?: string }[]>();
    if (rooms.length < 2) return rooms.length;
    const groupId = rooms.find((r) => r.groupId)?.groupId ?? `ota-${code.replace(/[^a-z0-9]/gi, '-')}`;
    await Booking.updateMany({ _id: { $in: rooms.filter((r) => !r.groupId).map((r) => r._id) } } as any, { $set: { groupId } });
    return rooms.length;
}
