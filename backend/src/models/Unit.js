"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = __importDefault(require("mongoose"));
const unit = new mongoose_1.default.Schema({
    propertyId: { type: mongoose_1.default.Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    // Free string, same fixed dropdown options as Property.type on the
    // frontend (no schema-level enum, matching how Property.type works).
    // Set once at creation only - PUT /units/:id doesn't accept it (no
    // unit-editing UI exists yet).
    type: { type: String },
    status: { type: String, default: "Active" },
    capacity: { type: Number },
    pricePerNight: { type: Number },
    // This unit's own Booking.com iCal feed URL - lets sync assign reservations
    // to the exact unit instead of guessing via findAvailableUnit. Optional so
    // properties without per-room listings keep using the property-level
    // Property.icalUrl fallback (see jobs/icalSync.ts).
    icalUrl: { type: String },
});
unit.index({ propertyId: 1, name: 1 }, { unique: true });
const Unit = mongoose_1.default.model("Unit", unit);
exports.default = Unit;
//# sourceMappingURL=Unit.js.map