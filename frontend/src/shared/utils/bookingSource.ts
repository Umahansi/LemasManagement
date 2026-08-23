// Mirrors the source options offered on the booking form (BookingFormPage.tsx).
// Extracted here (previously duplicated inline in OverviewPage.tsx) so every
// page that groups bookings by source agrees on what counts as "Airbnb" etc.
export const BOOKING_SOURCES = ['Manual', 'Booking.com', 'Airbnb', 'Walk-in'];

/**
 * Case-insensitive match against BOOKING_SOURCES - the iCal sync always
 * writes source as lowercase 'booking.com' (see icalSync.ts), which never
 * equals the canonical 'Booking.com' label under a strict comparison.
 * Returns 'Other' for anything that doesn't match a known source.
 */
export function canonicalizeSource(raw: string | null | undefined): string {
    const canonical = BOOKING_SOURCES.find((s) => s.toLowerCase() === (raw ?? '').toLowerCase());
    return canonical ?? 'Other';
}
