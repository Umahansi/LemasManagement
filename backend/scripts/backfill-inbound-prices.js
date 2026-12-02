#!/usr/bin/env node
// Fills in the price of bookings that arrived from a platform before the
// channel manager started recording one.
//
//   node scripts/backfill-inbound-prices.js            # show what it would do
//   node scripts/backfill-inbound-prices.js --apply    # do it
//
// Those bookings have amountUSD - what the guest paid - but no pricePerNight
// and no totalPrice, because early inbound code recorded the money received
// without recording what the stay was sold at. With no price on the booking,
// the booking form falls back to the unit's rate, which is in LKR, while the
// booking says USD: a $261.78 reservation read as "USD 60,000".
//
// Only touches bookings that came from the channel manager, have an amount,
// and have no price already. It never overwrites a figure somebody entered.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { MongoClient } = require('mongodb');

const DAY = 864e5;
const APPLY = process.argv.includes('--apply');
// Defaults to production: this fixes live data, and running it against the
// dev copy would be a no-op anyone would mistake for success.
const DB = process.argv.find((a) => a.startsWith('--db='))?.slice(5) || 'lemasManagement';

(async () => {
    if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set');
    const client = new MongoClient(process.env.MONGO_URI);
    await client.connect();
    const db = client.db(DB);
    console.log(`database: ${db.databaseName}   mode: ${APPLY ? 'APPLY' : 'dry run'}\n`);

    const candidates = await db.collection('bookings').find({
        nestizBookingId: { $nin: [null, ''] },
        amountUSD: { $gt: 0 },
        $or: [
            { totalPrice: null }, { totalPrice: { $exists: false } },
            { pricePerNight: null }, { pricePerNight: { $exists: false } },
        ],
    }).sort({ checkIn: 1 }).toArray();

    if (candidates.length === 0) {
        console.log('nothing to backfill');
        await client.close();
        return;
    }

    console.log(`${candidates.length} booking(s) with an amount but no price:\n`);
    let applied = 0;
    for (const b of candidates) {
        const nights = Math.max(1, Math.round((b.checkOut - b.checkIn) / DAY));
        const perNight = Math.round((b.amountUSD / nights) * 100) / 100;
        console.log(`  ${b.checkIn.toISOString().slice(0, 10)} -> ${b.checkOut.toISOString().slice(0, 10)}  ${nights}n  "${b.guestName}"`);
        console.log(`     amountUSD ${b.amountUSD}  ->  totalPrice ${b.amountUSD}, pricePerNight ${perNight}  (currency ${b.currency ?? 'unset'})`);

        if (APPLY) {
            await db.collection('bookings').updateOne({ _id: b._id }, {
                $set: {
                    totalPrice: b.amountUSD,
                    pricePerNight: perNight,
                    // Only set when missing: an inbound booking is priced in
                    // USD, and leaving it unset would have the form read the
                    // figure as LKR.
                    ...(b.currency ? {} : { currency: 'USD' }),
                },
            });
            applied++;
        }
    }

    console.log(APPLY
        ? `\napplied to ${applied} booking(s)`
        : '\ndry run - nothing written. Re-run with --apply to write it.');

    await client.close();
})().catch((e) => { console.error('\nERR', e.message); process.exit(1); });
