import type { TemplateField } from "./invoicePdfRenderer";
/**
 * Scans a freshly-uploaded template for its own fill-in-the-blank markers
 * ("{Guest Name}", a lone "-", etc.) and matches each one to a catalog field
 * by the label nearest to it, tried in order:
 *  1. Same line, immediately to the left ("Attention : {Guest Name}").
 *  2. A column header pooled from the non-placeholder lines above it (table
 *     columns, where the label is a header row rather than beside the
 *     value - "Room Type | Check-In | ..." above "Whole Bungalow {check in}
 *     ...". Pooled across several lines since a wrapped two-line header like
 *     "Number of\nNights" would otherwise shadow the rest of the row).
 *  3. A label pooled from the non-placeholder lines just below it - some
 *     templates place a bold/larger label on a slightly different baseline
 *     than its value, occasionally low enough to land on the next line
 *     ("{due}" sitting just above its "TOTAL DUE" label).
 *
 * Purely content-driven from the uploaded PDF's own text - no property or
 * template-specific logic. A template with no such markers simply yields no
 * auto-detected fields, and the admin maps it by hand as before.
 */
export declare function detectTemplateFields(pdfBytes: Uint8Array): Promise<TemplateField[]>;
//# sourceMappingURL=invoiceFieldAutoDetect.d.ts.map