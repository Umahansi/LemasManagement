"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderInvoicePdf = renderInvoicePdf;
const pdf_lib_1 = require("pdf-lib");
const invoiceFieldCatalog_1 = require("./invoiceFieldCatalog");
const DEFAULT_TEXT_SIZE = 10;
const MIN_ADAPTIVE_SIZE = 6;
function fitSize(font, text, maxSize, minSize, maxWidth) {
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
function renderInvoicePdf(templateBytes, fields, data) {
    return __awaiter(this, void 0, void 0, function* () {
        const pdfDoc = yield pdf_lib_1.PDFDocument.load(templateBytes);
        const page = pdfDoc.getPages()[0];
        if (!page) {
            throw new Error("Invoice template PDF has no pages");
        }
        const font = yield pdfDoc.embedFont(pdf_lib_1.StandardFonts.TimesRoman);
        const white = (0, pdf_lib_1.rgb)(1, 1, 1);
        const black = (0, pdf_lib_1.rgb)(0, 0, 0);
        for (const field of fields) {
            const catalogEntry = (0, invoiceFieldCatalog_1.getFieldCatalogEntry)(field.key);
            if (!catalogEntry)
                continue;
            const text = catalogEntry.resolve(data);
            if (!text)
                continue;
            page.drawRectangle({ x: field.x, y: field.y, width: field.width, height: field.height, color: white });
            const isNumeric = catalogEntry.type === "currency" || catalogEntry.type === "number";
            if (isNumeric) {
                const size = fitSize(font, text, DEFAULT_TEXT_SIZE, MIN_ADAPTIVE_SIZE, field.width - 4);
                const textWidth = font.widthOfTextAtSize(text, size);
                const x = field.x + Math.max(0, field.width - textWidth - 2);
                const y = field.y + Math.max(0, (field.height - size) / 2);
                page.drawText(text, { x, y, size, font, color: black });
            }
            else {
                const size = Math.min(DEFAULT_TEXT_SIZE, Math.max(6, field.height - 2));
                const y = field.y + Math.max(0, (field.height - size) / 2);
                page.drawText(text, { x: field.x + 2, y, size, font, color: black });
            }
        }
        return pdfDoc.save();
    });
}
//# sourceMappingURL=invoicePdfRenderer.js.map