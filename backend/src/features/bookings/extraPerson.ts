// Extra persons staying in a room, charged on top of the room rate. All rates
// are per person per night, in the booking's currency.
export type ExtraPerson = {
    count: number;
    bedRate: number;
    otherRate: number;
    // Per meal plan, since a stay can change plan from night to night. Room
    // only has no meals to charge for.
    mealRates: { BB: number; HB: number; FB: number };
};

export class ExtraPersonError extends Error {}

function amount(value: unknown, name: string): number {
    if (value === undefined || value === null || value === '') return 0;
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) throw new ExtraPersonError(`${name} must be a non-negative amount`);
    return n;
}

/**
 * The extra-person charge a client sent, checked. Nothing at all when the
 * request doesn't mention it, so an older client's edit leaves the stored
 * charge alone.
 */
export function resolveExtraPerson(body: any): { extraPerson?: ExtraPerson } {
    const raw = body?.extraPerson;
    if (raw === undefined || raw === null) return {};
    const count = amount(raw.count, 'Extra persons');
    if (!Number.isInteger(count)) throw new ExtraPersonError('Extra persons must be a whole number');
    return {
        extraPerson: {
            count,
            bedRate: amount(raw.bedRate, 'Extra bed'),
            otherRate: amount(raw.otherRate, 'Other extra person charge'),
            mealRates: {
                BB: amount(raw.mealRates?.BB, 'Extra person meals'),
                HB: amount(raw.mealRates?.HB, 'Extra person meals'),
                FB: amount(raw.mealRates?.FB, 'Extra person meals'),
            },
        },
    };
}
