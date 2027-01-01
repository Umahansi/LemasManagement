export type InvoiceRenderData = {
    guestName: string;
    guestEmail: string;
    checkIn: string;
    checkOut: string;
    nights: number;
    pricePerNight: number;
    currencySymbol: string;
    // "LKR" / "USD" - for templates that spell the currency out ("Total
    // payment required in LKR") rather than using the symbol.
    currencyCode?: string;
    subtotal: number;
    // Food and beverage, on top of the subtotal.
    otherCharges?: number;
    advancePayment: number;
    advancePaymentDate: string;
    balanceDue: number;
    notes?: string;
    unitName?: string;
    propertyTitle?: string;
    mealType?: string;
    guests?: number;
};

// One booked unit's own row in a combined multi-unit invoice - the renderer
// overlays these onto a copy of the shared InvoiceRenderData before
// resolving a template's "repeats per row" fields (roomType, pricePerNight,
// nights, tableTotal), so no catalog entry needs to know lineItems exist.
export type InvoiceLineItem = {
    unitName: string;
    pricePerNight: number;
    nights: number;
    rowTotal: number;
};

export type InvoiceFieldType = "text" | "date" | "currency" | "number";

export type InvoiceFieldCatalogEntry = {
    key: string;
    label: string;
    type: InvoiceFieldType;
    resolve: (data: InvoiceRenderData) => string;
    // Label phrases this field is known to appear under on real templates
    // (e.g. "Attention" for guestName) - used only for auto-mapping a
    // freshly-uploaded template's placeholder text to a catalog key. Matched
    // case-insensitively, punctuation-insensitively, after an exact-phrase
    // comparison - not required for the field to be usable via manual mapping.
    aliases?: string[];
    // Drawn in bold, for values that sit on a bold line of the template.
    bold?: boolean;
};

const NOTES_MAX_CHARS = 70;

function formatDate(value?: string): string {
    if (!value) return "-";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "-";
    const dd = String(date.getDate()).padStart(2, "0");
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    return `${dd}/${mm}/${date.getFullYear()}`;
}

