import mongoose from 'mongoose';

const property = new mongoose.Schema({
    title:{type:String, required: true},
    location: {type:String, required:true},
    // Legacy - the new creation form no longer collects this, price now
    // lives per-unit. Still honored for properties created before that
    // change (see unitsSummary's price fallback in propertyRoute.ts).
    description:{type:String},
    rating: { type: Number, default: 0 },
    type :{type:String},
    price:{type:Number},
    units:{type:Number, required:true},
    status:{type: String, default: 'Available'},
    icalUrl: { type: String },
    images: [{ type: String }],
    // Cloudinary secure_url - just the URL, the image itself is hosted on
    // Cloudinary (see cloudinary.ts), not stored in this document.
    coverImage: { type: String },
    // CSS object-position value ("50% 30%", "center", etc.) - which part of
    // the cover image stays visible when it's cropped to fill the hero box.
    // Set by clicking the image in the overview page's hero (admin only).
    coverImagePosition: { type: String, default: 'center' },
    // When on, bookings for this property collect a meal plan (BB/HB/FB) -
    // the per-night supplement itself is entered per booking, not configured
    // here (different guests/rates can carry different supplement amounts).
    mealPlanEnabled: { type: Boolean, default: false },
})

const Property = mongoose.model('Property', property);
export default Property;