export type ExportableBooking = {
    _id: unknown;
    checkIn: Date;
    checkOut: Date;
};
/**
 * Builds a plain-text iCal feed blocking each booking's date range, for a
 * property owner to paste into Booking.com's Extranet "Sync calendars" /
 * "Import calendar" feature so it closes those dates there too. Deliberately
 * generic (no guest name/contact details) since this URL is handed to a
 * third party. Callers must exclude bookings whose source is already
 * 'booking.com' - re-exporting Booking.com's own reservations back to itself
 * is redundant (it already has those dates blocked).
 */
export declare function buildIcsFeed(bookings: ExportableBooking[]): string;
//# sourceMappingURL=icalExport.d.ts.map