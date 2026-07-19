"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.INVOICE_FIELD_CATALOG = void 0;
exports.getFieldCatalogEntry = getFieldCatalogEntry;
const NOTES_MAX_CHARS = 70;
function formatDate(value) {
    if (!value)
        return "-";
    const date = new Date(value);
    if (Number.isNaN(date.getTime()))
        return "-";
    const dd = String(date.getDate()).padStart(2, "0");
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    return `${dd}/${mm}/${date.getFullYear()}`;
}
function formatMoney(amount, symbol) {
    const safeAmount = Number(amount) || 0;
    return `${symbol} ${safeAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function truncate(text, maxChars) {
    return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
}
/**
 * The one fixed piece of vocabulary the system knows about - every possible
 * field a template might contain, and how to compute its printed value from
 * a booking. A template only needs to map whichever of these actually appear
 * on it (via the visual field mapper); anything unmapped is simply skipped
 * when generating. Adding support for a genuinely new kind of field later
 * means adding one entry here - never a per-property/per-template branch.
 */
exports.INVOICE_FIELD_CATALOG = [
    { key: "guestName", label: "Guest Name", type: "text", resolve: (d) => d.guestName || "-", aliases: ["guest name", "attention", "name", "customer name", "name of guest"] },
    { key: "guestEmail", label: "Guest Email", type: "text", resolve: (d) => d.guestEmail || "-", aliases: ["guest email", "email", "e mail", "mail id", "email address"] },
    { key: "reservationDate", label: "Reservation/Invoice Date", type: "date", resolve: () => formatDate(new Date().toISOString()), aliases: ["date", "reservation date", "invoice date", "booking date"] },
    { key: "checkIn", label: "Check-In Date", type: "date", resolve: (d) => formatDate(d.checkIn), aliases: ["check in", "checkin", "arrival", "arrival date"] },
    { key: "checkOut", label: "Check-Out Date", type: "date", resolve: (d) => formatDate(d.checkOut), aliases: ["check out", "checkout", "departure", "departure date"] },
    { key: "nights", label: "Number of Nights", type: "number", resolve: (d) => { var _a; return String((_a = d.nights) !== null && _a !== void 0 ? _a : 0); }, aliases: ["number of nights", "no of nights", "nights", "night count", "no nights"] },
    { key: "roomType", label: "Room Type / Unit", type: "text", resolve: (d) => { var _a, _b; return ((_a = d.unitName) === null || _a === void 0 ? void 0 : _a.trim()) || ((_b = d.propertyTitle) === null || _b === void 0 ? void 0 : _b.trim()) || "-"; }, aliases: ["room type", "unit", "accommodation type"] },
    { key: "pricePerNight", label: "Price per Night", type: "currency", resolve: (d) => formatMoney(d.pricePerNight, d.currencySymbol), aliases: ["price per night", "price night", "rate per night", "rate", "price"] },
    { key: "tableTotal", label: "Reservation Row Total", type: "currency", resolve: (d) => formatMoney(d.subtotal, d.currencySymbol) },
    { key: "subTotal", label: "Sub Total", type: "currency", resolve: (d) => formatMoney(d.subtotal, d.currencySymbol), aliases: ["sub total", "subtotal"] },
    { key: "taxes", label: "Taxes", type: "currency", resolve: () => "-", aliases: ["taxes", "tax"] },
    { key: "other", label: "Other Charges", type: "currency", resolve: () => "-", aliases: ["other", "other charges", "miscellaneous"] },
    { key: "summaryTotal", label: "Total", type: "currency", resolve: (d) => formatMoney(d.subtotal, d.currencySymbol), aliases: ["total payable", "grand total", "total amount", "total payment required"] },
    { key: "summaryPaid", label: "Paid / Advance", type: "currency", resolve: (d) => formatMoney(d.advancePayment, d.currencySymbol), aliases: ["paid", "advance paid", "amount paid"] },
    { key: "summaryDue", label: "Total Due / Balance", type: "currency", resolve: (d) => formatMoney(d.balanceDue, d.currencySymbol), aliases: ["total due", "balance due", "balance", "amount due"] },
    { key: "advanceLine", label: "Advance Payment Line (with date)", type: "text", resolve: (d) => `Advance Payment (${formatDate(d.advancePaymentDate)}):`, aliases: ["advance payment"] },
    { key: "advanceAmount", label: "Advance Payment Amount", type: "currency", resolve: (d) => formatMoney(d.advancePayment, d.currencySymbol), aliases: ["advance payment to be paid", "advance amount", "advance"] },
    { key: "notes", label: "Additional Notes", type: "text", resolve: (d) => (d.notes && d.notes.trim() ? truncate(d.notes.trim(), NOTES_MAX_CHARS) : ""), aliases: ["additional notes", "notes", "remarks"] },
    { key: "mealType", label: "Meal Type", type: "text", resolve: (d) => { var _a; return ((_a = d.mealType) === null || _a === void 0 ? void 0 : _a.trim()) || "-"; }, aliases: ["meal type", "meal basis"] },
    { key: "pax", label: "Pax / Guest Count", type: "number", resolve: (d) => (d.guests !== undefined ? String(d.guests) : "-"), aliases: ["pax", "pax amount", "guest count", "number of guests", "guests"] },
    {
        key: "accommodationSummary",
        label: "Accommodation Summary (unit + price x nights)",
        type: "text",
        resolve: (d) => {
            var _a, _b, _c;
            const roomType = ((_a = d.unitName) === null || _a === void 0 ? void 0 : _a.trim()) || ((_b = d.propertyTitle) === null || _b === void 0 ? void 0 : _b.trim()) || "Accommodation";
            return `${roomType} (${d.currencySymbol} ${(Number(d.pricePerNight) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} x ${(_c = d.nights) !== null && _c !== void 0 ? _c : 0} nights)`;
        },
        aliases: ["accommodation"],
    },
];
function getFieldCatalogEntry(key) {
    return exports.INVOICE_FIELD_CATALOG.find((entry) => entry.key === key);
}
//# sourceMappingURL=invoiceFieldCatalog.js.map