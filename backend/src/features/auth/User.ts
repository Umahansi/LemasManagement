import mongoose from "mongoose";

const user = new mongoose.Schema({
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true },
    role: { type: String, enum: ["admin", "staff", "owner"], required: true },
    // Copied from the AllowedEmail entry at registration and re-synced on
    // every login, same as role. Read live by resolveOwnerScope on each
    // request rather than trusted from the JWT, so granting or revoking a
    // property takes effect immediately instead of when the token expires.
    propertyIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Property" }],
    passwordHash: { type: String, required: true },
    avatar: { type: String },
    createdAt: { type: Date, default: Date.now },
});

const User = mongoose.model("User", user);

export default User;
