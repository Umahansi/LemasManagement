"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.isUnitAvailable = isUnitAvailable;
exports.findAvailableUnit = findAvailableUnit;
exports.getFullyOccupiedDateRanges = getFullyOccupiedDateRanges;
exports.getUnitOccupiedDateRanges = getUnitOccupiedDateRanges;
const Booking_1 = __importDefault(require("../models/Booking"));
const Unit_1 = __importDefault(require("../models/Unit"));
function overlaps(aStart, aEnd, bStart, bEnd) {
    return aStart < bEnd && bStart < aEnd;
}
/**
 * True if no *other*, non-cancelled booking on this exact unit overlaps the
 * given date range. Used for the hard-block check when creating a manual
 * booking, and by findAvailableUnit/the availability-checker endpoint below -
 * a cancelled booking shouldn't keep blocking a unit that's actually free.
 */
function isUnitAvailable(unitId, checkIn, checkOut, excludeBookingId) {
    return __awaiter(this, void 0, void 0, function* () {
        const query = {
            unitId,
            status: { $ne: 'Cancelled' },
            checkIn: { $lt: checkOut },
            checkOut: { $gt: checkIn },
        };
        if (excludeBookingId) {
            query._id = { $ne: excludeBookingId };
        }
        const conflict = yield Booking_1.default.findOne(query);
        return !conflict;
    });
}
/**
 * Returns the first Active unit for the property with no overlapping
 * booking, or null if every unit is taken. Used by the inbound Booking.com
 * sync, which never tells us which physical unit it sold - we just need to
 * attach the new reservation to whichever unit is actually free.
 */
function findAvailableUnit(propertyId, checkIn, checkOut) {
    return __awaiter(this, void 0, void 0, function* () {
        const units = yield Unit_1.default.find({ propertyId, status: "Active" });
        for (const unit of units) {
            if (yield isUnitAvailable(unit._id, checkIn, checkOut)) {
                return unit;
            }
        }
        return null;
    });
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
function getFullyOccupiedDateRanges(propertyId, rangeStart, rangeEnd) {
    return __awaiter(this, void 0, void 0, function* () {
        const totalUnits = yield Unit_1.default.countDocuments({ propertyId, status: "Active" });
        if (totalUnits === 0)
            return [];
        const bookings = yield Booking_1.default.find({
            propertyId,
            checkIn: { $lt: rangeEnd },
            checkOut: { $gt: rangeStart },
        });
        const dayMs = 24 * 60 * 60 * 1000;
        const ranges = [];
        let currentRangeStart = null;
        for (let t = rangeStart.getTime(); t < rangeEnd.getTime(); t += dayMs) {
            const dayStart = new Date(t);
            const dayEnd = new Date(t + dayMs);
            const occupiedCount = bookings.filter((b) => overlaps(b.checkIn, b.checkOut, dayStart, dayEnd)).length;
            const isFullyOccupied = occupiedCount >= totalUnits;
            if (isFullyOccupied && currentRangeStart === null) {
                currentRangeStart = dayStart;
            }
            else if (!isFullyOccupied && currentRangeStart !== null) {
                ranges.push({ start: currentRangeStart, end: dayStart });
                currentRangeStart = null;
            }
        }
        if (currentRangeStart !== null) {
            ranges.push({ start: currentRangeStart, end: rangeEnd });
        }
        return ranges;
    });
}
/**
 * A single unit's own occupied ranges within [rangeStart, rangeEnd) - just the
 * union of that unit's own bookings, clamped to the window. Unlike
 * getFullyOccupiedDateRanges there's no "N units all taken" threshold to walk
 * day-by-day for - one unit's occupancy is exactly its own booking intervals,
 * so overlapping/adjacent (touching) ones are merged directly instead.
 */
function getUnitOccupiedDateRanges(unitId, rangeStart, rangeEnd) {
    return __awaiter(this, void 0, void 0, function* () {
        const bookings = yield Booking_1.default.find({
            unitId,
            checkIn: { $lt: rangeEnd },
            checkOut: { $gt: rangeStart },
        }).sort({ checkIn: 1 });
        const ranges = [];
        for (const booking of bookings) {
            const start = booking.checkIn < rangeStart ? rangeStart : booking.checkIn;
            const end = booking.checkOut > rangeEnd ? rangeEnd : booking.checkOut;
            const last = ranges[ranges.length - 1];
            if (last && start <= last.end) {
                if (end > last.end)
                    last.end = end;
            }
            else {
                ranges.push({ start, end });
            }
        }
        return ranges;
    });
}
//# sourceMappingURL=availability.js.map