import mongoose from "mongoose";
import { roundToDay } from '../channels/calendarDays';
import Booking from "../bookings/Booking";
import Unit from "./Unit";

export type DateRange = { start: Date; end: Date };

function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
    return aStart < bEnd && bStart < aEnd;
}

/**
 * True if no *other*, non-cancelled booking on this exact unit overlaps the
 * given date range. Used for the hard-block check when creating a manual
 * booking, and by findAvailableUnit/the availability-checker endpoint below -
 * a cancelled booking shouldn't keep blocking a unit that's actually free.
 */
export async function isUnitAvailable(
    unitId: string | mongoose.Types.ObjectId,
    checkIn: Date,
    checkOut: Date,
    excludeBookingId?: string
): Promise<boolean> {
    const query: Record<string, unknown> = {
        unitId,
        status: { $not: /^cancelled$/i },
        checkIn: { $lt: checkOut },
        checkOut: { $gt: checkIn },
    };
    if (excludeBookingId) {
        query._id = { $ne: excludeBookingId };
    }
    const conflict = await Booking.findOne(query);
    return !conflict;
}

/**
 * Returns the first Active unit for the property with no overlapping
 * booking, or null if every unit is taken. Used by the inbound Booking.com
 * sync, which never tells us which physical unit it sold - we just need to
 * attach the new reservation to whichever unit is actually free.
 */
export async function findAvailableUnit(
    propertyId: string | mongoose.Types.ObjectId,
    checkIn: Date,
    checkOut: Date
) {
    const units = await Unit.find({ propertyId, status: "Active" });
    for (const unit of units) {
        if (await isUnitAvailable(unit._id, checkIn, checkOut)) {
            return unit;
        }
    }
    return null;
}

/**
 * Walks each day in [rangeStart, rangeEnd) and counts bookings overlapping
 * that day across ALL sources, regardless of whether unitId is set (so
 * legacy bookings created before units existed still count toward occupied
 * capacity even though we don't know which unit they're in). A day is fully
 * occupied once that count reaches the property's total Active unit count.
 * Consecutive fully-occupied days are coalesced into single ranges - this is
 * what the outbound iCal export needs instead of "any booking closes
 * everything," so a property with N units only closes for Booking.com once
 * all N are actually taken.
 *
 * A fully-occupied day is only exported if at least one of the occupying
 * bookings did NOT come from Booking.com itself. If every occupying booking
 * is source: 'booking.com', Booking.com already knows those dates are
 * taken - exporting them back would just create a second, redundant
 * "imported" block sitting on top of its own reservation on the same dates.
 */
// Whether a booking came from the site the export feed is for. Booking.com
// (the default, and the feed it already imports) keeps its original exact
// match; per-channel feeds compare case-insensitively so a booking typed in
// by staff as "Expedia" also counts as Expedia's own.
const isFromChannel = (source: string | null | undefined, channel: string) =>
    channel === 'booking.com' ? source === 'booking.com' : (source ?? '').toLowerCase() === channel;

export async function getFullyOccupiedDateRanges(
    propertyId: string | mongoose.Types.ObjectId,
    rangeStart: Date,
    rangeEnd: Date,
    // The site this feed is pasted into - its own reservations aren't sent back to it.
    forChannel: string = 'booking.com'
): Promise<DateRange[]> {
    const totalUnits = await Unit.countDocuments({ propertyId, status: "Active" });
    if (totalUnits === 0) return [];

    const bookings = await Booking.find({
        propertyId,
        // Cancelled bookings are kept for the record but don't hold the room.
        status: { $not: /^cancelled$/i },
        checkIn: { $lt: rangeEnd },
        checkOut: { $gt: rangeStart },
    });

    const dayMs = 24 * 60 * 60 * 1000;
    const ranges: DateRange[] = [];
    let currentRangeStart: Date | null = null;

    for (let t = rangeStart.getTime(); t < rangeEnd.getTime(); t += dayMs) {
        const dayStart = new Date(t);
        const dayEnd = new Date(t + dayMs);
        // Calendar days, not raw times - a booking stored at 18:30 UTC (saved
        // on Sri Lanka time) must not spill into the neighbouring day.
        const occupyingBookings = bookings.filter((b) =>
            overlaps(roundToDay(b.checkIn), roundToDay(b.checkOut), dayStart, dayEnd)
        );

        const isFullyOccupied = occupyingBookings.length >= totalUnits
            && occupyingBookings.some((b) => !isFromChannel(b.source, forChannel));

        if (isFullyOccupied && currentRangeStart === null) {
            currentRangeStart = dayStart;
        } else if (!isFullyOccupied && currentRangeStart !== null) {
            ranges.push({ start: currentRangeStart, end: dayStart });
            currentRangeStart = null;
        }
    }

    if (currentRangeStart !== null) {
        ranges.push({ start: currentRangeStart, end: rangeEnd });
    }

    return ranges;
}

/**
 * A single unit's own occupied ranges within [rangeStart, rangeEnd) - just the
 * union of that unit's own bookings, clamped to the window. Unlike
 * getFullyOccupiedDateRanges there's no "N units all taken" threshold to walk
 * day-by-day for - one unit's occupancy is exactly its own booking intervals,
 * so overlapping/adjacent (touching) ones are merged directly instead.
 *
 * Excludes source: 'booking.com' bookings - this feed is pasted back into
 * Booking.com's own Extranet sync, so reflecting one of its own reservations
 * back at it would just show up there as a second, redundant block on dates
 * it already has a real reservation for. Only bookings taken through other
 * channels (Manual/Airbnb/Walk-in) are genuinely new information for it.
 */
export async function getUnitOccupiedDateRanges(
    unitId: string | mongoose.Types.ObjectId,
    rangeStart: Date,
    rangeEnd: Date,
    forChannel: string = 'booking.com'
): Promise<DateRange[]> {
    const bookings = await Booking.find({
        unitId,
        status: { $not: /^cancelled$/i },
        source: forChannel === 'booking.com'
            ? { $ne: 'booking.com' }
            : { $not: new RegExp(`^${forChannel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
        checkIn: { $lt: rangeEnd },
        checkOut: { $gt: rangeStart },
    }).sort({ checkIn: 1 });

    const ranges: DateRange[] = [];
    for (const booking of bookings) {
        const start = booking.checkIn < rangeStart ? rangeStart : booking.checkIn;
        const end = booking.checkOut > rangeEnd ? rangeEnd : booking.checkOut;
        const last = ranges[ranges.length - 1];
        if (last && start <= last.end) {
            if (end > last.end) last.end = end;
        } else {
            ranges.push({ start, end });
        }
    }

    return ranges;
}
