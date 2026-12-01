// Meal plans. RO = room only, BB = bed & breakfast, HB = half board,
// FB = full board. Mirrored on the frontend in
// frontend/src/features/bookings/utils/mealPlan.ts - keep the two in step.
export const MEAL_TYPES = ['RO', 'BB', 'HB', 'FB'] as const;
export type MealType = (typeof MEAL_TYPES)[number];

// One night of a stay, in stay order. `date` is the night the guest sleeps
// over, so a 3-night stay arriving on the 1st has nights dated 1st, 2nd and
// 3rd - never the check-out date.
export type MealNight = { date: Date; mealType: MealType; supplement: number };

export type ResolvedMealPlan = {
    mealType?: MealType;
    mealSupplementPerNight: number;
    // Only set when the stay's meals genuinely differ night to night - a
    // per-night list that happens to be uniform is collapsed back onto the
    // two scalar fields above, so "mealNights is empty" always means "one
    // plan for the whole stay" and never "nobody filled this in".
    mealNights?: MealNight[];
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

// Thrown for a malformed per-night meal plan, which is a bad request rather
// than a server fault - the booking routes turn this into a 400.
export class MealPlanError extends Error {}

export function countNights(checkIn: Date, checkOut: Date): number {
    const diff = Math.round((checkOut.getTime() - checkIn.getTime()) / MS_PER_DAY);
    return Number.isFinite(diff) && diff > 0 ? diff : 0;
}

function asMealType(value: unknown, where: string): MealType {
    if (typeof value === 'string' && (MEAL_TYPES as readonly string[]).includes(value)) {
        return value as MealType;
    }
    throw new MealPlanError(`${where} must be one of ${MEAL_TYPES.join(', ')}`);
}

function asSupplement(value: unknown, where: string): number {
    if (value === undefined || value === null || value === '') return 0;
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount < 0) {
        throw new MealPlanError(`${where} must be a non-negative amount`);
    }
    return amount;
}

/**
 * Turn whatever a client sent about meals into the exact trio of fields the
 * booking stores, so no write path has to reason about the per-night case on
 * its own. This is the authority on that shape: a per-night list wins over
 * the scalar mealType/mealSupplementPerNight in the same request, because
 * those are what older clients (and the form's own uniform mode) send and a
 * stale pair shouldn't be able to contradict the list that came with it.
 *
 * Each night's date is derived from checkIn + index rather than taken from
 * the request, so the rows can never drift out of line with the stay they
 * belong to - the client only has to get the order right.
 *
 * Throws MealPlanError on a malformed list; never throws for a request that
 * simply has no meal fields at all.
 */
export function resolveMealPlan(body: any, checkIn: Date, checkOut: Date): ResolvedMealPlan {
    const raw = body?.mealNights;
    const hasList = Array.isArray(raw) && raw.length > 0;

    if (!hasList) {
        if (raw !== undefined && raw !== null && !Array.isArray(raw)) {
            throw new MealPlanError('mealNights must be an array');
        }
        const blank = body?.mealType === undefined || body?.mealType === null || body?.mealType === '';
        return {
            // Spread rather than set: under exactOptionalPropertyTypes an
            // explicit `mealType: undefined` is not the same as absent, and
            // absent is what a property without meal plans has to produce.
            ...(blank ? {} : { mealType: asMealType(body.mealType, 'mealType') }),
            mealSupplementPerNight: asSupplement(body?.mealSupplementPerNight, 'mealSupplementPerNight'),
        };
    }

    const nights = countNights(checkIn, checkOut);
    if (nights === 0) {
        throw new MealPlanError('mealNights needs a valid check-in and check-out to sit between');
    }
    if (raw.length !== nights) {
        throw new MealPlanError(`mealNights must hold exactly one entry per night (expected ${nights}, got ${raw.length})`);
    }

    const rows: MealNight[] = raw.map((row: any, index: number) => ({
        date: new Date(checkIn.getTime() + index * MS_PER_DAY),
        mealType: asMealType(row?.mealType, `mealNights[${index}].mealType`),
        supplement: asSupplement(row?.supplement, `mealNights[${index}].supplement`),
    }));

    const first = rows[0]!;
    const varies = rows.some((row) => row.mealType !== first.mealType || row.supplement !== first.supplement);

    return {
        mealType: first.mealType,
        mealSupplementPerNight: first.supplement,
        ...(varies ? { mealNights: rows } : {}),
    };
}
