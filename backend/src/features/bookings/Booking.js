"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = __importDefault(require("mongoose"));
const booking = new mongoose_1.default.Schema({
    propertyId: { type: mongoose_1.default.Schema.Types.ObjectId, required: true },
    // Which specific unit (e.g. "Cabana 1") this booking occupies. Optional at
    // the schema level - existing bookings created before units existed, and
    // any Booking.com-synced booking created when no unit was free, are left
    // unset rather than backfilled/guessed.
    unitId: { type: mongoose_1.default.Schema.Types.ObjectId, ref: 'Unit' },
    guestName: { type: String, required: true },
    guestEmail: { type: String },
    guestCountry: { type: String },
    guestPhone: { type: String },
    guests: { type: Number },
    checkIn: { type: Date, required: true },
    checkOut: { type: Date, required: true },
    pricePerNight: { type: Number },
    currency: { type: String },
    totalPrice: { type: Number },
    advancePayment: { type: Number },
    advancePaymentDate: { type: Date },
    notes: { type: String },
    source: { type: String },
    status: { type: String },
    icalUid: { type: String },
});
// Scoped per property so the same ical UID can't produce two local bookings,
// even if a sync run races or the source feed repeats an event. A partial
// (not sparse) filter is required here: propertyId is always present, and a
// sparse compound index only excludes a document when ALL indexed fields are
// missing - so sparse alone would still index every manual booking's missing
// icalUid as null and collide with any other manual booking for that property.
booking.index({ propertyId: 1, icalUid: 1 }, { unique: true, partialFilterExpression: { icalUid: { $type: 'string' } } });
const Booking = mongoose_1.default.model('Booking', booking);
exports.default = Booking;
//# sourceMappingURL=Booking.js.map