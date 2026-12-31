// One booked unit's own row on a combined multi-unit invoice - mirrors the
// backend's InvoiceLineItem (invoiceFieldCatalog.ts).
export type InvoiceLineItem = {
    unitName: string;
    pricePerNight: number;
    nights: number;
    rowTotal: number;
};

export type InvoiceState = {
    propertyId: string;
    unitId?: string;
    unitName?: string;
    guestName: string;
    guestEmail: string;
    guestPhone: string;
    guests?: number;
    guestGender?: string;
    propertyTitle: string;
    checkIn: string;
    checkOut: string;
    nights: number;
    pricePerNight: number;
    // Only present for a property with meal plans enabled - the invoice's
    // pricePerNight above already has this plan's supplement folded in.
    mealType?: string;
    currency: string;
    currencySymbol: string;
    // Rooms and extra persons. balanceDue also covers fnbSale.
    subtotal: number;
    fnbSale?: number;
    advancePayment: number;
    advancePaymentDate: string;
    balanceDue: number;
    status: string;
    notes: string;
    // Present only for a combined multi-unit booking - one row per booked
    // unit, and every one of that group's own booking ids so the generated
    // invoice gets recorded against each of them (see InvoicePreviewPage).
    lineItems?: InvoiceLineItem[];
    groupBookingIds?: string[];
};
