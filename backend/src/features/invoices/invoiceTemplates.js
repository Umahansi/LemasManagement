"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveInvoiceKind = resolveInvoiceKind;
exports.resolveInvoiceCurrencyVariant = resolveInvoiceCurrencyVariant;
function resolveInvoiceKind(status) {
    return status === "Confirmed" ? "invoice" : "proforma";
}
function resolveInvoiceCurrencyVariant(currency) {
    return currency === "USD" ? "USD" : "LKR";
}
//# sourceMappingURL=invoiceTemplates.js.map