function formatMoney(amount: number | undefined, symbol: string): string {
    const safeAmount = Number(amount) || 0;
    return `${symbol} ${safeAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const codeOf = (d: InvoiceRenderData) => d.currencyCode?.trim() || d.currencySymbol;

// What a proforma asks for up front: the advance entered on the booking, or
// half the total when none has been entered yet (the templates' 50%).
function advanceRequired(d: InvoiceRenderData): number {
    const advance = Number(d.advancePayment) || 0;
    return advance > 0 ? advance : Math.round((Number(d.subtotal) || 0) / 2 * 100) / 100;
}

function advancePercent(d: InvoiceRenderData): number {
    const total = Number(d.subtotal) || 0;
    const advance = Number(d.advancePayment) || 0;
    return advance > 0 && total > 0 ? Math.round((advance / total) * 100) : 50;
}

function truncate(text: string, maxChars: number): string {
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
export const INVOICE_FIELD_CATALOG: InvoiceFieldCatalogEntry[] = [
    { key: "guestName", label: "Guest Name", type: "text", resolve: (d) => d.guestName || "-", aliases: ["guest name", "attention", "name", "customer name", "name of guest"] },
    // The same name where a template prints it twice (Attention and Guest
    // Name on a proforma) - a second key, as the mapper gives each key one box.
    { key: "guestName2", label: "Guest Name (second place)", type: "text", resolve: (d) => d.guestName || "-" },
    { key: "guestEmail", label: "Guest Email", type: "text", resolve: (d) => d.guestEmail || "-", aliases: ["guest email", "email", "e mail", "mail id", "email address"] },
    { key: "reservationDate", label: "Reservation/Invoice Date", type: "date", resolve: () => formatDate(new Date().toISOString()), aliases: ["date", "reservation date", "invoice date", "booking date"] },
    { key: "checkIn", label: "Check-In Date", type: "date", resolve: (d) => formatDate(d.checkIn), aliases: ["check in", "checkin", "arrival", "arrival date"] },
    { key: "checkOut", label: "Check-Out Date", type: "date", resolve: (d) => formatDate(d.checkOut), aliases: ["check out", "checkout", "departure", "departure date"] },
    { key: "nights", label: "Number of Nights", type: "number", resolve: (d) => String(d.nights ?? 0), aliases: ["number of nights", "no of nights", "nights", "night count", "no nights"] },
    { key: "roomType", label: "Room Type / Unit", type: "text", resolve: (d) => d.unitName?.trim() || d.propertyTitle?.trim() || "-", aliases: ["room type", "unit", "accommodation type"] },
    // Second places for a template that prints them twice (the reservation
    // table and the charges table on a proforma).
    { key: "roomType2", label: "Room Type / Unit (second place)", type: "text", resolve: (d) => d.unitName?.trim() || d.propertyTitle?.trim() || "-" },
    { key: "nights2", label: "Number of Nights, two digits - 01 (second place)", type: "text", resolve: (d) => String(Number(d.nights) || 0).padStart(2, "0") },
    { key: "pricePerNight", label: "Price per Night", type: "currency", resolve: (d) => formatMoney(d.pricePerNight, d.currencySymbol), aliases: ["price per night", "price night", "rate per night", "rate", "price"] },
    { key: "tableTotal", label: "Reservation Row Total", type: "currency", resolve: (d) => formatMoney(d.subtotal, d.currencySymbol) },
    { key: "subTotal", label: "Sub Total", type: "currency", resolve: (d) => formatMoney(d.subtotal, d.currencySymbol), aliases: ["sub total", "subtotal"] },
    { key: "taxes", label: "Taxes", type: "currency", resolve: () => "-", aliases: ["taxes", "tax"] },
    { key: "other", label: "Other Charges", type: "currency", resolve: (d) => (d.otherCharges ? formatMoney(d.otherCharges, d.currencySymbol) : "-"), aliases: ["other", "other charges", "miscellaneous"] },
    { key: "summaryTotal", label: "Total", type: "currency", resolve: (d) => formatMoney(d.subtotal + (d.otherCharges ?? 0), d.currencySymbol), aliases: ["total payable", "grand total", "total amount", "total payment required"] },
    { key: "summaryPaid", label: "Paid / Advance", type: "currency", resolve: (d) => formatMoney(d.advancePayment, d.currencySymbol), aliases: ["paid", "advance paid", "amount paid"] },
    { key: "summaryDue", label: "Total Due / Balance", type: "currency", resolve: (d) => formatMoney(d.balanceDue, d.currencySymbol), aliases: ["total due", "balance due", "balance", "amount due"] },
    { key: "advanceLine", label: "Advance Payment Line (with date)", type: "text", resolve: (d) => `Advance Payment (${formatDate(d.advancePaymentDate)}):`, aliases: ["advance payment"] },
    { key: "advanceAmount", label: "Advance Payment Amount", type: "currency", resolve: (d) => formatMoney(d.advancePayment, d.currencySymbol), aliases: ["advance payment to be paid", "advance amount", "advance"] },
    { key: "notes", label: "Additional Notes", type: "text", resolve: (d) => (d.notes && d.notes.trim() ? truncate(d.notes.trim(), NOTES_MAX_CHARS) : ""), aliases: ["additional notes", "notes", "remarks"] },
    { key: "mealType", label: "Meal Type", type: "text", resolve: (d) => d.mealType?.trim() || "-", aliases: ["meal type", "meal basis"] },
    { key: "pax", label: "Pax / Guest Count", type: "number", resolve: (d) => (d.guests !== undefined ? String(d.guests) : "-"), aliases: ["pax", "pax amount", "guest count", "number of guests", "guests"] },
    { key: "currencyCode", label: "Currency Code (LKR / USD)", type: "text", resolve: (d) => codeOf(d) },
    {
        key: "rateTimesNights",
        label: "Rate x Nights, in brackets - (LKR 40,000.00 x 02 nights)",
        type: "text",
        resolve: (d) => {
            const nights = Number(d.nights) || 0;
            const rate = (Number(d.pricePerNight) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            return `(${codeOf(d)} ${rate} x ${String(nights).padStart(2, "0")} night${nights === 1 ? "" : "s"})`;
        },
    },
    { key: "totalRequiredLabel", label: "Label: Total payment required in <currency>", type: "text", bold: true, resolve: (d) => `Total payment required in ${codeOf(d)}` },
    { key: "advanceRequiredLabel", label: "Label: Advance payment to be paid in <currency> (<%>)", type: "text", bold: true, resolve: (d) => `Advance payment to be paid in ${codeOf(d)} (${advancePercent(d)}%)` },
    { key: "advanceRequired", label: "Advance Required (entered advance, else 50%)", type: "currency", bold: true, resolve: (d) => formatMoney(advanceRequired(d), d.currencySymbol) },
    {
        key: "accommodationSummary",
        label: "Accommodation Summary (unit + price x nights)",
        type: "text",
        resolve: (d) => {
            const roomType = d.unitName?.trim() || d.propertyTitle?.trim() || "Accommodation";
            return `${roomType} (${d.currencySymbol} ${(Number(d.pricePerNight) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} x ${d.nights ?? 0} nights)`;
        },
        aliases: ["accommodation"],
    },
];

export function getFieldCatalogEntry(key: string): InvoiceFieldCatalogEntry | undefined {
    return INVOICE_FIELD_CATALOG.find((entry) => entry.key === key);
}
