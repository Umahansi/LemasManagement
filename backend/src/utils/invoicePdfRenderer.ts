import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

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
};

function formatDate(value?: string): string {
    if (!value) return "-";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "-";
    const dd = String(date.getDate()).padStart(2, "0");
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    return `${dd}/${mm}/${date.getFullYear()}`;
}

function formatMoney(amount: number, symbol: string): string {
    const safeAmount = Number(amount) || 0;
    return `${symbol} ${safeAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * A field is either left-aligned at a fixed x (safe for fields whose value
 * length never realistically threatens the available space - names, dates,
 * the advance-payment line), or right-aligned within [leftBound, rightEdge]
 * (used for every currency figure in the reservation table and the SUB
 * TOTAL/TOTAL/PAID/TOTAL DUE column, which - per the real template - is only
 * ~30-50pt wide). Right-aligned fields shrink their font size, down to
 * minSize, until the formatted amount fits; this is necessary because the
 * template's own value column is far narrower than a formatted "Rs X,XXX.XX"
 * string at the tag's original font size, so a fixed left x overflowed past
 * the printed table border for any non-trivial amount.
 *
 * maskYFrom/maskYTo are explicit absolute y bounds (not offsets) because the
 * original {tag} placeholder in the template and the corrected, label-aligned
 * draw position are not always the same y - the mask must cover whichever of
 * the two sits higher/lower so the old tag is always fully hidden.
 */
type FieldSpec = {
    y: number;
    maskYFrom: number;
    maskYTo: number;
} & (
    | { align: "left"; x: number; size: number; maskX: number; maskWidth: number }
    | { align: "right" | "center"; leftBound: number; rightEdge: number; maxSize: number; minSize: number }
);

/**
 * Field coordinates below combine two sources of ground truth extracted
 * directly from the real template (backend/src/templates/<propertyId>/invoice-lkr.pdf):
 *  1. Text positions of each {tag} placeholder (via pdfjs-dist text content).
 *  2. The table's actual drawn cell rectangles (via pdfjs-dist's operator list,
 *     reading the `re` / rectangle-fill operators for the reservation table and
 *     the SUB TOTAL/TOTAL/PAID/TOTAL DUE summary box). This is the authoritative
 *     source for column widths - the placeholder tags themselves were not
 *     reliably centered or bounded within their cells, so guessing column
 *     widths from tag positions (or from eyeballing a rendered thumbnail)
 *     produced overflow past the real printed borders. The real cells are:
 *       Check-In 166.9-229.3, Check-Out 229.8-301.8, Nights 302.3-378.1,
 *       Price/Night 378.6-467.9, Total/Summary column 468.4-544.5 (all rows).
 * PDF coordinates are bottom-left origin, matching pdf-lib's drawText x/y directly.
 *
 * The placeholder tags render VISIBLY in this PDF (not invisible, as first
 * assumed) - drawing new text at these coordinates alone produced garbled
 * double-text. Each field is therefore masked with a white rectangle sized to
 * fully cover its entire printed cell before the real value is drawn on top.
 *
 * Currency/number fields use align "right" or "center" with adaptive font
 * sizing (shrinks toward minSize until the formatted string fits the cell) -
 * a fixed left x cannot safely hold a formatted "Rs X,XXX.XX" string of
 * unpredictable length within a fixed-width cell.
 */
const FIELDS: Record<string, FieldSpec> = {
    guestName: { align: "left", x: 243.2, y: 650.8, size: 11, maskX: 241.2, maskWidth: 145, maskYFrom: 647.8, maskYTo: 662.8 },
    email: { align: "left", x: 243.5, y: 636.2, size: 11, maskX: 241.5, maskWidth: 170, maskYFrom: 633.2, maskYTo: 648.2 },
    reservationDate: { align: "left", x: 243.2, y: 611.7, size: 11, maskX: 241.2, maskWidth: 100, maskYFrom: 608.7, maskYTo: 623.7 },
    checkIn: { align: "left", x: 175.0, y: 510.6, size: 10, maskX: 173.0, maskWidth: 62, maskYFrom: 507.6, maskYTo: 522.6 },
    checkOut: { align: "left", x: 240.6, y: 510.6, size: 10, maskX: 238.6, maskWidth: 62, maskYFrom: 507.6, maskYTo: 522.6 },
    // Reservation row cell = y 505.8-520.9 (matches "Whole Bungalow"/date baseline 510.6).
    nights: { align: "center", leftBound: 304.3, rightEdge: 376.1, maxSize: 10, minSize: 7, y: 510.6, maskYFrom: 504.8, maskYTo: 521.9 },
    pricePerNight: { align: "right", leftBound: 380.6, rightEdge: 465.9, maxSize: 9, minSize: 6, y: 510.6, maskYFrom: 504.8, maskYTo: 521.9 },
    tableTotal: { align: "right", leftBound: 470.4, rightEdge: 542.5, maxSize: 9, minSize: 6, y: 510.6, maskYFrom: 504.8, maskYTo: 521.9 },
    // SUB TOTAL / Taxes / Other / TOTAL / PAID / TOTAL DUE all share the same
    // 468.4-544.5 value column; only each row's own cell height differs.
    subTotal: { align: "right", leftBound: 470.4, rightEdge: 542.5, maxSize: 9, minSize: 6, y: 458.0, maskYFrom: 455.6, maskYTo: 470.8 },
    taxes: { align: "right", leftBound: 470.4, rightEdge: 542.5, maxSize: 10, minSize: 7, y: 443.4, maskYFrom: 440.7, maskYTo: 457.1 },
    other: { align: "right", leftBound: 470.4, rightEdge: 542.5, maxSize: 10, minSize: 7, y: 430.9, maskYFrom: 427.0, maskYTo: 442.2 },
    summaryTotal: { align: "right", leftBound: 470.4, rightEdge: 542.5, maxSize: 9, minSize: 6, y: 418.0, maskYFrom: 411.4, maskYTo: 428.6 },
    summaryPaid: { align: "right", leftBound: 470.4, rightEdge: 542.5, maxSize: 9, minSize: 6, y: 404.5, maskYFrom: 397.5, maskYTo: 413.0 },
    summaryDue: { align: "right", leftBound: 470.4, rightEdge: 542.5, maxSize: 10, minSize: 7, y: 381.0, maskYFrom: 377.8, maskYTo: 399.0 },
    advanceLine: { align: "left", x: 70.6, y: 418.0, size: 11, maskX: 68.6, maskWidth: 195, maskYFrom: 415.0, maskYTo: 430.0 },
    // Advance Payment / Additional Notes box's right border sits at x=354.
    advanceAmount: { align: "right", leftBound: 268, rightEdge: 350, maxSize: 10, minSize: 7, y: 418.0, maskYFrom: 415.0, maskYTo: 429.0 },
    // "Additional Notes" is just a heading in the template with no placeholder tag of
    // its own - this draws a single line of note text in the blank space below it,
    // constrained to the visible box before the Advance Payment line and the
    // SUB TOTAL/Taxes/Other column to the right.
    notes: { align: "left", x: 75.6, y: 429.0, size: 7, maskX: 73.6, maskWidth: 330, maskYFrom: 426.0, maskYTo: 435.0 },
};

const NOTES_MAX_CHARS = 70;

function fitSize(font: PDFFont, text: string, maxSize: number, minSize: number, maxWidth: number): number {
    let size = maxSize;
    while (size > minSize && font.widthOfTextAtSize(text, size) > maxWidth) {
        size -= 0.5;
    }
    return size;
}

/**
 * Pure renderer: loads the property's real invoice PDF template and draws every
 * field onto it at fixed coordinates via page.drawText(). Never writes to disk,
 * never touches the template's layout/branding/formatting - only masks and
 * overlays field values.
 */
export async function renderInvoicePdf(templateBytes: Uint8Array, data: InvoiceRenderData): Promise<Uint8Array> {
    const pdfDoc = await PDFDocument.load(templateBytes);
    const page = pdfDoc.getPages()[0];
    if (!page) {
        throw new Error("Invoice template PDF has no pages");
    }

    const font = await pdfDoc.embedFont(StandardFonts.TimesRoman);
    const white = rgb(1, 1, 1);
    const black = rgb(0, 0, 0);

    const draw = (text: string, field: FieldSpec, targetPage: PDFPage = page, targetFont: PDFFont = font) => {
        const maskX = field.align === "left" ? field.maskX : field.leftBound - 2;
        const maskWidth = field.align === "left" ? field.maskWidth : field.rightEdge + 2 - (field.leftBound - 2);
        targetPage.drawRectangle({
            x: maskX,
            y: field.maskYFrom,
            width: maskWidth,
            height: field.maskYTo - field.maskYFrom,
            color: white,
        });

        if (field.align === "left") {
            targetPage.drawText(text, { x: field.x, y: field.y, size: field.size, font: targetFont, color: black });
        } else {
            const size = fitSize(targetFont, text, field.maxSize, field.minSize, field.rightEdge - field.leftBound);
            const width = targetFont.widthOfTextAtSize(text, size);
            const x =
                field.align === "center"
                    ? field.leftBound + (field.rightEdge - field.leftBound - width) / 2
                    : field.rightEdge - width;
            targetPage.drawText(text, { x, y: field.y, size, font: targetFont, color: black });
        }
    };

    const totalText = formatMoney(data.subtotal, data.currencySymbol);

    draw(data.guestName || "-", FIELDS.guestName!);
    draw(data.guestEmail || "-", FIELDS.email!);
    draw(formatDate(new Date().toISOString()), FIELDS.reservationDate!);
    draw(formatDate(data.checkIn), FIELDS.checkIn!);
    draw(formatDate(data.checkOut), FIELDS.checkOut!);
    draw(String(data.nights ?? 0), FIELDS.nights!);
    draw(formatMoney(data.pricePerNight, data.currencySymbol), FIELDS.pricePerNight!);
    draw(totalText, FIELDS.tableTotal!);
    draw(totalText, FIELDS.subTotal!);
    draw("-", FIELDS.taxes!);
    draw("-", FIELDS.other!);
    draw(totalText, FIELDS.summaryTotal!);
    draw(`(${formatMoney(data.advancePayment, data.currencySymbol)})`, FIELDS.summaryPaid!);
    draw(formatMoney(data.balanceDue, data.currencySymbol), FIELDS.summaryDue!);
    draw(`Advance Payment (${formatDate(data.advancePaymentDate)}):`, FIELDS.advanceLine!);
    draw(formatMoney(data.advancePayment, data.currencySymbol), FIELDS.advanceAmount!);

    if (data.notes && data.notes.trim()) {
        const trimmed = data.notes.trim();
        const noteText = trimmed.length > NOTES_MAX_CHARS ? `${trimmed.slice(0, NOTES_MAX_CHARS - 1)}…` : trimmed;
        draw(noteText, FIELDS.notes!);
    }

    return pdfDoc.save();
}
