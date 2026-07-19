declare const router: import("express-serve-static-core").Router;
/**
 * Villas and bungalows are always sold as one whole property - there's no
 * real "second unit" to sell, so forcing a "Unit 1" record and a unit
 * selector onto every booking for these types would just be friction with no
 * benefit. Every other property type (cabana, resort, hotel, room, etc.) can
 * have multiple independently-bookable units, so the units feature applies
 * to those by default.
 */
export declare function propertyTypeNeedsUnits(type?: string): boolean;
/**
 * Creates any missing "Unit N" documents for a property up to desiredCount,
 * skipping ones that already exist by name. Only ever adds units, never
 * removes them (shrinking a property's unit count shouldn't silently delete
 * a unit that might have booking history). Shared by property creation/update
 * and the one-time backfill for properties that existed before units did.
 */
export declare function ensureUnitsForProperty(propertyId: string, desiredCount: number): Promise<(import("mongoose").Document<unknown, {}, {
    propertyId: import("mongoose").Types.ObjectId;
    name: string;
    status: string;
    type?: string | null;
    pricePerNight?: number | null;
    icalUrl?: string | null;
    capacity?: number | null;
}, {
    id: string;
}, import("mongoose").DefaultSchemaOptions> & Omit<{
    propertyId: import("mongoose").Types.ObjectId;
    name: string;
    status: string;
    type?: string | null;
    pricePerNight?: number | null;
    icalUrl?: string | null;
    capacity?: number | null;
} & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, "id"> & {
    id: string;
})[]>;
export default router;
//# sourceMappingURL=unitRoute.d.ts.map