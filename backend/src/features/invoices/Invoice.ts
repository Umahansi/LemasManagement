import mongoose from "mongoose";

// A record of every invoice/proforma PDF actually generated, kept even if
// the booking or its template is edited afterward - fileData stores the
// exact bytes that were generated at the time (same "store the upload in
// Mongo, not on disk" approach as InvoiceTemplate.fileData, since the
// server's filesystem is ephemeral on redeploy).
const invoice = new mongoose.Schema(
    {
        bookingId: { type: mongoose.Schema.Types.ObjectId, required: true, ref: "Booking" },
        propertyId: { type: mongoose.Schema.Types.ObjectId, required: true },
        kind: { type: String, required: true, enum: ["invoice", "proforma"] },
        currency: { type: String, required: true },
        fileName: { type: String, required: true },
        fileData: { type: Buffer, required: true },
        guestName: { type: String, required: true },
        checkIn: { type: Date },
        checkOut: { type: Date },
        subtotal: { type: Number },
        // Email of the staff member who generated it, from the JWT - not a
        // User ref, so this stays meaningful even if that account is later
        // removed from the allowlist (see adminRoute.ts).
        generatedBy: { type: String },
    },
    { timestamps: true }
);

invoice.index({ bookingId: 1, createdAt: -1 });

const Invoice = mongoose.model("Invoice", invoice);

export default Invoice;
