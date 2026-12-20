// Tests for the two Nestiz sync rules. Run via `npm run test:nestiz`.
import {
    advanceCursor, isExpectedPollAbsence, isUsableInMode, needsCreating, planBaseRateWrite,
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

console.log('\n--- what a request body says about the base price ---');

// THE REGRESSION THIS FILE EXISTS FOR. Every frontend shipped before the
// editable base-price field echoes the stored value back on every grid save,
// and that value is `null` whenever the room type has no base price. An open
// tab or a cached PWA goes on sending it after the new build deploys. Read as
// "clear it", one such save would strip the live Bungalow's base price and
// close every night that has no dated price of its own.
check('the OLD frontend payload leaves the base price alone',
    planBaseRateWrite({ rateRanges: [], otaRateUSD: null, otaMinStay: null } as never),
    { action: 'keep' });
check('and so does an empty string from a blanked input',
    planBaseRateWrite({ otaRateUSD: '' }), { action: 'keep' });
check('and so does omitting the key entirely',
    planBaseRateWrite({ otaMinStay: 3 } as never), { action: 'keep' });
// The old payload for a room type that DOES have a base price still sets it,
// unchanged - these callers are not broken, just not able to clear.
check('an echoed real price is still a set',
    planBaseRateWrite({ otaRateUSD: 425 }), { action: 'set', rate: 425 });
check('a numeric string from a form field too',
    planBaseRateWrite({ otaRateUSD: '280' }), { action: 'set', rate: 280 });

// Clearing takes a word no old caller has ever sent.
check('clearBaseRate is the only way to clear',
    planBaseRateWrite({ clearBaseRate: true }), { action: 'clear' });
check('clearBaseRate with a null price is still a clear',
    planBaseRateWrite({ clearBaseRate: true, otaRateUSD: null }), { action: 'clear' });
check('a falsy flag clears nothing',
    planBaseRateWrite({ clearBaseRate: false, otaRateUSD: null }), { action: 'keep' });
// Truthiness is not consent: only the literal true.
check('the string "true" is not the flag',
    planBaseRateWrite({ clearBaseRate: 'true', otaRateUSD: null }), { action: 'keep' });
check('asking for both at once is refused rather than guessed',
    planBaseRateWrite({ clearBaseRate: true, otaRateUSD: 300 }).action, 'reject');
check('and nonsense is refused rather than stored as NaN',
    planBaseRateWrite({ otaRateUSD: 'abc' }).action, 'reject');
// Zero is a real number and the bounds check downstream rejects it; it must
// not be mistaken here for an absence.
check('zero is a value, not an absence',
    planBaseRateWrite({ otaRateUSD: 0 }), { action: 'set', rate: 0 });

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
