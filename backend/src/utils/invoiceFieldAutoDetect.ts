import { INVOICE_FIELD_CATALOG } from "./invoiceFieldCatalog";
import type { TemplateField } from "./invoicePdfRenderer";

// pdfjs-dist's legacy CommonJS build - the ESM build needs a DOM; this one
// works in plain Node and is all we need for text-position extraction (no
// canvas/rendering involved).
// eslint-disable-next-line @typescript-eslint/no-var-requires
const pdfjsLib = require("pdfjs-dist/legacy/build/pdf.js");

type TextItem = { str: string; x: number; y: number; width: number; height: number };
type Cell = { text: string; x: number; y: number; width: number; height: number };

// Tolerances tuned against real hand-made invoice templates (see
// backend/scripts/migrate-templates.ts for the ground truth these were
// checked against) - text on the same printed line can differ by a point or
// two in baseline y; a gap under ~10pt is normally still the same word/phrase
// rather than the next table column.
const LINE_Y_TOLERANCE = 2.5;
const CELL_GAP_THRESHOLD = 10;
const HEADER_MAX_LINES_ABOVE = 8;
const HEADER_MAX_Y_DISTANCE = 45;
const HEADER_MAX_X_DISTANCE = 60;

const MIN_WIDTH_BY_TYPE: Record<string, number> = {
    text: 80,
    date: 55,
    currency: 60,
    number: 40,
};
const MIN_HEIGHT = 11;

// Aliases that only apply in one structural context - "Total" alone means
// something different as a table column header ("Reservation Row Total")
// vs. a summary-box line label ("Total" as in "Total payable"), so these are
// resolved separately from each catalog entry's own (unambiguous) aliases.
const CONTEXTUAL_ALIASES: { text: string; context: "line" | "column"; key: string }[] = [
    { text: "total", context: "column", key: "tableTotal" },
    { text: "amount", context: "column", key: "tableTotal" },
    { text: "total", context: "line", key: "summaryTotal" },
];

function normalize(text: string): string {
    return text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .replace(/\s+/g, " ");
}

// A template's own fill-in-the-blank markers - either a "{Tag}" placeholder
// or a lone run of dashes/underscores standing in for a blank value. Only
// cells matching this are candidates for auto-mapping; everything else is
// left as the template's static text (e.g. a villa's baked-in room name),
// so auto-detection can never overwrite content the template author intended
// to keep.
function isPlaceholderText(raw: string): boolean {
    const trimmed = raw.trim();
    if (!trimmed) return false;
    if (/\{[^}]+\}/.test(trimmed)) return true;
    if (/^[-_]+$/.test(trimmed)) return true;
    return false;
}

function resolveKeyForLabel(labelText: string, context: "line" | "column"): string | null {
    const normalizedLabel = normalize(labelText);
    if (!normalizedLabel) return null;

    for (const entry of CONTEXTUAL_ALIASES) {
        if (entry.context === context && normalize(entry.text) === normalizedLabel) {
            return entry.key;
        }
    }

    let best: { key: string; specificity: number } | null = null;
    for (const entry of INVOICE_FIELD_CATALOG) {
        for (const alias of entry.aliases ?? []) {
            const normalizedAlias = normalize(alias);
            if (normalizedAlias && normalizedAlias === normalizedLabel) {
                const specificity = normalizedAlias.split(" ").length;
                if (!best || specificity > best.specificity) {
                    best = { key: entry.key, specificity };
                }
            }
        }
    }
    return best?.key ?? null;
}

