#!/usr/bin/env node
// Register (or re-register) the Nestiz webhook endpoint.
//
//   node scripts/register-nestiz-webhook.js https://my-tunnel.trycloudflare.com
//   node scripts/register-nestiz-webhook.js --list
//   node scripts/register-nestiz-webhook.js <url> --keep-old
//
// Re-runnable on purpose: the tunnel URL changes every time a Cloudflare quick
// tunnel restarts, and at go-live the URL changes once more to the real Render
// one. By default it DELETES the existing webhooks for the current mode before
// registering, because Nestiz allows five endpoints per mode and a stale
// tunnel URL just accumulates failed deliveries until the endpoint is disabled.
//
// The whsec_ secret is shown ONCE, at creation, and cannot be retrieved
// afterwards. This script writes it straight into backend/.env so it cannot be
// lost between being printed and being saved.
const path = require('path');
const fs = require('fs');
const ENV_PATH = path.join(__dirname, '..', '.env');
require('dotenv').config({ path: ENV_PATH });

const BASE = 'https://nestiz.fr/api/v1';
const KEY = process.env.NESTIZ_API_KEY;

const args = process.argv.slice(2);
const list = args.includes('--list');
const keepOld = args.includes('--keep-old');
const url = args.find((a) => a.startsWith('http'));

async function call(method, p, body) {
    const res = await fetch(`${BASE}${p}`, {
        method,
        headers: {
            Authorization: `Bearer ${KEY}`,
            Accept: 'application/json',
            ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    let json; try { json = text ? JSON.parse(text) : undefined; } catch { json = text; }
    if (!res.ok) {
        const err = new Error(`${method} ${p} -> ${res.status} ${JSON.stringify(json)}`);
        err.status = res.status;
        throw err;
    }
    return json;
}

/** Writes NESTIZ_WEBHOOK_SECRET into .env, replacing any existing value. */
function saveSecret(secret) {
    let text = fs.readFileSync(ENV_PATH, 'utf8');
    if (/^NESTIZ_WEBHOOK_SECRET=.*$/m.test(text)) {
        text = text.replace(/^NESTIZ_WEBHOOK_SECRET=.*$/m, `NESTIZ_WEBHOOK_SECRET=${secret}`);
    } else {
        text += `${text.endsWith('\n') ? '' : '\n'}NESTIZ_WEBHOOK_SECRET=${secret}\n`;
    }
    fs.writeFileSync(ENV_PATH, text);
}

(async () => {
    if (!KEY) throw new Error('NESTIZ_API_KEY is not set in backend/.env');

    const ping = await call('GET', '/ping');
    console.log(`nestiz mode: ${ping.mode}   account: ${ping.account}\n`);

    const existing = await call('GET', '/webhooks');
    console.log(`existing webhooks (${existing.data?.length ?? 0}):`);
    for (const hook of existing.data ?? []) {
        console.log(`  ${hook.id}  ${hook.enabled === false ? '[disabled] ' : ''}${hook.url}`);
    }

    if (list) {
        // Deliveries are worth seeing when debugging: they carry the HTTP code
        // and error for the last 50 attempts.
        for (const hook of existing.data ?? []) {
            const d = await call('GET', `/webhooks/${hook.id}/deliveries`).catch(() => undefined);
            const rows = d?.data ?? [];
            console.log(`\n  ${hook.id} last ${rows.length} deliveries:`);
            for (const row of rows.slice(0, 10)) {
                console.log(`    ${row.created_at ?? ''} ${row.event_type ?? ''} -> ${row.status ?? ''} ${row.http_status ?? ''} ${row.error ?? ''}`);
            }
        }
        return;
    }

    if (!url) {
        console.error('\nUsage: node scripts/register-nestiz-webhook.js https://<public-url>  [--keep-old]');
        console.error('       node scripts/register-nestiz-webhook.js --list');
        process.exit(1);
    }
    if (!url.startsWith('https://')) throw new Error('the webhook URL must be https');

    const endpoint = `${url.replace(/\/+$/, '')}/api/nestiz/webhook`;

    if (!keepOld) {
        for (const hook of existing.data ?? []) {
            await call('DELETE', `/webhooks/${hook.id}`);
            console.log(`\ndeleted old webhook ${hook.id} (${hook.url})`);
        }
    }

    console.log(`\nregistering ${endpoint}`);
    // The booking events are what Lemas runs on. The channel events are
    // opt-in - Nestiz does not send them unless they are named - and without
    // them a connection can degrade silently: a rejected rate, a listing
    // dropped by the platform, or a reservation for a room type nobody mapped
    // would all be invisible until a guest complained.
    const created = await call('POST', '/webhooks', {
        url: endpoint,
        events: [
            'booking.created', 'booking.updated', 'booking.cancelled',
            'channel.updated', 'channel.warning', 'channel.rate_error',
            'channel.listing_disconnected', 'booking.unmapped',
        ],
    });

    console.log(`  id     : ${created.id}`);
    console.log(`  events : ${(created.events ?? []).join(', ')}`);

    if (created.secret) {
        saveSecret(created.secret);
        // Printed as a prefix only. The full value is in .env, which is
        // gitignored; echoing it here would put it in shell history and in
        // any terminal recording.
        console.log(`  secret : ${String(created.secret).slice(0, 10)}... (${created.secret.length} chars) -> saved to backend/.env as NESTIZ_WEBHOOK_SECRET`);
        console.log('\n  RESTART the backend so it picks up the new secret.');
    } else {
        console.log('  secret : NOT RETURNED - delete this webhook and register again, or the signature can never be verified.');
    }

    console.log('\nsending a test event...');
    await call('POST', `/webhooks/${created.id}/test`);
    console.log('  sent. Check the backend log for "[nestiz webhook] ping received and logged".');
})().catch((e) => { console.error('\nERR', e.message); process.exit(1); });
