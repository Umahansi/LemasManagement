import mongoose from "mongoose";

const guest = new mongoose.Schema({
    bookingId :{type:mongoose.Schema.Types.ObjectId, ref:'Booking', required:true},
    propertyId :{type:mongoose.Schema.Types.ObjectId, ref:'Property', required:true},
    guestName :{type:String, required:true},
    country :{type:String},
    email :{type:String},
    phoneNumber :{type:String},
    checkIn :{type:Date, required:true},
    checkOut :{type:Date, required:true},
})

const Guest = mongoose.model('Guest', guest);

export default Guest;