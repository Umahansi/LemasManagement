import mongoose from 'mongoose';

// The holds Lemas keeps in Nestiz for a room type sold whole (soldWhole).
//
// Not tied to any one booking. The villa has to stay closed on the platforms
// for every night ANY of its rooms is taken, and two direct bookings can
// overlap, so one hold per booking would be refused the moment a second room
// of the villa was booked (the listing has a single unit). Instead the nights
// in use are worked out from all the bookings together and one hold is kept
// per run of consecutive nights - see nestizWholeUnit.ts.
//
// A row is written BEFORE the create is sent, carrying the idempotency key, so
// a create whose answer was lost is replayed with the same key on the next run
// rather than made a second time.

const nestizOccupancyHold = new mongoose.Schema({
    propertyId: { type: mongoose.Schema.Types.ObjectId, required: true },
    roomTypeId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    listingId: { type: String, required: true },
    // Nestiz's dates: arrival is the first night, departure the morning after
    // the last.
    arrival: { type: String, required: true },
    departure: { type: String, required: true },
    idempotencyKey: { type: String, required: true },
    // Empty until Nestiz has answered the create.
    nestizBookingId: { type: String },
}, { timestamps: true });

const NestizOccupancyHold = mongoose.model('NestizOccupancyHold', nestizOccupancyHold);

export default NestizOccupancyHold;
