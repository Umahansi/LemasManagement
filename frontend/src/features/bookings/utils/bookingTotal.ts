/**
 * What a booking comes to: its room price plus food and beverage sales, both
 * in the booking's currency. They are stored apart because the channel manager
 * updates the room price. Null when neither has been entered.
 */
export function bookingTotal(b: { totalPrice?: number | null; fnbSale?: number | null }): number | null {
    if (b.totalPrice == null && !b.fnbSale) return null
    return Math.round(((b.totalPrice ?? 0) + (b.fnbSale ?? 0)) * 100) / 100
}
