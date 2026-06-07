import mongoose from "mongoose";

const booking = new mongoose.Schema({
    propertyId :{type:mongoose.Schema.Types.ObjectId, required:true},
    guestName : {type:String,required:true},
    checkIn :{type:Date , required:true},
    checkOut :{type:Date , required:true},
    source : {type:String},
    status : {type:String},
})

const Booking = mongoose.model('Booking',booking); 

export default Booking;