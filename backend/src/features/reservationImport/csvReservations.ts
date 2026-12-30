// Reads a platform's reservation list exported as CSV (Booking.com's
// Reservations > Download, Agoda's and Expedia's booking exports, or the same
// list opened in Excel and saved as CSV).
//
// Unlike the PDF there is a real table here, so the work is only in finding
// it: the header row is the first row naming a booking number, a check-in and
// a check-out, and every column is found by its heading - in any order, under
// any of the names the platforms use for it. Columns that are not recognised
// are ignored. A row without a booking number is not a reservation (totals,
// blank lines) and is dropped.

import { parseDay, parseMoney, type BookingComRow, type ParseResult } from './bookingComPdf';

type Field =
    | 'bookingNumber' | 'guestName' | 'bookedBy' | 'checkIn' | 'checkOut' | 'roomName' | 'roomCount'
    | 'adults' | 'children' | 'people' | 'bookedOn' | 'status' | 'price' | 'net' | 'currency' | 'commission';

// Headings, lower-cased, with spaces, dots, dashes and brackets squeezed out
// (see key()). First match wins, so the more specific names come first.
const ALIASES: Record<Field, string[]> = {
    bookingNumber: ['booknumber', 'bookingnumber', 'bookingno', 'reservationnumber', 'reservationno', 'bookingid', 'reservationid',
        'confirmationnumber', 'confirmationno', 'itinerarynumber', 'itineraryid', 'bookingreference', 'reference'],
    guestName: ['guestnames', 'guestname', 'leadguest', 'leadguestname', 'customername', 'guest', 'name'],
    bookedBy: ['bookedby', 'bookername', 'booker'],
    checkIn: ['checkin', 'checkindate', 'arrival', 'arrivaldate', 'startdate', 'from'],
    checkOut: ['checkout', 'checkoutdate', 'departure', 'departuredate', 'enddate', 'to'],
    roomName: ['unittype', 'roomtype', 'roomname', 'room', 'accommodation', 'rooms'],
    roomCount: ['numberofrooms', 'noofrooms', 'roomcount', 'rooms'],
    adults: ['adults', 'noofadults', 'numberofadults'],
    children: ['children', 'noofchildren', 'numberofchildren', 'kids'],
    people: ['people', 'guests', 'persons', 'pax', 'noofguests', 'numberofguests', 'occupancy'],
    bookedOn: ['bookedon', 'bookingdate', 'datebooked', 'reservationdate', 'createdon', 'created', 'bookeddate'],
    status: ['status', 'bookingstatus', 'reservationstatus'],
    // The sale - what the guest paid, commission included. Lemas records
    // bookings at that, so these come before anything that could be a payout.
    // Agoda calls the sale "Reference sell inclusive"; Booking.com "Price" / "Total price".
    price: ['referencesellinclusive', 'sellinclusive', 'referencesell', 'totalinclusive', 'sellingprice', 'sellingrate', 'sellingamount', 'sellamount', 'totalsellingprice', 'grossamount', 'grossprice', 'gross',
        'guesttotal', 'totalguestpayment', 'price', 'totalprice', 'total', 'totalamount', 'bookingvalue', 'amount'],
    // What the property receives, commission taken off. Used only to work the
    // sale out (net + commission) when the file has no sale column.
    // Agoda: "Base rate" / "Net inclusive".
    net: ['baserate', 'netinclusive', 'netexclusive', 'netamount', 'netprice', 'netrate', 'net', 'payout', 'hostpayout', 'amounttohotel', 'amountpayable', 'netrevenue', 'propertyrevenue'],
    currency: ['currency', 'currencycode'],
    // Agoda calls its commission "Compensation".
    commission: ['commissionamount', 'commission', 'compensation'],
};

const key = (heading: string) => heading.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9%]/g, '');
const BOOKING_NUMBER = /^\d{6,14}$/;

