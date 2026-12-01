// Meal plans. RO = room only, BB = bed & breakfast, HB = half board,
// FB = full board. Mirrors backend/src/features/bookings/mealPlan.ts, which
// is the authority on what actually gets stored - keep the two in step.
export const MEAL_TYPES = ['RO', 'BB', 'HB', 'FB'] as const;
export type MealType = (typeof MEAL_TYPES)[number];

/**
 * One night of a stay whose meals differ night to night.
 *
 * `supplement` is deliberately the raw input text rather than a number, the
 * same way the form's other money fields are: a half-typed "30." or a
 * briefly-empty box has to survive a re-render instead of snapping back to 0
 * under the cursor.
 */
export type MealNightRow = {
    // 'YYYY-MM-DD' - the night the guest sleeps over, so a 3-night stay
    // arriving on the 1st runs 1st/2nd/3rd and never includes check-out.
    date: string;
    mealType: MealType;
    supplement: string;
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

// Stepped in UTC, then printed back as a plain date, so a stay that spans a
// daylight-saving change doesn't repeat or skip a night.
export function nightDate(checkIn: string, index: number): string {
    const base = new Date(`${checkIn}T00:00:00Z`);
    if (Number.isNaN(base.getTime())) return '';
    return new Date(base.getTime() + index * MS_PER_DAY).toISOString().slice(0, 10);
}

export function formatNightLabel(date: string): string {
    if (!date) return '—';
    return new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
    });
}

// Every night on the same plan - what you get the moment per-night meals are
// switched on, seeded from whatever single plan was already chosen so
// flipping the switch never silently changes the price.
export function buildMealNights(
    checkIn: string,
    nights: number,
    mealType: MealType,
    supplement: string
): MealNightRow[] {
    return Array.from({ length: Math.max(nights, 0) }, (_, index) => ({
        date: nightDate(checkIn, index),
        mealType,
        supplement,
    }));
}

/**
 * Re-cut an existing per-night list onto the stay's current dates, keeping
 * what the user already chose. Rows carry over by position (night 1 stays
 * night 1 even if the whole stay shifts a week), and nights added on the end
 * inherit the last row's plan rather than resetting to a default - extending
 * a 2-night HB stay to 3 nights almost always means a third HB night.
 *
 * Returns the array it was given, unchanged, when the dates already line up.
 * Callers run this from an effect, so that identity matters: handing back a
 * fresh array every render would loop.
 */
export function resizeMealNights(rows: MealNightRow[], checkIn: string, nights: number): MealNightRow[] {
    const target = Math.max(nights, 0);
    const dates = Array.from({ length: target }, (_, index) => nightDate(checkIn, index));
    if (rows.length === target && dates.every((date, index) => rows[index]?.date === date)) {
        return rows;
    }

    const last = rows[rows.length - 1];
    return dates.map((date, index) => {
        const carried = rows[index] ?? last;
        return {
            date,
            mealType: carried?.mealType ?? 'BB',
            supplement: carried?.supplement ?? '',
        };
    });
}

export function sumMealSupplements(rows: MealNightRow[]): number {
    return rows.reduce((total, row) => total + (Number(row.supplement) || 0), 0);
}

/**
 * How the plan reads on an invoice or in the tariff summary: just the plan
 * code for an ordinary stay ("HB"), or a tally per plan in the order the
 * nights run ("HB x2, FB x1") when meals vary.
 *
 * Plain "x" rather than a multiplication sign on purpose - this string gets
 * drawn into a PDF using whatever font the property's own template carries,
 * and "x" is safe in all of them.
 */
export function summarizeMealPlan(rows: MealNightRow[]): string {
    if (rows.length === 0) return '';
    const counts = new Map<MealType, number>();
    rows.forEach((row) => counts.set(row.mealType, (counts.get(row.mealType) ?? 0) + 1));
    if (counts.size === 1) return rows[0]!.mealType;
    return [...counts.entries()].map(([mealType, count]) => `${mealType} x${count}`).join(', ');
}
