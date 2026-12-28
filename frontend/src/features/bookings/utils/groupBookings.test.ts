import assert from 'node:assert/strict';
import { groupBookingsForDisplay } from './groupBookings.js';

const room = (id: string, extra: object = {}) => ({
    _id: id, propertyId: 'p', checkIn: '2027-02-06', checkOut: '2027-02-08', status: 'Confirmed', totalPrice: 100, ...extra,
});
const ids = (rows: { _id: string; groupBookingIds?: string[] }[]) => rows.map((r) => r.groupBookingIds ?? [r._id]);

// Synced rooms with the same platform code are one row with the full total.
const synced = groupBookingsForDisplay([
    room('a', { otaReservationCode: '615', totalPrice: 413.47 }), room('b', { otaReservationCode: '615', totalPrice: 527.18 }), room('c'),
]);
assert.deepEqual(ids(synced), [['a', 'b'], ['c']]);
assert.equal(synced[0]!.totalPrice, 940.65);

// A staff-made group stays whole when only one room carries the code, and takes in a synced room.
assert.deepEqual(ids(groupBookingsForDisplay([
    room('a', { otaReservationCode: '9' }), room('b', { groupId: 'g', otaReservationCode: '9' }), room('c', { groupId: 'g' }),
])), [['a', 'b', 'c']]);

// Different dates, a different property, or our own id as the code: separate bookings.
const own = 'a'.repeat(24);
assert.equal(groupBookingsForDisplay([
    room('a', { otaReservationCode: '7' }), room('b', { otaReservationCode: '7', checkOut: '2027-02-09' }),
    room('c', { otaReservationCode: '7', propertyId: 'q' }), room('d', { otaReservationCode: own }), room('e', { otaReservationCode: own }),
]).length, 5);

// A cancelled room is left out while another remains; a fully cancelled reservation is still listed.
const part = groupBookingsForDisplay([room('a', { groupId: 'g', status: 'Cancelled' }), room('b', { groupId: 'g' })]);
assert.deepEqual([part[0]!._id, part[0]!.totalPrice, part.length], ['b', 100, 1]);
assert.deepEqual(ids(groupBookingsForDisplay([
    room('a', { groupId: 'g', status: 'Cancelled' }), room('b', { groupId: 'g', status: 'Cancelled' }),
])), [['a', 'b']]);
console.log('groupBookings: ALL PASS');
