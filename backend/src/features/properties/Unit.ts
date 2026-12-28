import mongoose from "mongoose";

// Standard rates for one currency, filled into a new booking. RO/BB/HB/FB are
// the full room rate per night on that plan, meals included. The rest are per
// extra person per night.
const rateSet = new mongoose.Schema({
    RO: { type: Number }, BB: { type: Number }, HB: { type: Number }, FB: { type: Number },
    extraBed: { type: Number },
    extraBB: { type: Number }, extraHB: { type: Number }, extraFB: { type: Number },
}, { _id: false });

const unit = new mongoose.Schema({
    propertyId: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    // Free string, same fixed dropdown options as Property.type on the
    // frontend (no schema-level enum, matching how Property.type works).
    // Set once at creation only - PUT /units/:id doesn't accept it (no
    // unit-editing UI exists yet).
    type: { type: String },
    status: { type: String, default: "Active" },
    capacity: { type: Number },
    // The LKR room-only rate. Kept equal to rateCard.LKR.RO when that is set.
    pricePerNight: { type: Number },
    rateCard: { LKR: { type: rateSet }, USD: { type: rateSet } },
    // This unit's own Booking.com iCal feed URL - lets sync assign reservations
    // to the exact unit instead of guessing via findAvailableUnit. Optional so
    // properties without per-room listings keep using the property-level
    // Property.icalUrl fallback (see jobs/icalSync.ts).
    icalUrl: { type: String },
});

unit.index({ propertyId: 1, name: 1 }, { unique: true });

const Unit = mongoose.model("Unit", unit);

export default Unit;
