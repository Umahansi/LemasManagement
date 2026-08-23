import { format } from 'date-fns';
import type { PDFDocument, PDFFont, PDFPage } from 'pdf-lib';
import type { BreakdownEntry, CurrencyTotals, RevenueFilters, RevenueMetricsResult } from './metricsTypes';

// A4 portrait, in points - matches the coordinate system pdf-lib works in
// (mirrors the manual drawText/drawLine layout style used server-side by
// invoicePdfRenderer.ts, just building a fresh document instead of drawing
// onto a template).
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 40;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;

type Fonts = { regular: PDFFont; bold: PDFFont };
type Cursor = { page: PDFPage; y: number };

type TableColumn = { header: string; width: number; align?: 'left' | 'right' };
type Table = { columns: TableColumn[]; rows: string[][] };

function newPage(doc: PDFDocument): PDFPage {
    return doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
}

/** Adds a new page and resets the cursor when `needed` more vertical space wouldn't fit above the bottom margin. Returns whether it did so, so table drawing can re-render its header row on the fresh page. */
function ensureSpace(doc: PDFDocument, cursor: Cursor, needed: number): boolean {
    if (cursor.y - needed < MARGIN) {
        cursor.page = newPage(doc);
        cursor.y = PAGE_HEIGHT - MARGIN;
        return true;
    }
    return false;
}

