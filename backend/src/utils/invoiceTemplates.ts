import path from "path";
import fs from "fs";

export type InvoiceKind = "proforma" | "invoice";
export type InvoiceCurrencyVariant = "lkr" | "usd";

const TEMPLATES_ROOT = path.join(__dirname, "..", "templates");

/**
 * Each property has up to 4 template files under backend/src/templates/<propertyId>/:
 *   proforma-lkr.pdf, proforma-usd.pdf, invoice-lkr.pdf, invoice-usd.pdf
 * Only invoice-lkr.pdf exists for Lemas Holiday Bungalow today - the others are
 * added the same way once supplied. Existence is checked on disk (templateExists),
 * so this never needs a manifest kept in sync separately.
 */

export function resolveInvoiceKind(status: string): InvoiceKind {
    return status === "Confirmed" ? "invoice" : "proforma";
}

export function resolveInvoiceCurrencyVariant(currency: string): InvoiceCurrencyVariant {
    return currency === "USD" ? "usd" : "lkr";
}

export function getInvoiceTemplatePath(propertyId: string, status: string, currency: string): string {
    const kind = resolveInvoiceKind(status);
    const currencyVariant = resolveInvoiceCurrencyVariant(currency);
    return path.join(TEMPLATES_ROOT, propertyId, `${kind}-${currencyVariant}.pdf`);
}

export function templateExists(templatePath: string): boolean {
    return fs.existsSync(templatePath);
}
