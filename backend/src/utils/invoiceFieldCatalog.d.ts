export type InvoiceRenderData = {
    guestName: string;
    guestEmail: string;
    checkIn: string;
    checkOut: string;
    nights: number;
    pricePerNight: number;
    currencySymbol: string;
    subtotal: number;
    advancePayment: number;
    advancePaymentDate: string;
    balanceDue: number;
    notes?: string;
    unitName?: string;
    propertyTitle?: string;
    mealType?: string;
    guests?: number;
};
export type InvoiceFieldType = "text" | "date" | "currency" | "number";
export type InvoiceFieldCatalogEntry = {
    key: string;
    label: string;
    type: InvoiceFieldType;
    resolve: (data: InvoiceRenderData) => string;
    aliases?: string[];
};
/**
 * The one fixed piece of vocabulary the system knows about - every possible
 * field a template might contain, and how to compute its printed value from
 * a booking. A template only needs to map whichever of these actually appear
 * on it (via the visual field mapper); anything unmapped is simply skipped
 * when generating. Adding support for a genuinely new kind of field later
 * means adding one entry here - never a per-property/per-template branch.
 */
export declare const INVOICE_FIELD_CATALOG: InvoiceFieldCatalogEntry[];
export declare function getFieldCatalogEntry(key: string): InvoiceFieldCatalogEntry | undefined;
//# sourceMappingURL=invoiceFieldCatalog.d.ts.map