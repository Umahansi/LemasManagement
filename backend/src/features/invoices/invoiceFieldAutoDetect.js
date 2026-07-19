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
exports.detectTemplateFields = detectTemplateFields;
const invoiceFieldCatalog_1 = require("./invoiceFieldCatalog");
// pdfjs-dist's legacy CommonJS build - the ESM build needs a DOM; this one
// works in plain Node and is all we need for text-position extraction (no
// canvas/rendering involved).
// eslint-disable-next-line @typescript-eslint/no-var-requires
const pdfjsLib = require("pdfjs-dist/legacy/build/pdf.js");
// Tolerances tuned against real hand-made invoice templates (see
// backend/scripts/migrate-templates.ts for the ground truth these were
// checked against) - text nominally "on the same row" can differ by a few
// points in baseline y (a bold/larger label next to a smaller value often
// sits on a slightly different baseline for optical alignment), while a gap
// under ~10pt between adjacent cells is normally still the same word/phrase
// rather than the next table column.
const LINE_Y_TOLERANCE = 4;
const CELL_GAP_THRESHOLD = 10;
const NEARBY_LINE_MAX_DISTANCE = 15;
const HEADER_MAX_LINES_ABOVE = 8;
const HEADER_MAX_Y_DISTANCE = 45;
const HEADER_MAX_X_DISTANCE = 60;
// A "label below" match isn't a column-aligned layout the way a table header
// is - the label commonly sits in a left/center column while its value sits
// in a far-right value column on the line below (e.g. "TOTAL DUE" ... far to
// the right, "{due}" on the line above it), so it gets a looser x tolerance.
const LABEL_BELOW_MAX_X_DISTANCE = 160;
const MIN_WIDTH_BY_TYPE = {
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
const CONTEXTUAL_ALIASES = [
    { text: "total", context: "column", key: "tableTotal" },
    { text: "amount", context: "column", key: "tableTotal" },
    { text: "total", context: "line", key: "summaryTotal" },
];
function normalize(text) {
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
const BRACE_TAG_RE = /\{[^}]+\}/;
const BRACE_TAG_RE_GLOBAL = /\{[^}]+\}/g;
function hasBraceTag(raw) {
    return BRACE_TAG_RE.test(raw.trim());
}
function isPlaceholderText(raw) {
    const trimmed = raw.trim();
    if (!trimmed)
        return false;
    if (hasBraceTag(trimmed))
        return true;
    if (/^[-_]+$/.test(trimmed))
        return true;
    return false;
}
function resolveKeyForLabel(labelText, context) {
    var _a, _b;
    const normalizedLabel = normalize(labelText);
    if (!normalizedLabel)
        return null;
    for (const entry of CONTEXTUAL_ALIASES) {
        if (entry.context === context && normalize(entry.text) === normalizedLabel) {
            return entry.key;
        }
    }
    let best = null;
    for (const entry of invoiceFieldCatalog_1.INVOICE_FIELD_CATALOG) {
        for (const alias of (_a = entry.aliases) !== null && _a !== void 0 ? _a : []) {
            const normalizedAlias = normalize(alias);
            if (normalizedAlias && normalizedAlias === normalizedLabel) {
                const specificity = normalizedAlias.split(" ").length;
                if (!best || specificity > best.specificity) {
                    best = { key: entry.key, specificity };
                }
            }
        }
    }
    return (_b = best === null || best === void 0 ? void 0 : best.key) !== null && _b !== void 0 ? _b : null;
}
function extractLines(pdfBytes) {
    return __awaiter(this, void 0, void 0, function* () {
        // pdfjs-dist rejects a Node Buffer even though it's a Uint8Array subclass -
        // it specifically checks the constructor, so this needs an actual Uint8Array.
        const data = new Uint8Array(pdfBytes);
        const doc = yield pdfjsLib.getDocument({ data }).promise;
        const page = yield doc.getPage(1);
        const content = yield page.getTextContent();
        const items = content.items
            .map((item) => {
            var _a;
            return ({
                str: String((_a = item.str) !== null && _a !== void 0 ? _a : ""),
                x: item.transform[4],
                y: item.transform[5],
                width: item.width || 0,
                height: item.height || 10,
            });
        })
            .filter((item) => item.str.trim().length > 0);
        const sorted = [...items].sort((a, b) => b.y - a.y);
        const lines = [];
        for (const item of sorted) {
            const line = lines.find((candidate) => {
                const first = candidate[0];
                return first !== undefined && Math.abs(first.y - item.y) <= LINE_Y_TOLERANCE;
            });
            if (line)
                line.push(item);
            else
                lines.push([item]);
        }
        return lines.map((line) => {
            const sortedLine = [...line].sort((a, b) => a.x - b.x);
            const cells = [];
            for (const item of sortedLine) {
                const last = cells[cells.length - 1];
                const gap = last ? item.x - (last.x + last.width) : Infinity;
                // Never merge a "{Tag}" run into label text (or vice versa) even
                // if visually adjacent - e.g. "Advance Payment (" next to
                // "{advance date}" next to "):" is one printed phrase but must
                // stay three cells, or the embedded tag would make the whole
                // label misread as itself being a placeholder to fill in. A lone
                // dash isn't restricted the same way - it's ordinary word
                // punctuation as often as it's a blank-value marker (e.g. the
                // hyphen in "Check-In"), and gap alone already keeps a genuinely
                // isolated blank-value dash in its own cell.
                const sameKind = last ? hasBraceTag(item.str) === hasBraceTag(last.text) : true;
                if (last && gap < CELL_GAP_THRESHOLD && sameKind) {
                    // A small positive gap between text runs is normally a word
                    // boundary pdfjs didn't represent with a literal space glyph
                    // (e.g. a wrapped table header split into "Number"/"of") - an
                    // effectively-zero gap is the same word split across runs.
                    last.text += gap > 1 ? ` ${item.str}` : item.str;
                    last.width = item.x + item.width - last.x;
                    last.height = Math.max(last.height, item.height);
                }
                else {
                    cells.push({ text: item.str, x: item.x, y: item.y, width: item.width, height: item.height });
                }
            }
            return withSyntheticBlankValue(cells);
        });
    });
}
// Some templates leave a value slot as genuinely empty space after a label's
// colon ("Email :" with nothing typed after it) rather than a "{Tag}" or a
// dash - there's no text there at all for pdfjs to report, so nothing to
// detect unless we specifically recognize "line ends in a bare colon" as its
// own blank-value marker and synthesize a placeholder cell to fill.
const SYNTHETIC_BLANK_WIDTH = 140;
function withSyntheticBlankValue(cells) {
    const last = cells[cells.length - 1];
    if (!last || last.text.trim() !== ":")
        return cells;
    return [
        ...cells,
        {
            text: "-",
            x: last.x + last.width + 6,
            y: last.y,
            width: SYNTHETIC_BLANK_WIDTH,
            height: last.height,
        },
    ];
}
function nearestByX(cellCenter, pool) {
    let nearest = null;
    let nearestDist = Infinity;
    for (const candidate of pool) {
        const candidateCenter = candidate.x + candidate.width / 2;
        const dist = Math.abs(candidateCenter - cellCenter);
        if (dist < nearestDist) {
            nearestDist = dist;
            nearest = candidate;
        }
    }
    return nearest ? { cell: nearest, dist: nearestDist } : null;
}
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
function detectTemplateFields(pdfBytes) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b;
        const lines = yield extractLines(pdfBytes);
        const fields = [];
        const poolNearbyLines = (fromIndex, step, maxLines, maxDistance, refY) => {
            const pool = [];
            let index = fromIndex;
            let scanned = 0;
            while (index >= 0 && index < lines.length && scanned < maxLines) {
                const candidateLine = lines[index];
                const first = candidateLine === null || candidateLine === void 0 ? void 0 : candidateLine[0];
                if (!candidateLine || !first)
                    break;
                if (Math.abs(first.y - refY) > maxDistance)
                    break;
                if (!candidateLine.some((c) => isPlaceholderText(c.text))) {
                    pool.push(...candidateLine);
                }
                index += step;
                scanned++;
            }
            return pool;
        };
        for (const [lineIndex, line] of lines.entries()) {
            for (const [cellIndex, cell] of line.entries()) {
                if (!isPlaceholderText(cell.text))
                    continue;
                let key = null;
                // Strategy 0: the placeholder cell's own label. Some fields are
                // one compound phrase where the resolver regenerates the whole
                // thing, not just an isolated value - e.g. an entire
                // "Advance Payment ({date}):" run is a single pdfjs text item,
                // never split into separate cells, so its own text (stripped of
                // the tag) can be its own label. Uses the cell's own full box.
                if (hasBraceTag(cell.text)) {
                    const ownLabel = cell.text.replace(BRACE_TAG_RE_GLOBAL, " ");
                    if (normalize(ownLabel)) {
                        key = resolveKeyForLabel(ownLabel, "line");
                    }
                }
                // Strategy 1: nearest real label to the left on the same line -
                // skip placeholders and bare punctuation (e.g. a lone ":"), but
                // stop at the first real word run whether or not it matches, so
                // we don't wander past it into unrelated earlier text.
                for (let i = cellIndex - 1; i >= 0; i--) {
                    const candidate = line[i];
                    if (candidate === undefined || isPlaceholderText(candidate.text))
                        continue;
                    if (!normalize(candidate.text))
                        continue;
                    key = resolveKeyForLabel(candidate.text, "line");
                    break;
                }
                // Strategy 2: nearest x-aligned header pooled from the
                // non-placeholder lines above (table columns).
                if (!key) {
                    const cellCenter = cell.x + cell.width / 2;
                    const pool = poolNearbyLines(lineIndex - 1, -1, HEADER_MAX_LINES_ABOVE, HEADER_MAX_Y_DISTANCE, cell.y);
                    const match = nearestByX(cellCenter, pool);
                    if (match && match.dist < HEADER_MAX_X_DISTANCE) {
                        key = resolveKeyForLabel(match.cell.text, "column");
                    }
                }
                // Strategy 3: nearest x-aligned label pooled from the
                // non-placeholder lines just below (a label whose baseline sits
                // lower than its value).
                if (!key) {
                    const cellCenter = cell.x + cell.width / 2;
                    const pool = poolNearbyLines(lineIndex + 1, 1, 2, NEARBY_LINE_MAX_DISTANCE, cell.y);
                    const match = nearestByX(cellCenter, pool);
                    if (match && match.dist < LABEL_BELOW_MAX_X_DISTANCE) {
                        key = resolveKeyForLabel(match.cell.text, "line");
                    }
                }
                if (!key)
                    continue;
                const catalogEntry = invoiceFieldCatalog_1.INVOICE_FIELD_CATALOG.find((entry) => entry.key === key);
                const minWidth = (_b = MIN_WIDTH_BY_TYPE[(_a = catalogEntry === null || catalogEntry === void 0 ? void 0 : catalogEntry.type) !== null && _a !== void 0 ? _a : "text"]) !== null && _b !== void 0 ? _b : 60;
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
    });
}
//# sourceMappingURL=invoiceFieldAutoDetect.js.map