// Tests for the two Nestiz sync rules. Run via `npm run test:nestiz`.
import {
    advanceCursor, isExpectedPollAbsence, isUsableInMode, needsCreating,
} from './nestizRules';
import { resolveWebhookBase } from './nestizChannels';

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) { failures++; console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`); }
    else console.log(`ok   ${name}`);
};

console.log('--- never mix test and live ids ---');
check('test id usable with a test key', isUsableInMode({ nestizMode: 'test' }, 'lst_1', 'test'), true);
check('live id usable with a live key', isUsableInMode({ nestizMode: 'live' }, 'lst_1', 'live'), true);
// The one that matters: on go-live the key changes and every sandbox id must
// become invisible, so the object is recreated rather than addressed.
check('test id NOT usable with a live key', isUsableInMode({ nestizMode: 'test' }, 'lst_1', 'live'), false);
check('live id NOT usable with a test key', isUsableInMode({ nestizMode: 'live' }, 'lst_1', 'test'), false);
check('no id means not created', isUsableInMode({ nestizMode: 'test' }, undefined, 'test'), false);
check('empty id means not created', isUsableInMode({ nestizMode: 'test' }, '', 'test'), false);
// A row written before nestizMode existed must not be trusted either - we
// cannot know which world its id came from, so it is recreated.
check('missing mode means not created', isUsableInMode({}, 'lst_1', 'test'), false);
check('null mode means not created', isUsableInMode({ nestizMode: null }, 'lst_1', 'test'), false);
check('garbage mode means not created', isUsableInMode({ nestizMode: 'sandbox' }, 'lst_1', 'test'), false);

check('needsCreating is the inverse', needsCreating({ nestizMode: 'test' }, 'lst_1', 'test'), false);
check('needsCreating on mode mismatch', needsCreating({ nestizMode: 'test' }, 'lst_1', 'live'), true);

console.log('\n--- never overwrite a good cursor with a null one ---');
// Verified against the sandbox 2026-12-02: an empty page returns
// next_cursor: null, contradicting the documentation.
check('a real cursor advances', advanceCursor('old', 'new'), 'new');
check('null keeps the stored cursor', advanceCursor('old', null), 'old');
check('undefined keeps the stored cursor', advanceCursor('old', undefined), 'old');
check('empty string keeps the stored cursor', advanceCursor('old', ''), 'old');
check('first ever page with a cursor', advanceCursor(undefined, 'first'), 'first');
check('first ever page, empty result', advanceCursor(undefined, null), undefined);
check('null stored, null received', advanceCursor(null, null), undefined);
// Re-polling a quiet account repeatedly must not erode the position.
check('three empty polls in a row keep the cursor',
    advanceCursor(advanceCursor(advanceCursor('keep', null), null), null), 'keep');

console.log('\n--- a fresh write missing from the poll is normal ---');
const now = new Date('2026-12-02T10:00:00Z');
check('just written', isExpectedPollAbsence(new Date('2026-12-02T09:59:59Z'), now), true);
check('2s ago', isExpectedPollAbsence(new Date('2026-12-02T09:59:58Z'), now), true);
check('10s ago is NOT expected', isExpectedPollAbsence(new Date('2026-12-02T09:59:50Z'), now), false);
check('an hour ago is NOT expected', isExpectedPollAbsence(new Date('2026-12-02T09:00:00Z'), now), false);

console.log('\n--- the webhook URL this server would register ---');
// Render terminates TLS at its proxy and forwards in the clear, so
// req.protocol says "http" and the registration was refused as not-https.
check('behind a TLS-terminating proxy, the forwarded scheme wins',
    resolveWebhookBase({ protocol: 'http', forwardedProto: 'https', host: 'lemasmanagement.onrender.com' }),
    'https://lemasmanagement.onrender.com');
// More than one hop: the first entry is the one the client used.
check('a list of forwarded protocols takes the first',
    resolveWebhookBase({ protocol: 'http', forwardedProto: 'https, http', host: 'example.com' }),
    'https://example.com');
check('spacing in the header does not matter',
    resolveWebhookBase({ protocol: 'http', forwardedProto: '  https  ', host: 'example.com' }),
    'https://example.com');
// No proxy in front: believe the request itself, which is how local
// development stays honest rather than being told it is secure.
check('no forwarded header falls back to the request protocol',
    resolveWebhookBase({ protocol: 'http', host: 'localhost:5000' }),
    'http://localhost:5000');
check('a direct https request needs no header',
    resolveWebhookBase({ protocol: 'https', host: 'example.com' }),
    'https://example.com');
// An explicit URL always wins, so a misconfigured proxy can be worked around.
check('an explicit url overrides everything',
    resolveWebhookBase({ provided: 'https://chosen.example.com', protocol: 'http', forwardedProto: 'http', host: 'wrong.example.com' }),
    'https://chosen.example.com');
check('and is trimmed of trailing slashes',
    resolveWebhookBase({ provided: 'https://chosen.example.com//' }),
    'https://chosen.example.com');
check('a blank url is treated as absent',
    resolveWebhookBase({ provided: '   ', protocol: 'https', host: 'example.com' }),
    'https://example.com');

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
