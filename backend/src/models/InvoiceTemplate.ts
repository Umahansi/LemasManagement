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
        fields: [
            {
                key: { type: String, required: true },
                x: { type: Number, required: true },
                y: { type: Number, required: true },
                width: { type: Number, required: true },
                height: { type: Number, required: true },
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