/** Splits CSV text into rows of cells: quotes, doubled quotes and line breaks inside quotes. */
export function csvRows(text: string): string[][] {
    const body = text.replace(/^\uFEFF/, '');
    const firstLine = body.split(/\r?\n/, 1)[0] ?? '';
    // Excel in many locales saves with ";" - take whichever separator the first line uses most.
    const sep = [',', ';', '\t'].map((s) => [s, firstLine.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < body.length; i++) {
        const c = body[i]!;
        if (quoted) {
            if (c === '"' && body[i + 1] === '"') { cell += '"'; i++; }
            else if (c === '"') quoted = false;
            else cell += c;
        } else if (c === '"') quoted = true;
        else if (c === sep) { row.push(cell); cell = ''; }
        else if (c === '\n' || c === '\r') {
            if (c === '\r' && body[i + 1] === '\n') i++;
            row.push(cell); rows.push(row); row = []; cell = '';
        } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.map((r) => r.map((v) => v.trim())).filter((r) => r.some(Boolean));
}

function columnsOf(header: string[]): Partial<Record<Field, number>> {
    const keys = header.map(key);
    const used = new Set<number>();
    const cols: Partial<Record<Field, number>> = {};
    // Booking number and dates first, so "from"/"to" or "name" can't take theirs.
    for (const field of Object.keys(ALIASES) as Field[]) {
        for (const alias of ALIASES[field]) {
            const at = keys.findIndex((k, i) => k === alias && !used.has(i));
            if (at >= 0) { cols[field] = at; used.add(at); break; }
        }
    }
    // "Rooms" is a count on some exports and a name on others; it was offered
    // to roomName first. If a real room-name column exists too, it is the count.
    if (cols.roomName !== undefined && keys[cols.roomName] === 'rooms' && cols.roomCount === undefined) {
        const other = keys.findIndex((k, i) => ['unittype', 'roomtype', 'roomname', 'room', 'accommodation'].includes(k) && i !== cols.roomName);
        if (other >= 0) { cols.roomCount = cols.roomName; cols.roomName = other; }
    }
    return cols;
}

/**
 * Dates in a file are all written one way. "2027-01-12" and "Jan 12, 2027"
 * say which day they are; "03/04/2027" does not, so the whole file is looked
 * at: a first number over 12 means day first, a second one over 12 means
 * month first. If nothing tells, day first (Sri Lanka, Booking.com's own
 * exports) - and the preview says so.
 */
function dateReader(samples: string[]): { read: (t: string) => string | null; assumed: boolean } {
    let dayFirst: boolean | null = null;
    for (const s of samples) {
        const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
        if (!m) continue;
        if (+m[1]! > 12) { dayFirst = true; break; }
        if (+m[2]! > 12) { dayFirst = false; break; }
    }
    const assumed = dayFirst === null && samples.some((s) => /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/.test(s));
    const first = dayFirst ?? true;
    const read = (text: string): string | null => {
        const t = text.trim();
        let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
        let y: number, mo: number, d: number;
        if (m) { y = +m[1]!; mo = +m[2]!; d = +m[3]!; }
        else if ((m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/))) {
            y = +m[3]! < 100 ? 2000 + +m[3]! : +m[3]!;
            [d, mo] = first ? [+m[1]!, +m[2]!] : [+m[2]!, +m[1]!];
        } else {
            // "Jan 12, 2027" or "12 Jan 2027", maybe with a time after it.
            return parseDay(t.replace(/\s+\d{1,2}:\d{2}.*$/, '').replace(/^[A-Za-z]{3},\s*/, ''));
        }
        const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const check = new Date(`${iso}T00:00:00Z`);
        return Number.isNaN(check.getTime()) || check.getUTCDate() !== d || check.getUTCMonth() + 1 !== mo ? null : iso;
    };
    return { read, assumed };
}

/** "45.39 USD", "USD 45.39", "US$45.39", "1.045,39 €" -> amount and currency. */
function money(text: string, currencyCell: string): { amount: number; currency: string | null } | null {
    let t = text.replace(/\s/g, '');
    if (!t) return null;
    let code: string | null = null;
    const tail = t.match(/^(.*?)([A-Z]{3}|€|£)$/);
    if (tail && /\d/.test(tail[1]!)) { t = tail[1]!; code = tail[2] === '€' ? 'EUR' : tail[2] === '£' ? 'GBP' : tail[2]!; }
    // "1.045,39" (comma decimals) -> "1045.39".
    if (/^\D*\d{1,3}(\.\d{3})*,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
    const parsed = parseMoney(t);
    if (!parsed) return null;
    const cur = currencyCell.trim().toUpperCase();
    return { amount: parsed.amount, currency: code ?? parsed.currency ?? (/^[A-Z]{3}$/.test(cur) ? cur : null) };
}

function statusOf(text: string): BookingComRow['status'] {
    if (/cancel/i.test(text)) return 'cancelled';
    if (/no.?show/i.test(text)) return 'no-show';
    if (/^(ok|confirmed|booked|new|modified|amended)$/i.test(text.trim())) return 'ok';
    return 'other';
}

const int = (text: string | undefined) => {
    const m = String(text ?? '').match(/\d+/);
    return m ? Number(m[0]) : null;
};

export function parseReservationCsv(text: string, platformLabel = 'Booking.com'): ParseResult {
    const rows = csvRows(text);
    const problems: string[] = [];
    const headerAt = rows.findIndex((r) => {
        const c = columnsOf(r);
        return c.bookingNumber !== undefined && c.checkIn !== undefined && c.checkOut !== undefined;
    });
    if (headerAt < 0) {
        return {
            rows: [], pages: 1,
            problems: ['No reservation table found in this CSV - it needs columns for the booking number, check-in and check-out.'],
        };
    }
    const cols = columnsOf(rows[headerAt]!);
    const cell = (r: string[], f: Field) => (cols[f] !== undefined ? (r[cols[f]!] ?? '').trim() : '');
    const body = rows.slice(headerAt + 1).filter((r) => BOOKING_NUMBER.test(cell(r, 'bookingNumber').replace(/\.0$/, '')));
    const dates = dateReader(body.flatMap((r) => [cell(r, 'checkIn'), cell(r, 'checkOut'), cell(r, 'bookedOn')]).filter(Boolean));
    if (dates.assumed) problems.push('Dates like 03/04/2027 were read day first (3 April). If that is wrong, check the dates before adding.');
    if (cols.price === undefined && cols.net !== undefined && cols.commission === undefined) {
        problems.push('The file only has the amount after commission, so the prices shown are the payout, not the sale. Export it with the total price if you can.');
    }
    if (cols.roomName === undefined) problems.push('The file has no room-type column, so every reservation needs its room type chosen by hand.');

    const out: BookingComRow[] = [];
    const seen = new Set<string>();
    for (const r of body) {
        const bookingNumber = cell(r, 'bookingNumber').replace(/\.0$/, '');
        if (seen.has(bookingNumber)) continue;
        seen.add(bookingNumber);
        const checkIn = dates.read(cell(r, 'checkIn'));
        const checkOut = dates.read(cell(r, 'checkOut'));
        if (!checkIn || !checkOut) problems.push(`Booking ${bookingNumber}: could not read its dates`);
        const roomText = cell(r, 'roomName');
        const qty = roomText.match(/^(\d+)\s*x\s*/i);
        const adults = int(cell(r, 'adults')) ?? int(cell(r, 'people'));
        const commission = cols.commission !== undefined && !/%/.test(rows[headerAt]![cols.commission]!)
            ? money(cell(r, 'commission'), cell(r, 'currency'))
            : null;
        const net = money(cell(r, 'net'), cell(r, 'currency'));
        const price = money(cell(r, 'price'), cell(r, 'currency'))
            ?? (net && commission ? { amount: Math.round((net.amount + commission.amount) * 100) / 100, currency: net.currency ?? commission.currency } : null)
            ?? net;
        const statusText = cell(r, 'status');
        out.push({
            guestName: (cell(r, 'guestName') || cell(r, 'bookedBy')).replace(/\s+/g, ' ').slice(0, 200) || `${platformLabel} Guest`,
            adults,
            children: int(cell(r, 'children')) || null,
            checkIn: checkIn ?? '',
            checkOut: checkOut ?? '',
            rooms: Math.max(1, Math.min(20, int(cell(r, 'roomCount')) ?? (qty ? Number(qty[1]) : 1))),
            roomName: roomText.replace(/^\d+\s*x\s*/i, '').trim(),
            bookedOn: cell(r, 'bookedOn') ? dates.read(cell(r, 'bookedOn')) : null,
            status: statusOf(statusText),
            statusText: statusText || 'OK',
            price: price?.amount ?? null,
            commission: commission?.amount ?? null,
            currency: price?.currency ?? commission?.currency ?? null,
            bookingNumber,
        });
    }
    if (out.length === 0) problems.push('The table was found but no row has a booking number.');
    return { rows: out, pages: 1, problems };
}
