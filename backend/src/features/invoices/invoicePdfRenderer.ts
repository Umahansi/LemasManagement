import { PDFDocument, PDFPage, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { getFieldCatalogEntry, type InvoiceFieldCatalogEntry, type InvoiceLineItem, type InvoiceRenderData } from "./invoiceFieldCatalog";

export type { InvoiceRenderData, InvoiceLineItem } from "./invoiceFieldCatalog";

export type TemplateField = {
    key: string;
    x: number;
    y: number;
    width: number;
    height: number;
    // True for a field that's part of a combined invoice's per-unit row
    // (room/rate/nights/row-total) - drawn once per lineItem instead of
    // once for the whole invoice, each copy offset down by rowHeight.
    isRepeating?: boolean;
};

const DEFAULT_TEXT_SIZE = 10;
const MIN_ADAPTIVE_SIZE = 6;

function fitSize(font: PDFFont, text: string, maxSize: number, minSize: number, maxWidth: number): number {
    let size = maxSize;
    while (size > minSize && font.widthOfTextAtSize(text, size) > maxWidth) {
        size -= 0.5;
    }
    return size;
}

/**
 * Draws one field's resolved value into its box at an explicit y (not
 * necessarily field.y - repeating rows draw the same field's box at a
 * different y per line item). Masks the box first, since the template's
 * original content underneath is typically visible sample text, not blank
 * space. Currency/number fields are right-aligned and shrink to fit; text
 * fields are left-aligned at a fixed size.
 */
function drawField(
    page: PDFPage,
    fonts: { regular: PDFFont; bold: PDFFont },
    field: TemplateField,
    catalogEntry: InvoiceFieldCatalogEntry,
    data: InvoiceRenderData,
    y: number
): void {
    const text = catalogEntry.resolve(data);
    if (!text) return;
    const font = catalogEntry.bold ? fonts.bold : fonts.regular;

    page.drawRectangle({ x: field.x, y, width: field.width, height: field.height, color: rgb(1, 1, 1) });

    const isNumeric = catalogEntry.type === "currency" || catalogEntry.type === "number";
    if (isNumeric) {
        const size = fitSize(font, text, DEFAULT_TEXT_SIZE, MIN_ADAPTIVE_SIZE, field.width - 4);
        const textWidth = font.widthOfTextAtSize(text, size);
        const x = field.x + Math.max(0, field.width - textWidth - 2);
        page.drawText(text, { x, y: y + Math.max(0, (field.height - size) / 2), size, font, color: rgb(0, 0, 0) });
    } else {
        const size = Math.min(DEFAULT_TEXT_SIZE, Math.max(6, field.height - 2));
        page.drawText(text, { x: field.x + 2, y: y + Math.max(0, (field.height - size) / 2), size, font, color: rgb(0, 0, 0) });
    }
}

/**
 * Pure renderer: loads a template PDF and draws whichever fields were mapped
 * for it (via the visual field mapper) onto it, at the exact box the user
 * placed for each field - no hardcoded coordinates or per-property logic of
 * any kind. Works identically for any property/template.
 *
 * lineItems + rowHeight are only relevant to fields the mapper marked
 * isRepeating (a combined multi-unit invoice's room/rate/nights/row-total
 * columns) - each such field is drawn once per line item, offset down by
 * rowHeight per row, resolved against a copy of `data` with that item's own
 * unitName/pricePerNight/nights/subtotal overlaid on top. Rows that would
 * land below the bottom of the page are skipped rather than overflowing
 * onto a second page. Every other field draws exactly once, against the
 * shared `data` (whose subtotal/etc. represent the combined total when
 * lineItems are present, or the single booking's own numbers otherwise).
 */
export async function renderInvoicePdf(
    templateBytes: Uint8Array,
    fields: TemplateField[],
    data: InvoiceRenderData,
    lineItems?: InvoiceLineItem[],
    rowHeight?: number
): Promise<Uint8Array> {
    const pdfDoc = await PDFDocument.load(templateBytes);
    const page = pdfDoc.getPages()[0];
    if (!page) {
        throw new Error("Invoice template PDF has no pages");
    }

    const fonts = {
        regular: await pdfDoc.embedFont(StandardFonts.TimesRoman),
        bold: await pdfDoc.embedFont(StandardFonts.TimesRomanBold),
    };

    for (const field of fields) {
        const catalogEntry = getFieldCatalogEntry(field.key);
        if (!catalogEntry) continue;

        if (field.isRepeating && lineItems && lineItems.length > 0 && rowHeight) {
            for (let i = 0; i < lineItems.length; i++) {
                const item = lineItems[i];
                if (!item) continue;
                const y = field.y - i * rowHeight;
                if (y < 0) break;
                const rowData: InvoiceRenderData = {
                    ...data,
                    unitName: item.unitName,
                    pricePerNight: item.pricePerNight,
                    nights: item.nights,
                    subtotal: item.rowTotal,
                };
                drawField(page, fonts, field, catalogEntry, rowData, y);
            }
        } else {
            drawField(page, fonts, field, catalogEntry, data, field.y);
        }
    }

    return pdfDoc.save();
}
