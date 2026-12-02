// Tests for the Nestiz API client. Run with `npm run test:nestiz`.
//
// Same lightweight setup as directIcalExport.test.ts: a plain script, no test
// framework, no network. `fetch` and `sleep` are both injected, so every
// retry path is exercised with real backoff arithmetic but zero wall-clock
// delay, and no call ever leaves the machine.
import { NestizClient, NestizError, type NestizClientOptions } from './nestizClient';

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) { failures++; console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`); }
    else console.log(`ok   ${name}`);
};

type Recorded = { url: string; method: string; headers: Record<string, string>; body: unknown };
type Reply = { status: number; body?: unknown; headers?: Record<string, string> };

/**
 * A client whose transport is a scripted list of replies. Returns the client,
 * the calls it made, and the backoff delays it asked for - the delays are
 * asserted on directly, since an untested backoff is how a retry storm gets
 * shipped.
 */
function harness(replies: Reply[], options: Partial<NestizClientOptions> = {}) {
    const calls: Recorded[] = [];
    const waits: number[] = [];
    let index = 0;

    const fetchImpl = (async (input: any, init: any) => {
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(init?.headers ?? {})) headers[k] = String(v);
        calls.push({
            url: String(input),
            method: init?.method ?? 'GET',
            headers,
            body: init?.body ? JSON.parse(String(init.body)) : undefined,
        });
        const reply = replies[Math.min(index++, replies.length - 1)]!;
        if (reply.status === 0) throw new TypeError('fetch failed');   // transport death
        return new Response(reply.body === undefined ? '' : JSON.stringify(reply.body), {
            status: reply.status,
            headers: { 'Content-Type': 'application/json', ...(reply.headers ?? {}) },
        });
    }) as unknown as typeof fetch;

    const client = new NestizClient({
        apiKey: 'nz_test_fake', baseUrl: 'https://nestiz.test/api/v1',
        fetchImpl, sleep: async (ms) => { waits.push(ms); },
        logger: () => {},
        ...options,
    });
    return { client, calls, waits };
}

const ok = (body: unknown, headers?: Record<string, string>): Reply =>
    ({ status: 200, body, ...(headers ? { headers } : {}) });
const err = (status: number, code: string, details?: unknown): Reply =>
    ({ status, body: { error: { code, message: `${code} happened`, ...(details ? { details } : {}) } } });

(async () => {

console.log('--- construction ---');
try {
    new NestizClient({ apiKey: '' });
    failures++; console.log('FAIL empty key should throw');
} catch (e) {
    check('empty api key throws', (e as Error).message.includes('NESTIZ_API_KEY'), true);
}

console.log('\n--- request shape ---');
{
    const { client, calls } = harness([ok({ object: 'ping', mode: 'test', account: 'Lemas' })]);
    const ping = await client.ping();
    check('ping parses', ping, { object: 'ping', mode: 'test', account: 'Lemas' });
    check('url', calls[0]!.url, 'https://nestiz.test/api/v1/ping');
    check('bearer auth', calls[0]!.headers['Authorization'], 'Bearer nz_test_fake');
    check('GET sends no body', calls[0]!.body, undefined);
    // Only POSTs are keyed: the API stores idempotent replays for POST alone.
    check('GET carries no Idempotency-Key', 'Idempotency-Key' in calls[0]!.headers, false);
    check('GET sets no Content-Type', 'Content-Type' in calls[0]!.headers, false);
}
{
    const { client, calls } = harness([ok({ id: 'prp_1', object: 'property' })]);
    await client.createProperty({ name: 'Bungalow', type: 'guest_house', currency: 'USD', country: 'LK', timezone: 'Asia/Colombo' });
    check('POST body', calls[0]!.body,
        { name: 'Bungalow', type: 'guest_house', currency: 'USD', country: 'LK', timezone: 'Asia/Colombo' });
    check('POST sets Content-Type', calls[0]!.headers['Content-Type'], 'application/json');
    check('POST mints an Idempotency-Key', /^[0-9a-f-]{36}$/.test(calls[0]!.headers['Idempotency-Key'] ?? ''), true);
}
{
    const { client, calls } = harness([ok({ object: 'list', data: [] })]);
    await client.listListings({ property_id: 'prp_1', limit: 50, cursor: undefined });
    // undefined and '' are dropped rather than sent as "undefined".
    check('query omits undefined', calls[0]!.url,
        'https://nestiz.test/api/v1/listings?property_id=prp_1&limit=50');
}
{
    const { client, calls } = harness([ok({ object: 'calendar' })]);
    await client.putCalendar('lst_1', [{ from: '2027-01-01', to: '2027-01-31', rate: 400, closed: false }]);
    check('calendar wraps ranges', calls[0]!.body, { ranges: [{ from: '2027-01-01', to: '2027-01-31', rate: 400, closed: false }] });
    check('calendar is a PUT', calls[0]!.method, 'PUT');
    // PUT /calendar is idempotent by construction, so it needs no key.
    check('PUT carries no Idempotency-Key', 'Idempotency-Key' in calls[0]!.headers, false);
}
{
    const { client, calls } = harness([ok({ id: 'lst_x' })]);
    await client.getListing('lst/weird id');
    check('path segments are encoded', calls[0]!.url, 'https://nestiz.test/api/v1/listings/lst%2Fweird%20id');
}

console.log('\n--- error mapping ---');
{
    const { client } = harness([{ status: 422, body: { error: { code: 'invalid_request', message: 'bad range', details: { index: 3 } } },
        headers: { 'Nestiz-Request-Id': 'req_abc' } }]);
    try {
        await client.putCalendar('lst_1', []);
        failures++; console.log('FAIL 422 should throw');
    } catch (e) {
        const error = e as NestizError;
        check('is a NestizError', error instanceof NestizError, true);
        check('status', error.status, 422);
        check('code', error.code, 'invalid_request');
        check('message', error.message, 'bad range');
        check('details survive (which range was bad)', error.details, { index: 3 });
        check('request id captured from the header', error.requestId, 'req_abc');
        check('422 is not retryable', error.isRetryable, false);
    }
}
{
    const { client } = harness([{ status: 500, body: 'not json at all' }]);
    try { await client.ping(); failures++; console.log('FAIL should throw'); }
    catch (e) {
        // A body that is not the documented envelope must still produce a
        // usable error rather than a TypeError from the parser.
        check('unparseable body still yields a code', (e as NestizError).code, 'http_500');
    }
}
{
    const { client } = harness([err(409, 'conflict', { id: 'lst_existing' })]);
    try { await client.createListing({ name: 'dup' }); failures++; console.log('FAIL should throw'); }
    catch (e) {
        const error = e as NestizError;
        // external_id collisions are how a retried create finds what it
        // already made - this is a recovery path, not a failure.
        check('409 with details.id is a duplicate', error.isDuplicate, true);
        check('duplicate is not retried', error.isRetryable, false);
        check('existing id recoverable', error.details?.['id'], 'lst_existing');
    }
}
{
    const { client } = harness([err(409, 'not_available', { date: '2027-01-05' })]);
    try { await client.createProperty({ name: 'x' }); failures++; console.log('FAIL should throw'); }
    catch (e) {
        check('409 without details.id is not a duplicate', (e as NestizError).isDuplicate, false);
        check('overbooking date preserved', (e as NestizError).details?.['date'], '2027-01-05');
    }
}

console.log('\n--- retries ---');
{
    const { client, calls, waits } = harness([err(502, 'channel_manager_error'), err(502, 'channel_manager_error'), ok({ object: 'ping', mode: 'test', account: 'L' })]);
    const result = await client.ping();
    check('502 retried until it succeeds', (result as any).account, 'L');
    check('three attempts made', calls.length, 3);
    check('two waits', waits.length, 2);
    // Full jitter: each wait sits in the top half of its exponential ceiling.
    check('first wait within [250,500]', waits[0]! >= 250 && waits[0]! <= 500, true);
    check('second wait within [500,1000]', waits[1]! >= 500 && waits[1]! <= 1000, true);
}
{
    const { client, waits } = harness([err(429, 'rate_limited', { retry_after: 7 }), ok({})]);
    await client.ping();
    // When Nestiz says how long to wait, guessing is worse than obeying.
    check('429 honours retry_after exactly', waits[0], 7000);
}
{
    const { client, calls } = harness([{ status: 0 }, ok({ object: 'ping', mode: 'live', account: 'L' })]);
    const result = await client.ping();
    // A dropped connection is indistinguishable from a 503 and must be
    // retried the same way - the request may well have been received.
    check('transport failure is retried', (result as any).mode, 'live');
    check('two attempts', calls.length, 2);
}
{
    const { client } = harness([{ status: 0 }], { maxAttempts: 1 });
    try { await client.ping(); failures++; console.log('FAIL should throw'); }
    catch (e) {
        check('transport failure maps to 503', (e as NestizError).status, 503);
        check('and is marked retryable', (e as NestizError).isRetryable, true);
    }
}
{
    const { client, calls } = harness([err(422, 'invalid_request'), ok({})]);
    try { await client.ping(); failures++; console.log('FAIL should throw'); }
    catch {
        check('4xx is not retried', calls.length, 1);
    }
}
{
    const { client, calls } = harness([err(409, 'request_in_progress'), ok({ object: 'ping' })]);
    await client.ping();
    // Documented as "retry later with the same key" - a concurrent call with
    // this key has not finished yet.
    check('request_in_progress IS retried', calls.length, 2);
}
{
    const { client, calls } = harness([err(503, 'unavailable')], { maxAttempts: 3 });
    try { await client.ping(); failures++; console.log('FAIL should throw'); }
    catch (e) {
        check('gives up after maxAttempts', calls.length, 3);
        check('and throws the last error', (e as NestizError).code, 'unavailable');
    }
}

console.log('\n--- idempotency ---');
{
    const { client, calls } = harness([err(502, 'channel_manager_error'), err(503, 'unavailable'), ok({ id: 'bkg_1' })]);
    await client.createProperty({ name: 'Bungalow' });
    const keys = calls.map((c) => c.headers['Idempotency-Key']);
    check('three attempts', keys.length, 3);
    // THE load-bearing assertion of this file. A key minted per attempt would
    // make every retry create a duplicate - precisely when the network is
    // least reliable. One key per logical operation is what makes a retry safe.
    check('the SAME key on every retry', new Set(keys).size, 1);
    check('and it is a uuid', /^[0-9a-f-]{36}$/.test(keys[0] ?? ''), true);
}
{
    const { client, calls } = harness([err(502, 'x'), ok({ id: 'p' })]);
    // The outbox persists its key so a push survives a restart; the client
    // must use what it is given rather than minting its own.
    await client.createProperty({ name: 'B' }, 'outbox-key-123');
    check('caller-supplied key is used', calls[0]!.headers['Idempotency-Key'], 'outbox-key-123');
    check('and kept across the retry', calls[1]!.headers['Idempotency-Key'], 'outbox-key-123');
}
{
    const { client, calls } = harness([ok({ id: 'p' })]);
    await client.updateProperty('prp_1', { name: 'renamed' });
    check('PATCH is not keyed', 'Idempotency-Key' in calls[0]!.headers, false);
    check('PATCH method', calls[0]!.method, 'PATCH');
}

console.log('\n--- request id logging ---');
{
    const lines: string[] = [];
    const { client } = harness([ok({ object: 'ping' }, { 'Nestiz-Request-Id': 'req_99', 'Idempotent-Replayed': 'true' })],
        { logger: (line) => lines.push(line) });
    await client.ping();
    check('request id logged', lines.some((l) => l.includes('request_id=req_99')), true);
    // Worth surfacing: it means a retry hit the stored response, so the
    // original call had in fact succeeded.
    check('idempotent replay noted', lines.some((l) => l.includes('idempotent replay')), true);
}
{
    const lines: string[] = [];
    const { client } = harness([ok({}, {})], { logger: (line) => lines.push(line) });
    await client.ping();
    check('missing request id logged as -', lines.some((l) => l.includes('request_id=-')), true);
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);

})().catch((e) => { console.error('threw unexpectedly:', e); process.exit(1); });
