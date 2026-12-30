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

// See extraPerson.ts. Rates are per person per night.
const extraPerson = new mongoose.Schema({
    count : {type:Number, default:0},
    bedRate : {type:Number, default:0},
    otherRate : {type:Number, default:0},
    mealRates : {
        BB : {type:Number, default:0},
        HB : {type:Number, default:0},
        FB : {type:Number, default:0},
    },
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
    // The rate for one night. The booking form saves it with meals already
    // included (HB 140, not 100 + 40) and a zero supplement; bookings made
    // before that hold the room rate here and the meals in the supplement.
    // Either way, one night = pricePerNight + that night's supplement.
    pricePerNight : {type:Number},
    // Already part of totalPrice.
    extraPerson : {type:extraPerson, default:undefined},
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
    // Set on the rooms a platform booking blocks without being in them: a
    // villa sold whole on Booking.com is one reservation, but it takes all
    // four bedrooms in Lemas. Points at the booking that really holds the
    // guest; these follow its dates and are cancelled with it
    // (nestizWholeUnit.ts). Carry no price.
    wholeUnitOf : {type:mongoose.Schema.Types.ObjectId, index:true},
    // Email of the staff member who created this booking, from the JWT - not
    // a User ref, so this stays meaningful even if that account is later
    // removed from the allowlist (see adminRoute.ts). Set once at creation,
    // never touched by an edit - it records who *made* the booking, not who
    // last changed it. Unset for bookings created before this field existed
    // and for anything synced in from iCal (no staff member involved).
    createdBy : {type:String},

    // ---- Nestiz channel manager -----------------------------------------
    // Nothing writes these yet (Phase 1 adds the fields only); Phase 2 fills
    // them from the webhook, the poller and the outbox.
    //
    // Set on both directions: on a reservation that arrived FROM an OTA
    // through Nestiz, and on a direct booking Lemas pushed UP to it. That
    // dual use is deliberate - it is what stops the echo. A direct booking we
    // created comes back to us through the webhook and the poller as
    // platform "direct", and matching on this id (or on otaReservationCode,
    // which carries our own _id back as Nestiz's reference) is how it is
    // recognised as our own and treated as an update instead of being
    // imported a second time.
    nestizBookingId : {type:String},
    // Which Nestiz listing this booking sits on there. A Nestiz booking
    // belongs to one listing and cannot be moved between them, so comparing
    // this against the booking's current room type is how a room-TYPE change
    // (cancel there, create anew) is told apart from a move to another unit of
    // the SAME type, which Nestiz cannot see and must not be sent.
    nestizListingId : {type:String},
    // A stay longer than 90 nights cannot be one Nestiz booking - the API
    // refuses it - so it goes up as consecutive pieces and every piece's id
    // is kept here. nestizBookingId holds the first of them, so a reader that
    // knows nothing about splitting still finds a real id. Changing or
    // cancelling the stay has to act on all of them.
    nestizBookingIds : {type:[String], default: undefined},
    // Set when this booking is held in Nestiz as closed calendar nights
    // rather than as a booking - a long maintenance or owner block, where
    // there is no guest and inventing one to satisfy the booking endpoint
    // would be worse than saying plainly that the room cannot be sold.
    nestizClosedNights : {type:Boolean},
    // Nestiz's version counter: starts at 1 and rises by 1 per change. Apply
    // an incoming version only when its revision is strictly HIGHER than this
    // - webhook deliveries can arrive out of order, and a redelivery that
    // lands after a newer change would otherwise write stale dates back.
    nestizRevision : {type:Number},
    // The platform's own reservation code. Survives a hotel room-type change,
    // which Nestiz models as "cancel the old booking, create a new one with a
    // new id" - both halves share this code, so it is the only way to tie
    // them together. Also where our `reference` comes back to us.
    otaReservationCode : {type:String},
    // Soft cancel. Phase 2 converts DELETE /api/bookings/:id into setting
    // status "cancelled" plus this timestamp, because hard-deleting a row
    // that holds a nestizBookingId loses the only handle for releasing those
    // nights upstream - the room would stay closed on every OTA forever.
    cancelledAt : {type:Date},
    // Staff said a platform booking they had typed in was really cancelled on
    // the platform. Without it, such a row is treated as a removed entry and
    // left out of the cancelled list - see notCancelled.ts.
    platformCancelled : {type:Boolean},
    // An OTA reservation that arrived when no physical room of its type was
    // free. The booking is saved anyway and flagged here rather than dropped:
    // a dropped booking is a guest turning up to no room, while a flagged
    // overbooking is a problem staff can still solve.
    needsAttention : {type:Boolean},
    attentionReason : {type:String},
    // A hotel room-type change is modelled by Nestiz as "cancel the old
    // booking, create a new one with a new id" - both halves carry the same
    // otaReservationCode. This points the replacement back at what it
    // replaced, so the pair is still legible after the fact.
    replacesBookingId : {type:mongoose.Schema.Types.ObjectId},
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

// One Lemas booking per Nestiz booking, globally rather than per property -
// Nestiz ids are unique across the account, and a redelivered webhook racing
// the poller must collide here rather than create a twin. Partial for the
// same reason as the icalUid index above: without it every booking that has
// never been near Nestiz would index a null and collide with all the others.
booking.index(
    { nestizBookingId: 1 },
    { unique: true, partialFilterExpression: { nestizBookingId: { $type: 'string' } } }
)
// Not unique: a hotel room-type change produces two bookings sharing one
// code (the cancelled original and its replacement).
booking.index({ otaReservationCode: 1 })

const Booking = mongoose.model('Booking',booking);

export default Booking;