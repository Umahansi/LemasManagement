/**
 * Rows that say Cancelled although no guest cancelled anything. They stay in
 * the database (Nestiz needs their ids to release the room) but are never
 * listed as cancellations.
 *
 *  - A platform reservation staff typed in, then deleted here. Deleting it in
 *    Lemas doesn't cancel it on Booking.com, Agoda and so on. Unless staff said
 *    it was cancelled there too (platformCancelled): then it is a real one.
 *  - A copy the sync made of a booking that had been deleted in Lemas. Nestiz
 *    sends our own booking id back as its reference, so a reference that looks
 *    like one of our ids but isn't the row's own marks such a copy.
 */
const PLATFORM = /^(booking(\.?com)?|airbnb|expedia(\.com)?|agoda(\.com)?)$/i;
const OUR_ID = /^[0-9a-f]{24}$/i;
const CANCELLED = /^cancel/i;

type Row = { source?: string | null; createdBy?: string | null; icalUid?: string | null };

/** A platform reservation keyed in by staff rather than synced. */
export const isTypedPlatformBooking = (b: Row): boolean =>
    PLATFORM.test(String(b.source ?? '').trim()) && Boolean(b.createdBy) && !b.icalUid;

/** Mongo condition leaving out every row described above. */
export const REAL_CANCELLATIONS_ONLY = {
    $nor: [
        { status: CANCELLED, source: PLATFORM, createdBy: { $nin: [null, ''] }, icalUid: { $in: [null, ''] }, platformCancelled: { $ne: true } },
        {
            status: CANCELLED,
            createdBy: { $in: [null, ''] },
            otaReservationCode: OUR_ID,
            $expr: { $ne: ['$otaReservationCode', { $toString: '$_id' }] },
        },
    ],
};
