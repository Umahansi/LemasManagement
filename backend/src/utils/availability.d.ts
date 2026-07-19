import mongoose from "mongoose";
export type DateRange = {
    start: Date;
    end: Date;
};
/**
 * True if no *other*, non-cancelled booking on this exact unit overlaps the
 * given date range. Used for the hard-block check when creating a manual
 * booking, and by findAvailableUnit/the availability-checker endpoint below -
 * a cancelled booking shouldn't keep blocking a unit that's actually free.
 */
export declare function isUnitAvailable(unitId: string | mongoose.Types.ObjectId, checkIn: Date, checkOut: Date, excludeBookingId?: string): Promise<boolean>;
/**
 * Returns the first Active unit for the property with no overlapping
 * booking, or null if every unit is taken. Used by the inbound Booking.com
 * sync, which never tells us which physical unit it sold - we just need to
 * attach the new reservation to whichever unit is actually free.
 */
export declare function findAvailableUnit(propertyId: string | mongoose.Types.ObjectId, checkIn: Date, checkOut: Date): Promise<(mongoose.Document<unknown, {}, {
    propertyId: mongoose.Types.ObjectId;
    name: string;
    status: string;
    type?: string | null;
    pricePerNight?: number | null;
    icalUrl?: string | null;
    capacity?: number | null;
}, {
    id: string;
}, mongoose.DefaultSchemaOptions> & Omit<{
    propertyId: mongoose.Types.ObjectId;
    name: string;
    status: string;
    type?: string | null;
    pricePerNight?: number | null;
    icalUrl?: string | null;
    capacity?: number | null;
} & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, "id"> & {
    id: string;
}) | null>;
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
export declare function getFullyOccupiedDateRanges(propertyId: string | mongoose.Types.ObjectId, rangeStart: Date, rangeEnd: Date): Promise<DateRange[]>;
/**
 * A single unit's own occupied ranges within [rangeStart, rangeEnd) - just the
 * union of that unit's own bookings, clamped to the window. Unlike
 * getFullyOccupiedDateRanges there's no "N units all taken" threshold to walk
 * day-by-day for - one unit's occupancy is exactly its own booking intervals,
 * so overlapping/adjacent (touching) ones are merged directly instead.
 */
export declare function getUnitOccupiedDateRanges(unitId: string | mongoose.Types.ObjectId, rangeStart: Date, rangeEnd: Date): Promise<DateRange[]>;
//# sourceMappingURL=availability.d.ts.map