function formatNumber(value: number): string {
    return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

async function loadFonts(doc: PDFDocument): Promise<Fonts> {
    const { StandardFonts } = await import('pdf-lib');
    const regular = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    return { regular, bold };
}

function drawTitle(doc: PDFDocument, cursor: Cursor, fonts: Fonts, text: string, rgbColor: ReturnType<typeof import('pdf-lib').rgb>): void {
    ensureSpace(doc, cursor, 24);
    cursor.page.drawText(text, { x: MARGIN, y: cursor.y, size: 18, font: fonts.bold, color: rgbColor });
    cursor.y -= 28;
}

function drawParagraph(doc: PDFDocument, cursor: Cursor, fonts: Fonts, text: string, rgbColor: ReturnType<typeof import('pdf-lib').rgb>): void {
    ensureSpace(doc, cursor, 14);
    cursor.page.drawText(text, { x: MARGIN, y: cursor.y, size: 10, font: fonts.regular, color: rgbColor });
    cursor.y -= 14;
}

function drawSectionHeading(doc: PDFDocument, cursor: Cursor, fonts: Fonts, text: string, rgbColor: ReturnType<typeof import('pdf-lib').rgb>): void {
    cursor.y -= 8;
    ensureSpace(doc, cursor, 20);
    cursor.page.drawText(text, { x: MARGIN, y: cursor.y, size: 13, font: fonts.bold, color: rgbColor });
    cursor.y -= 18;
}

/** Draws a bold header row + rule, then every data row, with a per-row space check so a long table pages cleanly (re-drawing the header row whenever it spills onto a new page). */
function drawTable(doc: PDFDocument, cursor: Cursor, table: Table, fonts: Fonts, rgbFn: typeof import('pdf-lib').rgb): void {
    const headerRowHeight = 18;
    const dataRowHeight = 15;

    const drawHeaderRow = () => {
        ensureSpace(doc, cursor, headerRowHeight + dataRowHeight);
        let x = MARGIN;
        table.columns.forEach((col) => {
            const textWidth = fonts.bold.widthOfTextAtSize(col.header, 9.5);
            const textX = col.align === 'right' ? x + col.width - textWidth - 2 : x + 2;
            cursor.page.drawText(col.header, { x: textX, y: cursor.y, size: 9.5, font: fonts.bold, color: rgbFn(0, 0, 0) });
            x += col.width;
        });
        cursor.y -= 4;
        cursor.page.drawLine({
            start: { x: MARGIN, y: cursor.y },
            end: { x: MARGIN + CONTENT_WIDTH, y: cursor.y },
            thickness: 0.75,
            color: rgbFn(0.55, 0.55, 0.55),
        });
        cursor.y -= headerRowHeight - 4;
    };

    if (table.rows.length === 0) {
        drawHeaderRow();
        ensureSpace(doc, cursor, dataRowHeight);
        cursor.page.drawText('No data for the current filters.', {
            x: MARGIN + 2,
            y: cursor.y,
            size: 9,
            font: fonts.regular,
            color: rgbFn(0.45, 0.45, 0.45),
        });
        cursor.y -= dataRowHeight;
        cursor.y -= 10;
        return;
    }

    drawHeaderRow();

    table.rows.forEach((row) => {
        const startedNewPage = ensureSpace(doc, cursor, dataRowHeight);
        if (startedNewPage) drawHeaderRow();

        let x = MARGIN;
        row.forEach((cell, i) => {
            const col = table.columns[i];
            const size = 9;
            const textWidth = fonts.regular.widthOfTextAtSize(cell, size);
            const textX = col.align === 'right' ? x + col.width - textWidth - 2 : x + 2;
            cursor.page.drawText(cell, { x: textX, y: cursor.y, size, font: fonts.regular, color: rgbFn(0.1, 0.1, 0.1) });
            x += col.width;
        });
        cursor.y -= dataRowHeight;
    });
    cursor.y -= 10;
}

function currencyTotalsTable(totals: CurrencyTotals): Table {
    const rows = Object.entries(totals).map(([currency, t]) => [currency, formatNumber(t.revenue), String(t.bookingCount)]);
    return {
        columns: [
            { header: 'Currency', width: CONTENT_WIDTH * 0.34 },
            { header: 'Revenue', width: CONTENT_WIDTH * 0.4, align: 'right' },
            { header: 'Bookings', width: CONTENT_WIDTH * 0.26, align: 'right' },
        ],
        rows,
    };
}

function breakdownTable(entries: BreakdownEntry[], nameHeader: string): Table {
    const rows: string[][] = [];
    entries.forEach((entry) => {
        Object.entries(entry.totalsByCurrency).forEach(([currency, t]) => {
            rows.push([entry.name, currency, formatNumber(t.revenue), String(t.bookingCount)]);
        });
    });
    return {
        columns: [
            { header: nameHeader, width: CONTENT_WIDTH * 0.4 },
            { header: 'Currency', width: CONTENT_WIDTH * 0.18 },
            { header: 'Revenue', width: CONTENT_WIDTH * 0.24, align: 'right' },
            { header: 'Bookings', width: CONTENT_WIDTH * 0.18, align: 'right' },
        ],
        rows,
    };
}

function trendTable(result: RevenueMetricsResult): Table {
    const rows: string[][] = [];
    result.trend.forEach((bucket) => {
        const currencies = Object.entries(bucket.totalsByCurrency);
        if (currencies.length === 0) {
            rows.push([bucket.label, '-', '0.00', '0']);
            return;
        }
        currencies.forEach(([currency, t]) => {
            rows.push([bucket.label, currency, formatNumber(t.revenue), String(t.bookingCount)]);
        });
    });
    return {
        columns: [
            { header: 'Period', width: CONTENT_WIDTH * 0.34 },
            { header: 'Currency', width: CONTENT_WIDTH * 0.18 },
            { header: 'Revenue', width: CONTENT_WIDTH * 0.28, align: 'right' },
            { header: 'Bookings', width: CONTENT_WIDTH * 0.2, align: 'right' },
        ],
        rows,
    };
}

function windowLabel(filters: RevenueFilters): string {
    switch (filters.windowMode) {
        case 'thisMonth': return 'This Month';
        case 'thisYear': return 'This Year';
        case 'custom': return `${filters.customStart ?? '?'} to ${filters.customEnd ?? '?'}`;
        case 'allTime': return 'All Time';
    }
}

/**
 * Builds a text/table-only PDF summary of the current Revenue Metrics view
 * (no embedded charts, per plan) - totals by currency, the trend series, and
 * the source/country/property breakdowns, each as its own paginated table.
 */
export async function buildRevenueMetricsPdf(
    result: RevenueMetricsResult,
    filters: RevenueFilters,
    propertyLabel: string
): Promise<Uint8Array> {
    const { PDFDocument, rgb } = await import('pdf-lib');
    const doc = await PDFDocument.create();
    const fonts = await loadFonts(doc);

    const black = rgb(0, 0, 0);
    const gray = rgb(0.35, 0.35, 0.35);

    const cursor: Cursor = { page: newPage(doc), y: PAGE_HEIGHT - MARGIN };

    drawTitle(doc, cursor, fonts, 'Revenue Metrics Report', black);

    drawParagraph(doc, cursor, fonts, `Property: ${propertyLabel}`, gray);
    drawParagraph(doc, cursor, fonts, `Window: ${windowLabel(filters)}  -  Granularity: ${filters.granularity === 'month' ? 'Monthly' : 'Yearly'}`, gray);
    drawParagraph(doc, cursor, fonts, `Sources: ${filters.sources.length > 0 ? filters.sources.join(', ') : 'All'}`, gray);
    drawParagraph(doc, cursor, fonts, `Countries: ${filters.countries.length > 0 ? filters.countries.join(', ') : 'All'}`, gray);
    drawParagraph(doc, cursor, fonts, `Imported data included: ${filters.includeImported ? 'Yes' : 'No'}`, gray);
    drawParagraph(doc, cursor, fonts, `Generated: ${format(new Date(), 'dd MMM yyyy, HH:mm')}`, gray);

    drawSectionHeading(doc, cursor, fonts, 'Totals by Currency', black);
    drawTable(doc, cursor, currencyTotalsTable(result.totalsByCurrency), fonts, rgb);

    drawSectionHeading(doc, cursor, fonts, 'Revenue Trend', black);
    drawTable(doc, cursor, trendTable(result), fonts, rgb);

    drawSectionHeading(doc, cursor, fonts, 'By Source', black);
    drawTable(doc, cursor, breakdownTable(result.bySource, 'Source'), fonts, rgb);

    drawSectionHeading(doc, cursor, fonts, 'By Country', black);
    drawTable(doc, cursor, breakdownTable(result.byCountry, 'Country'), fonts, rgb);

    drawSectionHeading(doc, cursor, fonts, 'By Property', black);
    drawTable(doc, cursor, breakdownTable(result.byProperty, 'Property'), fonts, rgb);

    return doc.save();
}

/** Blob -> createObjectURL -> hidden <a download> click -> revokeObjectURL, matching the pattern used for invoice PDF downloads (InvoicePreviewPage.tsx). */
export function downloadPdf(bytes: Uint8Array, fileName: string): void {
    const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}
