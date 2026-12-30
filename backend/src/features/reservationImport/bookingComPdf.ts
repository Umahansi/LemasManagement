// Reads Booking.com's Reservations page saved as a PDF (the extranet's
// "Print reservation list", or the browser's Print > Save as PDF).
//
// A PDF has no table in it, only pieces of text with a position on the page.
// So the reading is geometric:
//
//   1. pdf.js gives every piece of text with its x and y.
//   2. The header row ("Guest Name ... Booking number") is found - all of
//      its labels sit on one line - and each label's x marks where its
//      column starts.
//   3. Text below the header is grouped into lines by y, and each piece goes
//      to the column its x falls in.
//   4. A reservation starts on the line carrying a booking number. The lines
//      after it, until the next one, are its overflow: the "2 adults" under
//      the guest's name, a room name that wrapped.
//
// Everything that is not a reservation - the browser's own header and footer,
// the pager, the totals box, the "Advice" widget - is dropped by step 4: it
// has no booking number.
//
// No guesswork is involved, which also means a change to Booking.com's layout
// shows up as "no reservations found" rather than as wrong bookings.

export type PdfItem = { page: number; text: string; x: number; y: number };

export type BookingComRow = {
    guestName: string;
    adults: number | null;
    children: number | null;
    /** ISO day. */
    checkIn: string;
    checkOut: string;
    /** "2 x Double Room" is 2. */
    rooms: number;
    roomName: string;
    bookedOn: string | null;
    status: 'ok' | 'cancelled' | 'no-show' | 'other';
    statusText: string;
    /** Whole reservation, as Booking.com shows it. */
    price: number | null;
    commission: number | null;
    currency: string | null;
    bookingNumber: string;
};

export type ParseResult = { rows: BookingComRow[]; pages: number; problems: string[] };

const HEADERS = ['Guest Name', 'Check-in', 'Check-out', 'Rooms', 'Booked on', 'Status', 'Price', 'Commission', 'Booking number'] as const;
type Column = (typeof HEADERS)[number];

const LINE_TOLERANCE = 3;
// How far below its first line a reservation's overflow can sit, in PDF points
// (a name wrapped over two lines plus "2 adults" is about 25).
const MAX_OVERFLOW = 36;
const BOOKING_NUMBER = /^\d{9,12}$/;
const MONTHS: Record<string, number> = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

