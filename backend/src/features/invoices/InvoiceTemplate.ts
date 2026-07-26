import mongoose from "mongoose";

const invoiceTemplate = new mongoose.Schema(
    {
        propertyId: { type: mongoose.Schema.Types.ObjectId, required: true },
        kind: { type: String, required: true, enum: ["invoice", "proforma"] },
        currency: { type: String, required: true, enum: ["LKR", "USD"] },
        fileName: { type: String, required: true },
        // Stored in Mongo, not on disk - the server's local filesystem is
        // ephemeral (wiped on every redeploy), so anything uploaded through
        // the app has to live in the database to survive.
        fileData: { type: Buffer, required: true },
        pageWidth: { type: Number, required: true },
        pageHeight: { type: Number, required: true },
        // Vertical distance between repeated rows in a combined multi-unit
        // invoice - only meaningful once at least one field below is marked
        // isRepeating; ignored otherwise.
        rowHeight: { type: Number },
        fields: [
            {
                key: { type: String, required: true },
                x: { type: Number, required: true },
                y: { type: Number, required: true },
                width: { type: Number, required: true },
                height: { type: Number, required: true },
                // True for a field that repeats once per booked unit (room
                // type, rate, nights, row total) on a combined invoice,
                // rather than drawing once for the whole document.
                isRepeating: { type: Boolean, default: false },
            },
        ],
    },
    { timestamps: true }
);

// Uploading again for the same property/kind/currency replaces the existing
// template (upsert), rather than accumulating duplicates.
invoiceTemplate.index({ propertyId: 1, kind: 1, currency: 1 }, { unique: true });

const InvoiceTemplate = mongoose.model("InvoiceTemplate", invoiceTemplate);

export default InvoiceTemplate;
