import mongoose from "mongoose";
import Booking from "../models/Booking";
import Unit from "../models/Unit";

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
        status: { $ne: 'Cancelled' },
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
 */
export async function getFullyOccupiedDateRanges(
    propertyId: string | mongoose.Types.ObjectId,
    rangeStart: Date,
    rangeEnd: Date
): Promise<DateRange[]> {
    const totalUnits = await Unit.countDocuments({ propertyId, status: "Active" });
    if (totalUnits === 0) return [];

    const bookings = await Booking.find({
        propertyId,
        checkIn: { $lt: rangeEnd },
        checkOut: { $gt: rangeStart },
    });

    const dayMs = 24 * 60 * 60 * 1000;
    const ranges: DateRange[] = [];
    let currentRangeStart: Date | null = null;

    for (let t = rangeStart.getTime(); t < rangeEnd.getTime(); t += dayMs) {
        const dayStart = new Date(t);
        const dayEnd = new Date(t + dayMs);
        const occupiedCount = bookings.filter((b) =>
            overlaps(b.checkIn, b.checkOut, dayStart, dayEnd)
        ).length;

        const isFullyOccupied = occupiedCount >= totalUnits;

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
 */
export async function getUnitOccupiedDateRanges(
    unitId: string | mongoose.Types.ObjectId,
    rangeStart: Date,
    rangeEnd: Date
): Promise<DateRange[]> {
    const bookings = await Booking.find({
        unitId,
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
