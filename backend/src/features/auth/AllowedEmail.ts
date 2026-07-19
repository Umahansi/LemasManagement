import mongoose from "mongoose";

const allowedEmail = new mongoose.Schema({
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    role: { type: String, enum: ["admin", "staff"], required: true, default: "staff" },
    // Email of the admin who added this entry - unset for the ones seeded
    // from ALLOWED_EMAILS at startup, see seedAllowedEmails.ts.
    addedBy: { type: String },
    createdAt: { type: Date, default: Date.now },
});

const AllowedEmail = mongoose.model("AllowedEmail", allowedEmail);

export default AllowedEmail;
