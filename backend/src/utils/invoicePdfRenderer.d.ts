import { type InvoiceRenderData } from "./invoiceFieldCatalog";
export type { InvoiceRenderData } from "./invoiceFieldCatalog";
export type TemplateField = {
    key: string;
    x: number;
    y: number;
    width: number;
    height: number;
};
/**
 * Pure renderer: loads a template PDF and draws whichever fields were mapped
 * for it (via the visual field mapper) onto it, at the exact box the user
 * placed for each field - no hardcoded coordinates or per-property logic of
 * any kind. Works identically for any property/template.
 *
 * Every field is masked (a white rectangle over its own saved box) before
 * being drawn, since the template's original content underneath a field's
 * position is typically visible sample/placeholder text, not blank space.
 *
 * Currency/number fields are right-aligned within their box and shrink font
 * size (down to MIN_ADAPTIVE_SIZE) until the formatted value fits - a
 * user-drawn box can be any width, so a fixed size could overflow it for a
 * long formatted number. Text/date fields are left-aligned at a fixed size.
 */
export declare function renderInvoicePdf(templateBytes: Uint8Array, fields: TemplateField[], data: InvoiceRenderData): Promise<Uint8Array>;
//# sourceMappingURL=invoicePdfRenderer.d.ts.map