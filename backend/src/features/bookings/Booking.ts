import mongoose from "mongoose";
import { MEAL_TYPES } from "./mealPlan";

// One night of a stay whose meals differ night to night. Dated per night
// (the night slept, never the check-out date) rather than indexed, so a row
// stays readable on its own and a stay's dates can't silently renumber it.
const mealNight = new mongoose.Schema({
    date : {type:Date, required:true},
    mealType : {type:String, enum:MEAL_TYPES, required:true},
    supplement : {type:Number, default:0},
}, {_id:false})

const booking = new mongoose.Schema({
    propertyId :{type:mongoose.Schema.Types.ObjectId, required:true},
    // Which specific unit (e.g. "Cabana 1") this booking occupies. Optional at
    // the schema level - existing bookings created before units existed, and
    // any Booking.com-synced booking created when no unit was free, are left
    // unset rather than backfilled/guessed.
    unitId : {type:mongoose.Schema.Types.ObjectId, ref: 'Unit'},
    guestName : {type:String,required:true},
    guestEmail : {type:String},
    guestCountry : {type:String},
    guestPhone : {type:String},
    guests : {type:Number},
    checkIn :{type:Date , required:true},
    checkOut :{type:Date , required:true},
    pricePerNight : {type:Number},
    // Only meaningful when the property has mealPlanEnabled. Snapshotted at
    // booking time (not looked up from the property's current rate on read)
    // so a later change to the property's meal supplement rates doesn't
    // silently rewrite the price of a booking already made.
    mealType : {type:String, enum:MEAL_TYPES},
    mealSupplementPerNight : {type:Number, default:0},
    // Set only when the stay's meals vary night to night (night 1 HB, night
    // 2 FB, and so on) - one row per night, in stay order. Deliberately left
    // unset for the ordinary case of a single plan covering the whole stay,
    // which the two fields above already describe between them: every
    // booking made before this field existed is in exactly that shape, so
    // "empty" has to keep meaning "one plan", not "unknown".
    //
    // Where it IS set it is the record of what was actually sold, and
    // mealType/mealSupplementPerNight hold the FIRST night's values so a
    // reader that knows nothing about this field still shows a real plan
    // instead of a blank. Such a reader will under-count the money, though:
    // don't price a stay as mealSupplementPerNight x nights when this is
    // present - sum the supplements here instead. resolveMealPlan in
    // mealPlan.ts is what keeps the three fields consistent on write.
    mealNights : {type:[mealNight], default:undefined},
    currency : {type:String},
    totalPrice : {type:Number},
    // Editable from the property's Income tab, independent of totalPrice -
    // that field holds what the booking was priced at when it was made,
    // while these hold what was actually received, which staff may need to
    // record after the fact (especially for Booking.com bookings: iCal sync
    // never provides a price at all, so both start unset and get filled in
    // manually). Kept as two separate fields rather than reusing
    // currency/totalPrice because a single booking can be paid partly in
    // each currency.
    amountLKR : {type:Number, default: null},
    amountUSD : {type:Number, default: null},
    advancePayment : {type:Number},
    advancePaymentDate : {type:Date},
    // Food & beverage sold to this reservation (restaurant/bar/room service),
    // in the booking's currency - recorded by staff from the booking page and
    // shown as an optional column in the bookings list/report.
    fnbSale : {type:Number, default:null},
    notes : {type:String},
    source : {type:String},
    status : {type:String},
    icalUid : {type:String},
    // Shared across every booking created together for one guest booking
    // multiple units of the same property in a single reservation (see
    // POST /api/bookings/group) - unset for every ordinary single-unit
    // booking, including all pre-existing ones.
    groupId : {type:String, index:true},
    // Email of the staff member who created this booking, from the JWT - not
    // a User ref, so this stays meaningful even if that account is later
    // removed from the allowlist (see adminRoute.ts). Set once at creation,
    // never touched by an edit - it records who *made* the booking, not who
    // last changed it. Unset for bookings created before this field existed
    // and for anything synced in from iCal (no staff member involved).
    createdBy : {type:String},
}, {
    // Adds createdAt/updatedAt automatically - only populated going forward,
    // bookings that already existed before this was added have neither.
    timestamps: true,
})

// Scoped per property so the same ical UID can't produce two local bookings,
// even if a sync run races or the source feed repeats an event. A partial
// (not sparse) filter is required here: propertyId is always present, and a
// sparse compound index only excludes a document when ALL indexed fields are
// missing - so sparse alone would still index every manual booking's missing
// icalUid as null and collide with any other manual booking for that property.
booking.index(
    { propertyId: 1, icalUid: 1 },
    { unique: true, partialFilterExpression: { icalUid: { $type: 'string' } } }
)

const Booking = mongoose.model('Booking',booking);

export default Booking;