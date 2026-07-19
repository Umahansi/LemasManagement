"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const mongoose_1 = __importDefault(require("mongoose"));
const InvoiceTemplate_1 = __importDefault(require("../src/features/invoices/InvoiceTemplate"));
const LEMAS_ID = "6a2520b0a7c43095b82a988e";
const LEOPARD_EYE_ID = "6a25651d035c5e005f799516";
// Lemas Holiday Bungalow - invoice-lkr.pdf (the original, already-live template)
const lemasInvoiceFields = [
    { key: "guestName", x: 241.2, y: 649.8, width: 145, height: 13 },
    { key: "guestEmail", x: 241.5, y: 635.2, width: 170, height: 13 },
    { key: "reservationDate", x: 241.2, y: 610.7, width: 100, height: 13 },
    { key: "checkIn", x: 173.0, y: 509.6, width: 62, height: 12 },
    { key: "checkOut", x: 238.6, y: 509.6, width: 62, height: 12 },
    { key: "roomType", x: 66.4, y: 509.6, width: 105, height: 11 },
    { key: "nights", x: 304.3, y: 508.6, width: 71.8, height: 14 },
    { key: "pricePerNight", x: 380.6, y: 508.6, width: 85.3, height: 14 },
    { key: "tableTotal", x: 470.4, y: 508.6, width: 72.1, height: 14 },
    { key: "subTotal", x: 470.4, y: 456.0, width: 72.1, height: 14 },
    { key: "taxes", x: 470.4, y: 441.4, width: 72.1, height: 14 },
    { key: "other", x: 470.4, y: 428.9, width: 72.1, height: 14 },
    { key: "summaryTotal", x: 470.4, y: 416.0, width: 72.1, height: 14 },
    { key: "summaryPaid", x: 470.4, y: 402.5, width: 72.1, height: 14 },
    { key: "summaryDue", x: 470.4, y: 379.0, width: 72.1, height: 14 },
    { key: "advanceLine", x: 68.6, y: 417.0, width: 195, height: 13 },
    { key: "advanceAmount", x: 268, y: 416.0, width: 82, height: 14 },
    { key: "notes", x: 73.6, y: 428.0, width: 330, height: 9 },
];
// Leopard Eye Resort - invoice-lkr.pdf (new template, extra Meal Type field)
const leopardEyeInvoiceFields = [
    { key: "guestName", x: 241.2, y: 647.7, width: 145, height: 13 },
    { key: "guestEmail", x: 241.5, y: 628.7, width: 170, height: 13 },
    { key: "mealType", x: 241.2, y: 609.7, width: 100, height: 13 },
    { key: "pax", x: 241.2, y: 590.8, width: 60, height: 13 },
    { key: "reservationDate", x: 241.2, y: 571.8, width: 100, height: 13 },
    { key: "roomType", x: 55.9, y: 457.5, width: 79.8, height: 11 },
    { key: "checkIn", x: 132.2, y: 457.5, width: 70.4, height: 12 },
    { key: "checkOut", x: 201.1, y: 458.5, width: 67.1, height: 12 },
    { key: "nights", x: 268.7, y: 457.5, width: 69.6, height: 14 },
    { key: "mealType", x: 338.8, y: 457.5, width: 50.1, height: 14 },
    { key: "pricePerNight", x: 389.4, y: 457.5, width: 77.6, height: 14 },
    { key: "tableTotal", x: 467.4, y: 457.5, width: 82.4, height: 14 },
    { key: "subTotal", x: 467.4, y: 426.5, width: 82.4, height: 14 },
    { key: "taxes", x: 467.4, y: 412.8, width: 82.4, height: 14 },
    { key: "other", x: 467.4, y: 397.9, width: 82.4, height: 14 },
    { key: "summaryTotal", x: 467.4, y: 384.3, width: 82.4, height: 14 },
    { key: "summaryPaid", x: 467.4, y: 368.4, width: 82.4, height: 14 },
    { key: "summaryDue", x: 467.4, y: 336.7, width: 82.4, height: 14 },
    { key: "advanceLine", x: 65.2, y: 382.1, width: 200, height: 13 },
    { key: "advanceAmount", x: 265, y: 381.1, width: 81.6, height: 14 },
    { key: "notes", x: 63.6, y: 395, width: 283, height: 9 },
];
// Lemas Holiday Bungalow - proforma-lkr.pdf (new template, structurally different)
const lemasProformaFields = [
    { key: "guestName", x: 250.1, y: 689.7, width: 180, height: 13 },
    { key: "guestEmail", x: 250.1, y: 675.0, width: 180, height: 13 },
    { key: "reservationDate", x: 250.1, y: 660.6, width: 100, height: 13 },
    { key: "guestName", x: 250.1, y: 613.6, width: 180, height: 13 },
    { key: "pax", x: 250.1, y: 598.9, width: 25, height: 13 },
    { key: "checkIn", x: 250.3, y: 584.3, width: 100, height: 13 },
    { key: "checkOut", x: 250.1, y: 569.9, width: 100, height: 13 },
    { key: "nights", x: 250.1, y: 555.2, width: 25, height: 13 },
    { key: "mealType", x: 250.1, y: 540.8, width: 180, height: 13 },
    { key: "accommodationSummary", x: 70.0, y: 464.5, width: 370, height: 13 },
    { key: "tableTotal", x: 458, y: 463.5, width: 82, height: 14 },
    { key: "summaryTotal", x: 458, y: 444.5, width: 82, height: 14 },
    { key: "advanceAmount", x: 458, y: 420.3, width: 82, height: 14 },
];
function upsertTemplate(propertyId, kind, currency, pdfPath, fields) {
    return __awaiter(this, void 0, void 0, function* () {
        const fileData = fs_1.default.readFileSync(pdfPath);
        const { PDFDocument } = yield import("pdf-lib");
        const pdfDoc = yield PDFDocument.load(fileData);
        const page = pdfDoc.getPages()[0];
        if (!page)
            throw new Error(`No pages in ${pdfPath}`);
        yield InvoiceTemplate_1.default.findOneAndUpdate({ propertyId, kind, currency }, {
            propertyId,
            kind,
            currency,
            fileName: path_1.default.basename(pdfPath),
            fileData,
            pageWidth: page.getWidth(),
            pageHeight: page.getHeight(),
            fields,
        }, { upsert: true, new: true });
        console.log(`Migrated ${kind}-${currency} for property ${propertyId} (${fields.length} fields)`);
    });
}
(() => __awaiter(void 0, void 0, void 0, function* () {
    yield mongoose_1.default.connect(process.env.MONGO_URI);
    yield upsertTemplate(LEMAS_ID, "invoice", "LKR", path_1.default.join(__dirname, "..", "src", "templates", LEMAS_ID, "invoice-lkr.pdf"), lemasInvoiceFields);
    yield upsertTemplate(LEMAS_ID, "proforma", "LKR", path_1.default.join(__dirname, "..", "src", "templates", LEMAS_ID, "proforma-lkr.pdf"), lemasProformaFields);
    yield upsertTemplate(LEOPARD_EYE_ID, "invoice", "LKR", path_1.default.join(__dirname, "..", "src", "templates", LEOPARD_EYE_ID, "invoice-lkr.pdf"), leopardEyeInvoiceFields);
    yield mongoose_1.default.disconnect();
    console.log("Migration complete.");
}))().catch((err) => {
    console.error(err);
    process.exit(1);
});
//# sourceMappingURL=migrate-templates.js.map