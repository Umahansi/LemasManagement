#!/usr/bin/env node
/**
 * Read-only audit: what Lemas holds for each Nestiz room type, next to what
 * Nestiz holds for the matching listing.
 *
 * GET only. It never writes to the database and never calls a Nestiz endpoint
 * other than GET /listings/{id}. There is no flag that makes it write.
 *
 * Run it where the live key already is - the Render shell - rather than
 * copying a live key onto a laptop:
 *
 *     node scripts/nestiz-audit-listings.js
 *
 * It reads MONGO_URI and NESTIZ_API_KEY from the environment, so on Render it
 * needs no arguments. Locally it will run against whatever the .env points at,
 * which is the sandbox key and lemasManagement_dev.
 */
require('dotenv').config();
const mongoose = require('mongoose');

const BASE = process.env.NESTIZ_API_BASE || 'https://nestiz.fr/api/v1';
const KEY = process.env.NESTIZ_API_KEY;

const show = (v) => (v === undefined || v === null ? '—' : String(v));

/** A field Lemas and Nestiz should agree about. */
function compare(label, ours, theirs) {
    const a = ours === undefined || ours === null ? null : Number(ours);
    const b = theirs === undefined || theirs === null ? null : Number(theirs);
    const same = a === b;
    return `    ${label.padEnd(20)} lemas ${show(ours).padEnd(8)} nestiz ${show(theirs).padEnd(8)} ${same ? 'same' : '<<< DIFFERS'}`;
}

(async () => {
    if (!KEY) { console.error('NESTIZ_API_KEY is not set'); process.exit(1); }
    console.log(`key mode: ${KEY.startsWith('nz_live_') ? 'LIVE' : KEY.startsWith('nz_test_') ? 'test' : 'unknown'}`);

    await mongoose.connect(process.env.MONGO_URI);
    const db = mongoose.connection.db;
    console.log(`database: ${db.databaseName}\n`);

    const props = await db.collection('properties')
        .find({}, { projection: { title: 1, nestizEnabled: 1 } }).toArray();
    const title = new Map(props.map((p) => [String(p._id), p.title]));
    const rows = await db.collection('nestizroomtypes').find({}).toArray();

    // Bungalow first: it is the only property with live, selling channels.
    rows.sort((x, y) => {
        const a = title.get(String(x.propertyId)) || '';
        const b = title.get(String(y.propertyId)) || '';
        const bung = (t) => (/bungalow/i.test(t) ? 0 : 1);
        return bung(a) - bung(b) || a.localeCompare(b)
            || String(x.unitTypeLabel).localeCompare(String(y.unitTypeLabel));
    });

    for (const r of rows) {
        const name = `${title.get(String(r.propertyId))} / ${r.unitTypeLabel}`;
        const channels = (r.channels || []).map((c) => `${c.channel}:${c.status || '—'}`).join(' ') || 'none';
        console.log(`=== ${name} ===`);
        console.log(`    channels             ${channels}`);
        console.log(`    listing              ${show(r.nestizListingId)} (stored mode ${show(r.nestizMode)})`);

        const dated = (r.rateRanges || []).map((x) => Number(x.rateUSD)).filter((n) => n > 0);
        console.log(`    dated ranges         ${dated.length}${dated.length ? ` (lowest $${Math.min(...dated)})` : ''}`);
        console.log(`    otaRateUSD           ${show(r.otaRateUSD)}`);

        if (!r.nestizListingId) { console.log('    no listing to compare\n'); continue; }

        let live = null;
        try {
            const res = await fetch(`${BASE}/listings/${r.nestizListingId}`, {
                headers: { Authorization: `Bearer ${KEY}` },
            });
            if (!res.ok) { console.log(`    GET listing -> ${res.status}\n`); continue; }
            const body = await res.json();
            live = body.data || body;
        } catch (e) {
            console.log(`    GET listing failed: ${e.message}\n`);
            continue;
        }

        console.log(compare('max_guests', r.maxGuestsOverride, live.max_guests));
        console.log(compare('guests_included', r.guestsIncluded, live.guests_included));
        console.log(compare('extra_guest_fee', r.extraGuestFee, live.extra_guest_fee));
        console.log(compare('fewer_guest_discount', r.fewerGuestDiscount, live.fewer_guest_discount));
        console.log(compare('units', r.units, live.units));
        console.log('');
    }

    await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
