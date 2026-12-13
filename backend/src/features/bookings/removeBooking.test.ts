// Taking a booking out of Lemas, against the DEV database - the rule is a
// pair of writes across two collections, so there is nothing to test without
// one.
//
// Two failures are being guarded against, and they pull in opposite
// directions. Delete a booking Nestiz holds and the room stays closed on
// every connected platform with nothing left to identify it by. Keep the
// guest when the booking goes and a person's name, email and phone go on
// showing in Guest Details after the stay they belonged to has gone - which
// is how 66 of the 97 guest records in this very database came to be there.
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import Booking from './Booking';
import Guest from '../guests/Guest';
import { removeBooking } from './removeBooking';

dotenv.config();

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) { failures++; console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`); }
    else console.log(`ok   ${name}`);
};

const day = (s: string) => new Date(`${s}T00:00:00Z`);

(async () => {
await mongoose.connect(process.env.MONGO_URI!);
const dbName = mongoose.connection.db!.databaseName;
if (!dbName.endsWith('_dev')) {
    console.error(`REFUSING: "${dbName}" is not a _dev database`);
    process.exit(1);
}
console.log(`(database: ${dbName})`);

const propertyId = new mongoose.Types.ObjectId();
const made: mongoose.Types.ObjectId[] = [];

/** A booking with its guest alongside, the way the create route makes them. */
const makeStay = async (overrides: Record<string, unknown> = {}) => {
    const booking = await Booking.create({
        propertyId,
        guestName: 'Removal Test',
        checkIn: day('2027-06-01'),
        checkOut: day('2027-06-03'),
        status: 'Confirmed',
        source: 'Manual',
        ...overrides,
    });
    made.push(booking._id);
    await Guest.create({
        bookingId: booking._id,
        propertyId,
        guestName: 'Removal Test',
        email: 'removal@example.test',
        phoneNumber: '+94000000000',
        checkIn: day('2027-06-01'),
        checkOut: day('2027-06-03'),
    });
    return booking;
};

try {
    console.log('\n--- a booking Nestiz never saw ---');

    const plain = await makeStay();
    check('its guest exists to begin with', await Guest.countDocuments({ bookingId: plain._id }), 1);

    const deleted = await removeBooking(plain as never);
    check('it is deleted, not cancelled', deleted.kind, 'deleted');
    check('the row is gone', await Booking.countDocuments({ _id: plain._id }), 0);
    // The whole point. Before this change the count here was 1.
    check('and the guest goes with it', await Guest.countDocuments({ bookingId: plain._id }), 0);
    check('reported as one guest removed', deleted.guestsRemoved, 1);

    console.log('\n--- a booking Nestiz holds ---');

    const held = await makeStay({ nestizBookingId: 'bkg_removal_test', unitId: new mongoose.Types.ObjectId() });
    const cancelled = await removeBooking(held as never);
    check('it is cancelled, not deleted', cancelled.kind, 'cancelled');

    // The row has to survive: nestizBookingId is the only handle for
    // releasing those nights. Losing it leaves the room closed everywhere.
    const after = await Booking.findById(held._id);
    check('the row survives', Boolean(after), true);
    check('and keeps the Nestiz handle', after?.nestizBookingId, 'bkg_removal_test');
    check('marked cancelled', after?.status, 'Cancelled');
    check('with a time on it', Boolean(after?.cancelledAt), true);
    // Every list in the app hides cancelled rows, so it leaves the screen
    // even though it stays in the database.
    check('hidden by the list filter every page uses',
        await Booking.countDocuments({ _id: held._id, status: { $not: /^cancel/i } }), 0);

    // The person pressed Delete. The booking stays for Nestiz's sake; the
    // guest has no such excuse.
    check('the guest still goes', await Guest.countDocuments({ bookingId: held._id }), 0);
    check('reported as one guest removed', cancelled.guestsRemoved, 1);

    console.log('\n--- a booking with no guest record ---');

    // iCal and channel bookings are created without one, so removing them
    // must not fail or claim to have removed something.
    const synced = await Booking.create({
        propertyId, guestName: 'Synced', checkIn: day('2027-07-01'), checkOut: day('2027-07-02'),
        status: 'Confirmed', source: 'booking.com', icalUid: 'removal-test-uid',
    });
    made.push(synced._id);
    const noGuest = await removeBooking(synced as never);
    check('removed without complaint', noGuest.kind, 'deleted');
    check('and nothing is claimed', noGuest.guestsRemoved, 0);

} finally {
    await Booking.deleteMany({ _id: { $in: made } });
    await Guest.deleteMany({ bookingId: { $in: made } });
    await Guest.deleteMany({ propertyId });
    console.log('\n     (cleaned up)');
    await mongoose.disconnect();
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