/** "Jan 12, 2027" -> "2027-01-12". Also takes "12 Jan 2027". */
export function parseDay(text: string | undefined): string | null {
    if (!text) return null;
    const t = text.trim();
    let m = t.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/);
    let month: number | undefined, dayOf: number, year: number;
    if (m) { month = MONTHS[m[1]!.slice(0, 4).toLowerCase()] ?? MONTHS[m[1]!.slice(0, 3).toLowerCase()]; dayOf = +m[2]!; year = +m[3]!; }
    else {
        m = t.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/);
        if (!m) return null;
        dayOf = +m[1]!; month = MONTHS[m[2]!.slice(0, 3).toLowerCase()]; year = +m[3]!;
    }
    if (!month || dayOf < 1 || dayOf > 31) return null;
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(dayOf).padStart(2, '0')}`;
    const check = new Date(`${iso}T00:00:00Z`);
    return Number.isNaN(check.getTime()) || check.getUTCDate() !== dayOf ? null : iso;
}

/** "US$1,045.39" -> { amount: 1045.39, currency: "USD" }. */
export function parseMoney(text: string | undefined): { amount: number; currency: string | null } | null {
    if (!text) return null;
    const m = text.replace(/\s/g, '').match(/^(US\$|\$|€|£|LKR|Rs\.?|[A-Z]{3})?(-?[\d,]+(?:\.\d+)?)$/);
    if (!m) return null;
    const amount = Number(m[2]!.replace(/,/g, ''));
    if (!Number.isFinite(amount)) return null;
    const sym = m[1] ?? '';
    const currency = sym === 'US$' || sym === '$' ? 'USD' : sym === '€' ? 'EUR' : sym === '£' ? 'GBP'
        : /^(LKR|Rs)/.test(sym) ? 'LKR' : sym || null;
    return { amount, currency };
}

function statusOf(text: string): BookingComRow['status'] {
    if (/cancel/i.test(text)) return 'cancelled';
    if (/no.?show/i.test(text)) return 'no-show';
    if (/^ok$/i.test(text.trim())) return 'ok';
    return 'other';
}

type Line = { y: number; items: PdfItem[] };
type Header = { y: number; columns: { name: Column; from: number }[] };

function linesOf(items: PdfItem[]): Line[] {
    const lines: Line[] = [];
    for (const item of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
        const line = lines.find((l) => Math.abs(l.y - item.y) <= LINE_TOLERANCE);
        if (line) line.items.push(item); else lines.push({ y: item.y, items: [item] });
    }
    for (const l of lines) l.items.sort((a, b) => a.x - b.x);
    return lines;
}

/** The header line of one page: the line holding most of the column labels. */
function headerOf(lines: Line[]): Header | null {
    let best: Header | null = null;
    for (const line of lines) {
        const columns: { name: Column; from: number }[] = [];
        for (const name of HEADERS) {
            const hit = line.items.find((i) => i.text.trim() === name);
            if (hit) columns.push({ name, from: hit.x });
        }
        // Booking number and the dates are what a reservation cannot do without.
        const usable = ['Guest Name', 'Check-in', 'Check-out', 'Booking number'].every((n) => columns.some((c) => c.name === n));
        if (usable && (!best || columns.length > best.columns.length)) best = { y: line.y, columns: columns.sort((a, b) => a.from - b.from) };
    }
    return best;
}

/** The pure part: from positioned text to reservations. */
export function parseBookingComItems(items: PdfItem[]): ParseResult {
    const problems: string[] = [];
    const rows: BookingComRow[] = [];
    const pages = [...new Set(items.map((i) => i.page))].sort((a, b) => a - b);
    let lastHeader: Header | null = null;

    for (const page of pages) {
        const lines = linesOf(items.filter((i) => i.page === page));
        // A page without its own header (a long list printed across pages)
        // keeps the columns of the page before.
        const own: Header | null = headerOf(lines);
        const header: Header | null = own ?? lastHeader;
        if (!header) continue;
        const ownHeader = own !== null;
        lastHeader = header;
        const columnOf = (x: number): Column | undefined => {
            let found: Column | undefined;
            // A little slack to the left: values sit flush with their label.
            for (const c of header.columns) if (x >= c.from - 4) found = c.name;
            return found;
        };

        let current: Record<string, string[]> | null = null;
        let currentY = 0;
        for (const line of lines) {
            if (ownHeader && line.y >= header.y - 1) continue;      // the header and everything above it
            const cells: Partial<Record<Column, string[]>> = {};
            for (const item of line.items) {
                const col = columnOf(item.x);
                if (col) (cells[col] ??= []).push(item.text.trim());
            }
            const number = (cells['Booking number'] ?? []).find((t) => BOOKING_NUMBER.test(t));
            if (number) {
                current = {};
                currentY = line.y;
                for (const [k, v] of Object.entries(cells)) current[k] = [...v];
                rows.push(toRow(current, problems));
                continue;
            }
            // Overflow of the reservation above - "2 adults" under the name, a
            // room name that wrapped - is close below it and sits only in
            // those two columns. The pager ("Page 1 · Back · Next · Show 50")
            // and the totals box fail one test or the other.
            const onlyOverflowColumns = Object.keys(cells).every((k) => k === 'Guest Name' || k === 'Rooms');
            if (current && Object.keys(cells).length && onlyOverflowColumns && currentY - line.y <= MAX_OVERFLOW) {
                if (cells['Guest Name']) current['Guest Name'] = [...(current['Guest Name'] ?? []), ...cells['Guest Name']];
                if (cells['Rooms']) current['Rooms'] = [...(current['Rooms'] ?? []), ...cells['Rooms']];
                rows[rows.length - 1] = toRow(current, problems, true);
            } else if (Object.keys(cells).length) {
                current = null;
            }
        }
    }

    // A reservation split across a page break may be read twice.
    const seen = new Set<string>();
    const unique = rows.filter((r) => (seen.has(r.bookingNumber) ? false : (seen.add(r.bookingNumber), true)));
    if (unique.length === 0) problems.push('No reservations were found. Is this the Booking.com Reservations page saved as a PDF?');
    return { rows: unique, pages: pages.length, problems: [...new Set(problems)] };
}

function toRow(cells: Record<string, string[]>, problems: string[], quiet = false): BookingComRow {
    const join = (k: Column) => (cells[k] ?? []).join(' ').replace(/\s+/g, ' ').trim();
    const guestText = join('Guest Name');
    const adults = guestText.match(/(\d+)\s+adults?/i);
    const children = guestText.match(/(\d+)\s+(?:child|children|kids?)\b/i);
    const guestName = guestText
        .replace(/\d+\s+adults?.*$/i, '')
        .replace(/\d+\s+(?:child|children).*$/i, '')
        .replace(/\bGenius\b/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    const roomText = join('Rooms');
    const qty = roomText.match(/^(\d+)\s*x\s*/i);
    const checkIn = parseDay(join('Check-in'));
    const checkOut = parseDay(join('Check-out'));
    const price = parseMoney(join('Price'));
    const commission = parseMoney(join('Commission'));
    const bookingNumber = (cells['Booking number'] ?? []).find((t) => BOOKING_NUMBER.test(t)) ?? '';
    if (!quiet && (!checkIn || !checkOut)) problems.push(`Booking ${bookingNumber}: could not read its dates`);
    const statusText = join('Status');
    return {
        guestName: guestName || 'Booking.com Guest',
        adults: adults ? Number(adults[1]) : null,
        children: children ? Number(children[1]) : null,
        checkIn: checkIn ?? '',
        checkOut: checkOut ?? '',
        rooms: qty ? Number(qty[1]) : 1,
        roomName: roomText.replace(/^\d+\s*x\s*/i, '').trim(),
        bookedOn: parseDay(join('Booked on')),
        status: statusOf(statusText),
        statusText,
        price: price?.amount ?? null,
        commission: commission?.amount ?? null,
        currency: price?.currency ?? commission?.currency ?? null,
        bookingNumber,
    };
}

/** Pulls the positioned text out of a PDF, every page. */
export async function pdfItems(bytes: Uint8Array): Promise<PdfItem[]> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
    // pdf.js checks the constructor, so a Node Buffer has to become a plain Uint8Array.
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
    const items: PdfItem[] = [];
    for (let page = 1; page <= doc.numPages; page++) {
        const content = await (await doc.getPage(page)).getTextContent();
        for (const it of content.items as { str?: string; transform: number[] }[]) {
            const text = String(it.str ?? '').trim();
            if (text) items.push({ page, text, x: it.transform[4]!, y: it.transform[5]! });
        }
    }
    return items;
}

export async function parseBookingComPdf(bytes: Uint8Array): Promise<ParseResult> {
    return parseBookingComItems(await pdfItems(bytes));
}
