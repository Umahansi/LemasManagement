// Canonical import fields -> every header spelling accepted for that field.
// The template download (excelTemplate.ts) always uses the first alias as
// its header, so the template can never drift out of sync with what the
// importer actually accepts.
export type ImportField =
    | 'propertyTitle'
    | 'guestName'
    | 'guestCountry'
    | 'checkIn'
    | 'checkOut'
    | 'totalPrice'
    | 'currency'
    | 'source'
    | 'status';

export const EXCEL_HEADER_ALIASES: Record<ImportField, string[]> = {
    propertyTitle: ['property', 'property title', 'property name', 'propertytitle'],
    guestName: ['guest name', 'guest', 'name', 'guestname'],
    guestCountry: ['guest country', 'country', 'guestcountry'],
    checkIn: ['check in', 'checkin', 'check-in', 'arrival', 'arrival date'],
    checkOut: ['check out', 'checkout', 'check-out', 'departure', 'departure date'],
    totalPrice: ['total price', 'total', 'amount', 'revenue', 'total amount', 'totalprice'],
    currency: ['currency', 'ccy'],
    source: ['source', 'booking source', 'channel'],
    status: ['status', 'booking status'],
};

/** Normalizes a header string (or an accepted alias) so "Total Price" / "total_price" / "TOTAL-PRICE" all compare equal. */
export function normalizeHeader(value: string): string {
    return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '');
}

/** Builds a lookup from normalized header text -> canonical field, derived once from EXCEL_HEADER_ALIASES. */
export function buildNormalizedAliasLookup(): Record<string, ImportField> {
    const lookup: Record<string, ImportField> = {};
    (Object.keys(EXCEL_HEADER_ALIASES) as ImportField[]).forEach((field) => {
        EXCEL_HEADER_ALIASES[field].forEach((alias) => {
            lookup[normalizeHeader(alias)] = field;
        });
    });
    return lookup;
}
