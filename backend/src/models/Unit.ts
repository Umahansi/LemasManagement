import mongoose from "mongoose";

const unit = new mongoose.Schema({
    propertyId: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    status: { type: String, default: "Active" },
});

unit.index({ propertyId: 1, name: 1 }, { unique: true });

const Unit = mongoose.model("Unit", unit);

export default Unit;
