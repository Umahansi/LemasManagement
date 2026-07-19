"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = __importDefault(require("mongoose"));
const property = new mongoose_1.default.Schema({
    title: { type: String, required: true },
    location: { type: String, required: true },
    // Legacy - the new creation form no longer collects this, price now
    // lives per-unit. Still honored for properties created before that
    // change (see unitsSummary's price fallback in propertyRoute.ts).
    description: { type: String },
    rating: { type: Number, default: 0 },
    type: { type: String },
    price: { type: Number },
    units: { type: Number, required: true },
    status: { type: String, default: 'Available' },
    icalUrl: { type: String },
    images: [{ type: String }],
    // Cloudinary secure_url - just the URL, the image itself is hosted on
    // Cloudinary (see cloudinary.ts), not stored in this document.
    coverImage: { type: String },
    // CSS object-position value ("50% 30%", "center", etc.) - which part of
    // the cover image stays visible when it's cropped to fill the hero box.
    // Set by clicking the image in the overview page's hero (admin only).
    coverImagePosition: { type: String, default: 'center' },
});
const Property = mongoose_1.default.model('Property', property);
exports.default = Property;
//# sourceMappingURL=property.js.map