"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = __importDefault(require("mongoose"));
const property = new mongoose_1.default.Schema({
    title: { type: String, required: true },
    location: { type: String, required: true },
    description: { type: String, required: true },
    rating: { type: Number, default: 0 },
    type: { type: String },
    price: { type: Number, required: true },
    units: { type: Number, required: true },
    status: { type: String, required: true },
    icalUrl: { type: String },
    images: [{ type: String }]
});
const Property = mongoose_1.default.model('Property', property);
exports.default = Property;
//# sourceMappingURL=property.js.map