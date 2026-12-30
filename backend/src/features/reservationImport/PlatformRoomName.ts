import mongoose from 'mongoose';

// What a platform calls a room type, and which Lemas room type that is.
// Booking.com's "Double Room with Lake View" is Victoria Hideout's "Deluxe
// Room": asked once on the first import, remembered for every one after.

const platformRoomName = new mongoose.Schema({
    propertyId: { type: mongoose.Schema.Types.ObjectId, required: true },
    source: { type: String, required: true },          // 'booking.com', 'agoda', ...
    name: { type: String, required: true },            // as the platform prints it
    unitType: { type: String, required: true },        // Unit.type in Lemas
}, { timestamps: true });

platformRoomName.index({ propertyId: 1, source: 1, name: 1 }, { unique: true });

const PlatformRoomName = mongoose.model('PlatformRoomName', platformRoomName);

export default PlatformRoomName;
