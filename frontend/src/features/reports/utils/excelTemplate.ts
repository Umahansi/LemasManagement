import { EXCEL_HEADER_ALIASES, type ImportField } from '../constants/excelHeaderAliases';

// Order the template's columns appear in - purely cosmetic, doesn't affect
// what the importer accepts (header matching is by alias, not position).
const FIELD_ORDER: ImportField[] = [
    'propertyTitle',
    'guestName',
    'guestCountry',
    'checkIn',
    'checkOut',
    'totalPrice',
    'currency',
    'source',
    'status',
];

const EXAMPLE_ROW: Record<ImportField, string> = {
    propertyTitle: 'Ocean Villa',
    guestName: 'Jane Doe',
    guestCountry: 'United Kingdom',
    checkIn: '2026-01-10',
    checkOut: '2026-01-15',
    totalPrice: '75000',
    currency: 'LKR',
    source: 'Booking.com',
    status: 'Confirmed',
};

/**
 * Generates the import template on demand from EXCEL_HEADER_ALIASES itself
 * (first alias per field as the header) - so it can never drift out of sync
 * with what parseImportedWorkbook actually accepts.
 */
export async function downloadImportTemplate(): Promise<void> {
    const XLSX = await import('xlsx');

    const headers = FIELD_ORDER.map((field) => EXCEL_HEADER_ALIASES[field][0]);
    const exampleRow = FIELD_ORDER.map((field) => EXAMPLE_ROW[field]);

    const sheet = XLSX.utils.aoa_to_sheet([headers, exampleRow]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Bookings');
    XLSX.writeFile(workbook, 'revenue-metrics-import-template.xlsx');
}
