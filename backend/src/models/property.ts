import mongoose from 'mongoose';

const property = new mongoose.Schema({
    title:{type:String, required: true},
    location: {type:String, required:true},
    type :{type:String},
    price:{type:Number, required:true},
    units:{type:Number, required:true},
    status:{type: String, required:true}
})

const Property = mongoose.model('Property', property);
export default Property;