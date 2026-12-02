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

    // ---- Nestiz channel manager -----------------------------------------
    // The gate for the whole integration. While this is false the property
    // behaves exactly as it always has: the iCal syncs and exports run for it
    // and nothing is pushed to Nestiz. Phase 2 turns it on for Lemas Holiday
    // Bungalow only; Leopard Eye and Victoria Hideout stay on iCal untouched.
    nestizEnabled: { type: Boolean, default: false },
    nestizPropertyId: { type: String },
    // Which world nestizPropertyId belongs to. Test and live are completely
    // separate - a live key cannot see a sandbox property - so an id is only
    // meaningful together with the mode that created it. When the key's mode
    // stops matching this, the property counts as NOT created and is made
    // again under the live key (see isUsableInMode in nestizRules.ts). That is
    // what stops a sandbox id from ever being used against real platforms.
    nestizMode: { type: String, enum: ['test', 'live'] },
    // What we sent as Nestiz's external_id, so a retried create can find the
    // property it already made instead of making a second one.
    nestizExternalId: { type: String },
    // Nestiz's own property types - Lemas's `type` above ("Bungalow",
    // "Cabana", "Villa") does not map onto them mechanically and is not a
    // substitute: Victoria Hideout is typed "Villa" here but is an 8-room
    // hotel there. Immutable once the Nestiz property exists.
    nestizType: { type: String, enum: ['hotel', 'guest_house', 'hostel', 'resort'] },
    // Always "USD": every OTA is priced in USD, and LKR is internal to Lemas.
    // Immutable in Nestiz once the property is created - getting it wrong
    // means deleting the property and its room types and starting again,
    // which is why creating a Nestiz property without it is refused rather
    // than defaulted. Unit.pricePerNight (LKR) is never sent to Nestiz and is
    // never converted; OTA rates are set explicitly as
    // NestizRoomType.otaRateUSD.
    nestizCurrency: { type: String, enum: ['USD'] },
})

const Property = mongoose.model('Property', property);
export default Property;