export async function extractLines(pdfBytes: Uint8Array): Promise<Cell[][]> {
    // pdfjs-dist rejects a Node Buffer even though it's a Uint8Array subclass -
    // it specifically checks the constructor, so this needs an actual Uint8Array.
    const data = new Uint8Array(pdfBytes);
    const doc = await pdfjsLib.getDocument({ data }).promise;
    const page = await doc.getPage(1);
    const content = await page.getTextContent();

    const items: TextItem[] = content.items
        .map((item: any) => ({
            str: String(item.str ?? ""),
            x: item.transform[4] as number,
            y: item.transform[5] as number,
            width: (item.width as number) || 0,
            height: (item.height as number) || 10,
        }))
        .filter((item: TextItem) => item.str.trim().length > 0);

    const sorted = [...items].sort((a, b) => b.y - a.y);
    const lines: TextItem[][] = [];
    for (const item of sorted) {
        const line = lines.find((candidate) => {
            const first = candidate[0];
            return first !== undefined && Math.abs(first.y - item.y) <= LINE_Y_TOLERANCE;
        });
        if (line) line.push(item);
        else lines.push([item]);
    }

    return lines.map((line) => {
        const sortedLine = [...line].sort((a, b) => a.x - b.x);
        const cells: Cell[] = [];
        for (const item of sortedLine) {
            const last = cells[cells.length - 1];
            const gap = last ? item.x - (last.x + last.width) : Infinity;
            if (last && gap < CELL_GAP_THRESHOLD) {
                last.text += item.str;
                last.width = item.x + item.width - last.x;
                last.height = Math.max(last.height, item.height);
            } else {
                cells.push({ text: item.str, x: item.x, y: item.y, width: item.width, height: item.height });
            }
        }
        return cells;
    });
}

/**
 * Scans a freshly-uploaded template for its own fill-in-the-blank markers
 * ("{Guest Name}", a lone "-", etc.) and matches each one to a catalog field
 * by the label immediately next to it - either on the same line ("Attention
 * : {Guest Name}", "SUB TOTAL {total}") or, for table columns where the
 * label is a header on the line above rather than beside the value ("Room
 * Type | Check-In | ..." above "Whole Bungalow {check in} ..."), the nearest
 * x-aligned header cell.
 *
 * Purely content-driven from the uploaded PDF's own text - no property or
 * template-specific logic. A template with no such markers simply yields no
 * auto-detected fields, and the admin maps it by hand as before.
 */
export async function detectTemplateFields(pdfBytes: Uint8Array): Promise<TemplateField[]> {
    const lines = await extractLines(pdfBytes);
    const fields: TemplateField[] = [];

    for (const [lineIndex, line] of lines.entries()) {
        for (const [cellIndex, cell] of line.entries()) {
            if (!isPlaceholderText(cell.text)) continue;

            let key: string | null = null;

            for (let i = cellIndex - 1; i >= 0; i--) {
                const candidate = line[i];
                if (candidate === undefined || isPlaceholderText(candidate.text)) continue;
                key = resolveKeyForLabel(candidate.text, "line");
                break;
            }

            if (!key) {
                for (
                    let above = lineIndex - 1;
                    above >= 0 && lineIndex - above <= HEADER_MAX_LINES_ABOVE;
                    above--
                ) {
                    const headerLine = lines[above];
                    const headerFirst = headerLine?.[0];
                    if (!headerLine || !headerFirst) continue;
                    if (headerLine.some((c) => isPlaceholderText(c.text))) continue;
                    if (Math.abs(headerFirst.y - cell.y) > HEADER_MAX_Y_DISTANCE) break;

                    const cellCenter = cell.x + cell.width / 2;
                    let nearest: Cell | null = null;
                    let nearestDist = Infinity;
                    for (const headerCell of headerLine) {
                        const headerCenter = headerCell.x + headerCell.width / 2;
                        const dist = Math.abs(headerCenter - cellCenter);
                        if (dist < nearestDist) {
                            nearestDist = dist;
                            nearest = headerCell;
                        }
                    }
                    if (nearest && nearestDist < HEADER_MAX_X_DISTANCE) {
                        key = resolveKeyForLabel(nearest.text, "column");
                    }
                    break;
                }
            }

            if (!key) continue;

            const catalogEntry = INVOICE_FIELD_CATALOG.find((entry) => entry.key === key);
            const minWidth = MIN_WIDTH_BY_TYPE[catalogEntry?.type ?? "text"] ?? 60;

            fields.push({
                key,
                x: Math.max(0, cell.x - 1),
                y: Math.max(0, cell.y - 1),
                width: Math.max(cell.width + 4, minWidth),
                height: Math.max(cell.height + 3, MIN_HEIGHT),
            });
        }
    }

    return fields;
}
