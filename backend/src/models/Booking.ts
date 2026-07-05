import mongoose from "mongoose";

const booking = new mongoose.Schema({
    propertyId :{type:mongoose.Schema.Types.ObjectId, required:true},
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
})

const Booking = mongoose.model('Booking',booking);

export default Booking;