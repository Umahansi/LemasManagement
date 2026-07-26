// Collapses bookings that share a groupId (one guest booking multiple units
// of the same property for the same dates - see BookingFormPage's "multiple
// units" flow) into a single display row, so a management list shows one
// reservation as one row instead of one row per unit. The first booking in
// each group is used as the representative row; groupBookingIds carries
// every real booking id in that group, so a "delete this row" action can
// remove all of them together instead of only the one shown.
export type GroupedForDisplay<T> = T & { groupBookingIds?: string[] };

export function groupBookingsForDisplay<T extends { _id: string; groupId?: string }>(
    bookings: T[]
): GroupedForDisplay<T>[] {
    const seenGroups = new Set<string>();
    const result: GroupedForDisplay<T>[] = [];

    for (const booking of bookings) {
        if (booking.groupId) {
            if (seenGroups.has(booking.groupId)) continue;
            seenGroups.add(booking.groupId);
            const members = bookings.filter((b) => b.groupId === booking.groupId);
            result.push({ ...booking, groupBookingIds: members.map((b) => b._id) });
        } else {
            result.push(booking);
        }
    }

    return result;
}
