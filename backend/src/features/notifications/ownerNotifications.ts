import type { ClientModule } from "../auth/clientModules";
import type { PushPayload } from "./pushService";

/**
 * What a property owner may be told, and where tapping it takes them.
 *
 * Staff notifications and owner notifications are built separately on
 * purpose. They look alike - a property, a guest, two dates - but they answer
 * to different rules, and the cheap move of reusing one for the other is how
 * the wrong thing reaches the wrong person.
 *
 * Two rules, both of them the portal's rules rather than new ones:
 *
 * An owner is told nothing about a section they have not been given. The
 * portal already works this way (requireModule on every /api/owner route),
 * and a notification is a louder version of the same data - it arrives on a
 * phone whether or not anyone opens the app. An owner with only Finance has
 * no business being told a guest's name.
 *
 * And the link has to go somewhere they can actually open. Staff
 * notifications deep-link to /bookings/{id}/edit, which a client cannot use:
 * the row click is disabled for them and the form is staff-only. So the
 * owner's link lands on a list or a calendar they hold the module for,
 * rather than on a page that will turn them away.
 *
 * Everything here is pure, so what an owner would be sent can be checked
 * without a database, a push service or a phone.
 */

export type OwnerBookingEvent = {
    propertyId: string;
    propertyTitle: string;
    guestName: string;
    checkIn: Date;
    checkOut: Date;
    /** More than one room for one guest, shown as a count rather than N notifications. */
    units?: number;
};

const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * Where to send an owner who taps a notification about one property.
 *
 * Bookings first, because a notification about a booking is best answered by
 * the list that holds it; the calendar is the fallback for an owner who only
 * has that. An owner with neither is not notified at all - null, not a link
 * to a page that would refuse them.
 */
export function ownerLandingUrl(propertyId: string, modules: ClientModule[]): string | null {
    if (modules.includes("bookings")) return `/properties/${propertyId}/bookings`;
    if (modules.includes("calendar")) return `/properties/${propertyId}/calendar`;
    return null;
}

/** A booking arrived for this owner's property. */
export function ownerBookingArrived(event: OwnerBookingEvent, modules: ClientModule[]): PushPayload | null {
    const url = ownerLandingUrl(event.propertyId, modules);
    if (!url) return null;

    const rooms = event.units && event.units > 1 ? `${event.units} rooms, ` : "";
    return {
        title: event.propertyTitle,
        body: `New booking: ${event.guestName} — ${rooms}${day(event.checkIn)} to ${day(event.checkOut)}`,
        url,
    };
}

/** A booking for this owner's property was cancelled. */
export function ownerBookingCancelled(event: OwnerBookingEvent, modules: ClientModule[]): PushPayload | null {
    const url = ownerLandingUrl(event.propertyId, modules);
    if (!url) return null;

    return {
        title: event.propertyTitle,
        body: `Cancelled: ${event.guestName} — ${day(event.checkIn)} to ${day(event.checkOut)}`,
        url,
    };
}

/**
 * The calendar sync changed this owner's property.
 *
 * Deliberately vaguer than the staff version. Staff are told which site
 * moved - "Expedia: 2 new bookings" - because they are the ones who fix a
 * channel that misbehaves. An owner is told their calendar moved and how
 * much, which is what they asked to know; which plumbing carried it is not
 * their problem, and naming the platform invites questions aimed at the
 * wrong people.
 */
export function ownerSyncChanged(
    event: { propertyId: string; propertyTitle: string; created: number; cancelled: number },
    modules: ClientModule[]
): PushPayload | null {
    if (event.created === 0 && event.cancelled === 0) return null;
    // The calendar is the better landing page here: this is a change to the
    // shape of the month, not one booking to go and read.
    const url = modules.includes("calendar")
        ? `/properties/${event.propertyId}/calendar`
        : ownerLandingUrl(event.propertyId, modules);
    if (!url) return null;

    const parts: string[] = [];
    if (event.created > 0) parts.push(`${event.created} new booking${event.created === 1 ? "" : "s"}`);
    if (event.cancelled > 0) parts.push(`${event.cancelled} cancelled`);

    return {
        title: event.propertyTitle,
        body: `Calendar updated: ${parts.join(" · ")}`,
        url,
    };
}
