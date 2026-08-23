import { isValid, parse, parseISO } from 'date-fns';
import { canonicalizeSource } from '../../../shared/utils/bookingSource';
import { buildNormalizedAliasLookup, normalizeHeader, type ImportField } from '../constants/excelHeaderAliases';
import type { NormalizedRow } from './metricsTypes';

export type ImportedProperty = { _id: string; title: string };

export type ImportError = { rowNumber: number; reason: string };

export type ParseImportResult = {
    rows: NormalizedRow[];
    errors: ImportError[];
};

const ALIAS_LOOKUP = buildNormalizedAliasLookup();

// A handful of common non-ISO date spellings a hand-built spreadsheet might
// use when the cell wasn't formatted as a real Excel date (so cellDates
// couldn't turn it into a JS Date automatically).
const FALLBACK_DATE_FORMATS = ['dd/MM/yyyy', 'MM/dd/yyyy', 'dd-MM-yyyy', 'yyyy/MM/dd'];

function parseCellDate(value: unknown): Date | null {
    if (value instanceof Date) return isValid(value) ? value : null;
    if (typeof value !== 'string' || !value.trim()) return null;
    const trimmed = value.trim();

    const iso = parseISO(trimmed);
    if (isValid(iso)) return iso;

    for (const fmt of FALLBACK_DATE_FORMATS) {
        const parsed = parse(trimmed, fmt, new Date());
        if (isValid(parsed)) return parsed;
    }
    return null;
}

function parsePrice(value: unknown): number | null {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value !== 'string') return null;
    const cleaned = value.replace(/[^0-9.-]+/g, '').trim();
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
}

function matchProperty(rawTitle: string, properties: ImportedProperty[]): { id: string | null; title: string } {
    const trimmed = rawTitle.trim();
    if (!trimmed) return { id: null, title: '' };

    const lower = trimmed.toLowerCase();
    const exact = properties.find((p) => p.title.toLowerCase() === lower);
    if (exact) return { id: exact._id, title: exact.title };

    const substring = properties.find(
        (p) => p.title.toLowerCase().includes(lower) || lower.includes(p.title.toLowerCase())
    );
    if (substring) return { id: substring._id, title: substring.title };

    return { id: null, title: trimmed };
}

/** Builds a column-index -> canonical field map from a sheet's header row, matching against EXCEL_HEADER_ALIASES. */
function buildColumnMap(headerRow: Record<string, unknown>): Partial<Record<ImportField, string>> {
    const map: Partial<Record<ImportField, string>> = {};
    Object.keys(headerRow).forEach((rawHeader) => {
        const field = ALIAS_LOOKUP[normalizeHeader(rawHeader)];
        if (field && !map[field]) {
            map[field] = rawHeader;
        }
    });
    return map;
}

/**
 * Parses an uploaded workbook into NormalizedRow[] for session-only,
 * additive use on the Revenue Metrics page - never persisted to the backend.
 * Prefers a sheet literally named "Bookings" (case-insensitive), else falls
 * back to the first sheet.
 */
export async function parseImportedWorkbook(file: File, properties: ImportedProperty[]): Promise<ParseImportResult> {
    const XLSX = await import('xlsx');
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });

    const sheetName =
        workbook.SheetNames.find((name) => name.toLowerCase() === 'bookings') ?? workbook.SheetNames[0];
    if (!sheetName) return { rows: [], errors: [] };

    const sheet = workbook.Sheets[sheetName];
    const records = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });

    const rows: NormalizedRow[] = [];
    const errors: ImportError[] = [];

    if (records.length === 0) return { rows, errors };

    const columnMap = buildColumnMap(records[0]);

    records.forEach((record, index) => {
        const rowNumber = index + 2; // header row is row 1

        const rawCheckIn = columnMap.checkIn ? record[columnMap.checkIn] : null;
        const rawCheckOut = columnMap.checkOut ? record[columnMap.checkOut] : null;
        const rawTotalPrice = columnMap.totalPrice ? record[columnMap.totalPrice] : null;

        const checkInDate = parseCellDate(rawCheckIn);
        const checkOutDate = parseCellDate(rawCheckOut);
        const totalPrice = parsePrice(rawTotalPrice);

        // Rows missing all three "load-bearing" fields aren't a usable
        // booking row at all - everything else has a sensible fallback.
        if (!checkInDate && !checkOutDate && totalPrice === null) {
            errors.push({ rowNumber, reason: 'Missing check-in, check-out, and total price' });
            return;
        }
        if (!checkInDate) {
            errors.push({ rowNumber, reason: 'Missing or unparseable check-in date' });
            return;
        }
        if (!checkOutDate) {
            errors.push({ rowNumber, reason: 'Missing or unparseable check-out date' });
            return;
        }
        if (totalPrice === null) {
            errors.push({ rowNumber, reason: 'Missing or unparseable total price' });
            return;
        }

        const rawPropertyTitle = columnMap.propertyTitle ? String(record[columnMap.propertyTitle] ?? '') : '';
        const { id: propertyId, title: propertyTitle } = matchProperty(rawPropertyTitle, properties);

        const rawCurrency = columnMap.currency ? String(record[columnMap.currency] ?? '').trim().toUpperCase() : '';
        const rawStatus = columnMap.status ? String(record[columnMap.status] ?? '').trim() : '';
        const rawSource = columnMap.source ? String(record[columnMap.source] ?? '') : '';
        const rawGuestCountry = columnMap.guestCountry ? String(record[columnMap.guestCountry] ?? '').trim() : '';

        rows.push({
            id: `imported-${rowNumber}-${index}`,
            origin: 'imported',
            propertyId,
            propertyTitle: propertyTitle || 'Unknown Property',
            guestCountry: rawGuestCountry,
            currency: rawCurrency || 'LKR',
            totalPrice,
            status: rawStatus || 'Confirmed',
            sourceTag: canonicalizeSource(rawSource),
            checkIn: checkInDate.toISOString(),
            checkOut: checkOutDate.toISOString(),
        });
    });

    return { rows, errors };
}
