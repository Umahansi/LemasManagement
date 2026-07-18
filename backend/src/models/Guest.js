"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = __importDefault(require("mongoose"));
const guest = new mongoose_1.default.Schema({
    bookingId: { type: mongoose_1.default.Schema.Types.ObjectId, ref: 'Booking', required: true },
    propertyId: { type: mongoose_1.default.Schema.Types.ObjectId, ref: 'Property', required: true },
    guestName: { type: String, required: true },
    country: { type: String },
    email: { type: String },
    phoneNumber: { type: String },
    checkIn: { type: Date, required: true },
    checkOut: { type: Date, required: true },
});
const Guest = mongoose_1.default.model('Guest', guest);
exports.default = Guest;
//# sourceMappingURL=Guest.js.map