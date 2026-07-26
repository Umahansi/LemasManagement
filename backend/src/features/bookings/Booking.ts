import mongoose from "mongoose";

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
    currency : {type:String},
    totalPrice : {type:Number},
    advancePayment : {type:Number},
    advancePaymentDate : {type:Date},
    notes : {type:String},
    source : {type:String},
    status : {type:String},
    icalUid : {type:String},
    // Shared across every booking created together for one guest booking
    // multiple units of the same property in a single reservation (see
    // POST /api/bookings/group) - unset for every ordinary single-unit
    // booking, including all pre-existing ones.
    groupId : {type:String, index:true},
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