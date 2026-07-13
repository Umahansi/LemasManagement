export type InvoiceKind = "proforma" | "invoice";
export type InvoiceCurrencyVariant = "LKR" | "USD";

export function resolveInvoiceKind(status: string): InvoiceKind {
    return status === "Confirmed" ? "invoice" : "proforma";
}

export function resolveInvoiceCurrencyVariant(currency: string): InvoiceCurrencyVariant {
    return currency === "USD" ? "USD" : "LKR";
}
