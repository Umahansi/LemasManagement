import mongoose from "mongoose";
import { CLIENT_MODULES, DEFAULT_CLIENT_MODULES } from "./clientModules";

const allowedEmail = new mongoose.Schema({
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    // 'owner' is a property owner whose property Lemas manages - an external
    // client, not a team member. They never reach the staff routers (see
    // requireStaff in auth.ts) and only ever see the properties listed below.
    role: { type: String, enum: ["admin", "staff", "owner"], required: true, default: "staff" },
    // Which properties an owner may see. The authority for that binding lives
    // here rather than on the account, so what someone can see is decided by
    // the admin inviting them and never by anything they send at signup.
    // Meaningless for admin/staff, who see every property.
    propertyIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Property" }],
    // Owners only - which sections of the client portal they can open.
    // Read live on every owner request (resolveOwnerScope), so a change here
    // applies immediately. Entries from before this field get the default.
    modules: { type: [{ type: String, enum: CLIENT_MODULES }], default: () => [...DEFAULT_CLIENT_MODULES] },
    // Single-use code proving whoever registers is the person actually
    // invited. Being on the allowlist alone isn't proof: nothing here
    // verifies control of the email address, so a guessable company address
    // ("info@...") could otherwise be claimed by someone else first. Only
    // required for owners - staff are internal and already known - though
    // the same reasoning would justify extending it to them.
    inviteCode: { type: String, default: null },
    inviteExpiresAt: { type: Date, default: null },
    inviteUsedAt: { type: Date, default: null },
    // Email of the admin who added this entry - unset for the ones seeded
    // from ALLOWED_EMAILS at startup, see seedAllowedEmails.ts.
    addedBy: { type: String },
    createdAt: { type: Date, default: Date.now },
});

const AllowedEmail = mongoose.model("AllowedEmail", allowedEmail);

export default AllowedEmail;
