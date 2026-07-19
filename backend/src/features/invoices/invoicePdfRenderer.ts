import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { getFieldCatalogEntry, type InvoiceRenderData } from "./invoiceFieldCatalog";

export type { InvoiceRenderData } from "./invoiceFieldCatalog";

export type TemplateField = {
    key: string;
    x: number;
    y: number;
    width: number;
    height: number;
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
export async function renderInvoicePdf(
    templateBytes: Uint8Array,
    fields: TemplateField[],
    data: InvoiceRenderData
): Promise<Uint8Array> {
    const pdfDoc = await PDFDocument.load(templateBytes);
    const page = pdfDoc.getPages()[0];
    if (!page) {
        throw new Error("Invoice template PDF has no pages");
    }

    const font = await pdfDoc.embedFont(StandardFonts.TimesRoman);
    const white = rgb(1, 1, 1);
    const black = rgb(0, 0, 0);

    for (const field of fields) {
        const catalogEntry = getFieldCatalogEntry(field.key);
        if (!catalogEntry) continue;

        const text = catalogEntry.resolve(data);
        if (!text) continue;

        page.drawRectangle({ x: field.x, y: field.y, width: field.width, height: field.height, color: white });

        const isNumeric = catalogEntry.type === "currency" || catalogEntry.type === "number";
        if (isNumeric) {
            const size = fitSize(font, text, DEFAULT_TEXT_SIZE, MIN_ADAPTIVE_SIZE, field.width - 4);
            const textWidth = font.widthOfTextAtSize(text, size);
            const x = field.x + Math.max(0, field.width - textWidth - 2);
            const y = field.y + Math.max(0, (field.height - size) / 2);
            page.drawText(text, { x, y, size, font, color: black });
        } else {
            const size = Math.min(DEFAULT_TEXT_SIZE, Math.max(6, field.height - 2));
            const y = field.y + Math.max(0, (field.height - size) / 2);
            page.drawText(text, { x: field.x + 2, y, size, font, color: black });
        }
    }

    return pdfDoc.save();
}
