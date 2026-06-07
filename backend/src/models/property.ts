import mongoose from 'mongoose';

const property = new mongoose.Schema({
    title:{type:String, required: true},
    location: {type:String, required:true},
    description:{type:String,required:true},
    rating: { type: Number, default: 0 },
    type :{type:String},
    price:{type:Number, required:true},
    units:{type:Number, required:true},
    status:{type: String, required:true},
    icalUrl: { type: String },
    images: [{ type: String }]
})

const Property = mongoose.model('Property', property);
export default Property;