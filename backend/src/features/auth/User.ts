import mongoose from "mongoose";

const user = new mongoose.Schema({
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true },
    role: { type: String, enum: ["admin", "staff"], required: true },
    passwordHash: { type: String, required: true },
    avatar: { type: String },
    createdAt: { type: Date, default: Date.now },
});

const User = mongoose.model("User", user);

export default User;
