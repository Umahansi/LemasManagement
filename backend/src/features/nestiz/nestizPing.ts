// `npm run nestiz:ping` - checks NESTIZ_API_KEY and reports which world it
// opens onto. Run this before anything else after changing the key: it is the
// only way to tell a sandbox key from a live one, since nothing else about
// the integration differs between them.
//
// Deliberately does not touch MongoDB. It answers one question - does this
// key work, and is it test or live - and a database connection could only
// make that answer less clear.
import dotenv from 'dotenv';
import { NestizError, nestizClientFromEnv } from './nestizClient';

dotenv.config();

async function main() {
    const client = nestizClientFromEnv();
    const ping = await client.ping();

    console.log('');
    console.log(`  account : ${ping.account}`);
    console.log(`  mode    : ${ping.mode}`);
    console.log('');
    if (ping.mode === 'test') {
        console.log('  Sandbox. Everything is simulated - no call reaches a real platform,');
        console.log('  and no listing here is visible to a live key.');
    } else {
        console.log('  *** LIVE *** Calls from here reach the real Booking.com, Airbnb,');
        console.log('  Expedia and Agoda, and change what guests can actually book.');
    }
    console.log('');

    // Rate bounds are per currency and the calendar rejects anything outside
    // them, so they are worth seeing next to the mode: a rate that looks fine
    // in LKR terms is meaningless here, because every Nestiz listing Lemas
    // creates is priced in USD.
    try {
        const currencies = await client.currencies();
        const usd = currencies.data.find((currency) => currency.code === 'USD');
        if (usd) {
            console.log(`  USD rate bounds: ${usd.rate_bounds.min} - ${usd.rate_bounds.max} `
                + `(${usd.decimals} decimals). OTA rates must sit inside this.`);
            console.log('');
        }
    } catch (error) {
        // Not fatal - the ping itself is the point.
        console.log(`  (could not read currency bounds: ${(error as Error).message})`);
        console.log('');
    }
}

main().catch((error: unknown) => {
    if (error instanceof NestizError) {
        console.error(`\n  Nestiz refused the call: ${error.status} ${error.code}`);
        console.error(`  ${error.message}`);
        if (error.requestId) console.error(`  request id: ${error.requestId}`);
        if (error.status === 401) {
            console.error('\n  The key is wrong, revoked, or for the other mode. Check NESTIZ_API_KEY in backend/.env.');
        } else if (error.status === 402) {
            console.error('\n  A live key needs a card on file before it will answer.');
        }
    } else {
        console.error(`\n  ${(error as Error)?.message ?? error}`);
    }
    console.error('');
    process.exit(1);
});
