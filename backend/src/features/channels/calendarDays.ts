// Booking dates are calendar days, stored as UTC midnight of that day.
//
// iCal all-day dates are parsed at midnight of whatever timezone the server
// (or the feed) uses - a server on Sri Lanka time turns 5 Jan into
// 2027-01-04T18:30Z, which the UTC-based export then sends out as 4 Jan.
// Rounding to the nearest UTC midnight recovers the intended day for any
// timezone within +/-12h, so every sync and every export link agrees on the
// day no matter which server wrote the booking.

export const DAY_MS = 24 * 60 * 60 * 1000

export const roundToDay = (date: Date): Date => new Date(Math.round(date.getTime() / DAY_MS) * DAY_MS)

export const todayUtc = (): number => Math.floor(Date.now() / DAY_MS) * DAY_MS
