#!/usr/bin/env node
// Refresh the development database from production.
//
//   node scripts/copy-prod-to-dev.js            # only into an empty target
//   node scripts/copy-prod-to-dev.js --force    # replace what is there
//
// Reads from `lemasManagement` and writes ONLY to `lemasManagement_dev` on the
// same cluster, using the credentials already in MONGO_URI. It issues no write
// of any kind against production, and refuses to start unless the target name
// ends in "_dev" and differs from the source - the guard matters because both
// databases live behind one connection string, so a typo is the only thing
// standing between a dev refresh and overwriting live bookings.
//
// Indexes are copied too, not just documents. The partial unique indexes on
// bookings (icalUid, nestizBookingId) are what make duplicate protection work,
// so a dev database without them would pass tests that production would fail.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { MongoClient } = require('mongodb');

const SOURCE = 'lemasManagement';
const TARGET = 'lemasManagement_dev';
const FORCE = process.argv.includes('--force');
const BATCH = 100;

(async () => {
    if (!TARGET.endsWith('_dev')) throw new Error(`refusing: target "${TARGET}" does not end in _dev`);
    if (TARGET === SOURCE) throw new Error('refusing: target equals source');
    if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set');

    const client = new MongoClient(process.env.MONGO_URI);
    await client.connect();
    const src = client.db(SOURCE);
    const dst = client.db(TARGET);
    console.log(`source: ${src.databaseName}  (read-only)`);
    console.log(`target: ${dst.databaseName}\n`);

    const nonEmpty = [];
    for (const c of await dst.listCollections().toArray()) {
        if (await dst.collection(c.name).countDocuments({}, { limit: 1 })) nonEmpty.push(c.name);
    }
    if (nonEmpty.length && !FORCE) {
        throw new Error(`refusing: ${TARGET} already holds data (${nonEmpty.join(', ')}) - pass --force to replace`);
    }

    const report = [];
    let totalDocs = 0;

    for (const info of await src.listCollections().toArray()) {
        if (info.type === 'view') { report.push([info.name, 'view - skipped', '', '']); continue; }
        const from = src.collection(info.name);
        const to = dst.collection(info.name);

        if (FORCE) await to.deleteMany({});     // target only

        let buffer = [];
        for await (const doc of from.find({})) {
            buffer.push(doc);
            if (buffer.length >= BATCH) { await to.insertMany(buffer, { ordered: false }); buffer = []; }
        }
        if (buffer.length) await to.insertMany(buffer, { ordered: false });

        let indexes = 0;
        for (const index of await from.indexes()) {
            if (index.name === '_id_') continue;
            const { key, name, v, ns, background, ...options } = index;
            try { await to.createIndex(key, { name, ...options }); indexes++; }
            catch (e) { report.push([`  ! index ${name} on ${info.name}`, e.message.slice(0, 60), '', '']); }
        }

        const srcCount = await from.countDocuments();
        const dstCount = await to.countDocuments();
        totalDocs += dstCount;
        report.push([info.name, `${dstCount}/${srcCount} docs`, `${indexes} idx`, dstCount === srcCount ? 'ok' : 'MISMATCH']);
    }

    console.log('collection'.padEnd(26) + 'docs'.padEnd(16) + 'indexes'.padEnd(10) + 'status');
    for (const r of report) console.log(String(r[0]).padEnd(26) + String(r[1]).padEnd(16) + String(r[2]).padEnd(10) + r[3]);
    const bad = report.filter((r) => r[3] === 'MISMATCH');
    console.log(`\ntotal documents in ${TARGET}: ${totalDocs}`);
    console.log(bad.length ? `\n!! ${bad.length} COLLECTION(S) MISMATCHED` : '\nall collections match source counts');

    await client.close();
    process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error('\nERR', e.message); process.exit(1); });
