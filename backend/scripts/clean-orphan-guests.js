/**
 * Removes guest records whose booking no longer exists.
 *
 * They are the backlog left by a bug now fixed: until removeBooking.ts, only
 * the group editor ever deleted a guest alongside its booking, so every
 * booking deleted through the app left the guest behind - and Guest Details,
 * which lists guests without joining to bookings, went on showing people
 * whose stay had gone, with their email and phone.
 *
 * Only the ones with no booking at all. A guest whose booking still exists is
 * left alone whatever state that booking is in: a cancelled booking is still
 * a booking, and deciding its guest's fate is the app's job, not a script's.
 *
 *   node scripts/clean-orphan-guests.js                 # dry run, the default
 *   node scripts/clean-orphan-guests.js --apply         # actually delete
 *   node scripts/clean-orphan-guests.js --apply "<uri>" # against another database
 *
 * A dry run writes nothing and prints what --apply would remove. Run it
 * first, and read the count: if it is wildly larger than you expect, stop -
 * an empty or half-loaded bookings collection would make every guest look
 * like an orphan, and this script cannot tell the difference.
 */
const path = require('path');
const mongoose = require('mongoose');

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const uriArg = args.find((a) => !a.startsWith('--'));
if (!uriArg && !process.env.MONGO_URI) {
    require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
}

(async () => {
    await mongoose.connect(uriArg || process.env.MONGO_URI);
    const db = mongoose.connection.db;
    console.log(`database: ${db.databaseName}`);
    console.log(apply ? 'mode:     APPLY - this deletes\n' : 'mode:     dry run - nothing is written\n');

    const guests = db.collection('guests');
    const bookings = db.collection('bookings');

    const bookingCount = await bookings.countDocuments({});
    const guestCount = await guests.countDocuments({});
    // The guard that matters. Against an empty or half-restored bookings
    // collection every guest looks orphaned, and --apply would wipe the lot.
    if (bookingCount === 0) {
        console.error('REFUSING: the bookings collection is empty, so every guest would look orphaned.');
        process.exit(1);
    }

    const orphans = await guests.aggregate([
        { $lookup: { from: 'bookings', localField: 'bookingId', foreignField: '_id', as: 'b' } },
        { $match: { b: { $size: 0 } } },
        { $project: { guestName: 1, email: 1, phoneNumber: 1, checkIn: 1, bookingId: 1 } },
    ]).toArray();

    console.log(`bookings: ${bookingCount}`);
    console.log(`guests:   ${guestCount}`);
    console.log(`orphaned: ${orphans.length}\n`);

    if (orphans.length === 0) {
        console.log('Nothing to do.');
        await mongoose.disconnect();
        return;
    }

    if (orphans.length > guestCount * 0.9) {
        console.error(`REFUSING: ${orphans.length} of ${guestCount} guests look orphaned. That is too many to be`);
        console.error('a backlog of deletions - check you are pointed at the right database.');
        process.exit(1);
    }

    // Shown without the contact details: the point is to see the shape and
    // the dates, and a terminal buffer is a poor place for guests' phone
    // numbers.
    console.log('A sample of what would go (contact details not printed):');
    for (const g of orphans.slice(0, 10)) {
        const when = g.checkIn ? new Date(g.checkIn).toISOString().slice(0, 10) : '(no date)';
        const has = [g.email ? 'email' : null, g.phoneNumber ? 'phone' : null].filter(Boolean).join(' + ') || 'name only';
        console.log(`  ${when}  ${g.guestName ?? '(no name)'}  [${has}]`);
    }
    if (orphans.length > 10) console.log(`  ... and ${orphans.length - 10} more`);

    if (!apply) {
        console.log('\nDry run. Re-run with --apply to delete these.');
        await mongoose.disconnect();
        return;
    }

    const result = await guests.deleteMany({ _id: { $in: orphans.map((g) => g._id) } });
    console.log(`\nDeleted ${result.deletedCount} guest record(s).`);
    await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
