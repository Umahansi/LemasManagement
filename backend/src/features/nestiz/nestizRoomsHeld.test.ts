// Rooms held back from sale. Run via `npm run test:nestiz`.

import {
    availableFor, holdConflicts, planHeldSync, resolveHeldCalendar, validateHeldOverride,
} from './nestizRoomsHeld';

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) { failures++; console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`); }
    else console.log(`ok   ${name}`);
};

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

console.log('\n--- resolving held ranges, night by night ---');

check('no overrides: nothing held',
    resolveHeldCalendar([], day('2027-01-01'), day('2027-01-05')), []);

check('one range, fully inside the window',
    resolveHeldCalendar(
        [{ from: day('2027-01-02'), to: day('2027-01-03'), held: 1 }],
        day('2027-01-01'), day('2027-01-05')
    ),
    [{ from: '2027-01-02', to: '2027-01-03', held: 1 }]);

check('adjacent nights at the same count coalesce into one range',
    resolveHeldCalendar(
        [
            { from: day('2027-01-01'), to: day('2027-01-02'), held: 2 },
            { from: day('2027-01-03'), to: day('2027-01-04'), held: 2 },
        ],
        day('2027-01-01'), day('2027-01-05')
    ),
    [{ from: '2027-01-01', to: '2027-01-04', held: 2 }]);

check('a drop back to 0 splits the run and is not itself reported',
    resolveHeldCalendar(
        [
            { from: day('2027-01-01'), to: day('2027-01-01'), held: 1 },
            { from: day('2027-01-02'), to: day('2027-01-02'), held: 0 },
            { from: day('2027-01-03'), to: day('2027-01-03'), held: 1 },
        ],
        day('2027-01-01'), day('2027-01-03')
    ),
    [{ from: '2027-01-01', to: '2027-01-01', held: 1 }, { from: '2027-01-03', to: '2027-01-03', held: 1 }]);

check('a later entry overlapping an earlier one wins',
    resolveHeldCalendar(
        [
            { from: day('2027-01-01'), to: day('2027-01-05'), held: 3 },
            { from: day('2027-01-03'), to: day('2027-01-04'), held: 1 },
        ],
        day('2027-01-01'), day('2027-01-05')
    ),
    [
        { from: '2027-01-01', to: '2027-01-02', held: 3 },
        { from: '2027-01-03', to: '2027-01-04', held: 1 },
        { from: '2027-01-05', to: '2027-01-05', held: 3 },
    ]);

console.log('\n--- what a staff member sees, matching Nestiz\'s own arithmetic ---');

check('3 units, 1 held, nothing booked: 2 available', availableFor(3, 1, 0), 2);
check('3 units, 1 held, 1 Lemas booking: 1 available', availableFor(3, 1, 1), 1);
check('never negative: held and booked exceed units', availableFor(3, 2, 2), 0);
check('the Bungalow default: 0 held is a no-op', availableFor(1, 0, 0), 1);

console.log('\n--- what cannot be held ---');

check('a negative count is refused',
    validateHeldOverride({ from: '2027-01-01', to: '2027-01-02', held: -1 }, 4) !== null, true);
check('holding more than exist is refused',
    validateHeldOverride({ from: '2027-01-01', to: '2027-01-02', held: 5 }, 4) !== null, true);
check('0 held is allowed - that is how a hold is removed',
    validateHeldOverride({ from: '2027-01-01', to: '2027-01-02', held: 0 }, 4), null);
check('holding exactly all of them is allowed',
    validateHeldOverride({ from: '2027-01-01', to: '2027-01-02', held: 4 }, 4), null);

console.log('\n--- syncing to Nestiz: only what changed ---');

check('nothing stored, nothing desired: no-op',
    planHeldSync([], []), { keep: [], cancel: [], create: [] });

check('unchanged range and count: kept, not re-sent',
    planHeldSync(
        [{ from: '2027-01-01', to: '2027-01-02', held: 1 }],
        [{ from: '2027-01-01', to: '2027-01-02', held: 1, nestizBookingId: 'b1' }]
    ),
    {
        keep: [{ from: '2027-01-01', to: '2027-01-02', held: 1, nestizBookingId: 'b1' }],
        cancel: [], create: [],
    });

check('the held count changed: the old one is released and a new one created',
    planHeldSync(
        [{ from: '2027-01-01', to: '2027-01-02', held: 2 }],
        [{ from: '2027-01-01', to: '2027-01-02', held: 1, nestizBookingId: 'b1' }]
    ),
    {
        keep: [],
        cancel: [{ from: '2027-01-01', to: '2027-01-02', held: 1, nestizBookingId: 'b1' }],
        create: [{ from: '2027-01-01', to: '2027-01-02', held: 2 }],
    });

check('held dropped to 0: released and nothing created',
    planHeldSync(
        [],
        [{ from: '2027-01-01', to: '2027-01-02', held: 1, nestizBookingId: 'b1' }]
    ),
    {
        keep: [],
        cancel: [{ from: '2027-01-01', to: '2027-01-02', held: 1, nestizBookingId: 'b1' }],
        create: [],
    });

console.log('\n--- a real booking landing on top of a hold ---');

check('a booking inside the held range is flagged',
    holdConflicts(
        [{ from: '2027-01-05', to: '2027-01-10', held: 1 }],
        [{ _id: 'bk1', checkIn: day('2027-01-06'), checkOut: day('2027-01-08') }]
    ),
    [{ from: '2027-01-05', to: '2027-01-10', held: 1, bookingId: 'bk1', checkIn: '2027-01-06', checkOut: '2027-01-07' }]);

check('a booking outside the held range is not flagged',
    holdConflicts(
        [{ from: '2027-01-05', to: '2027-01-10', held: 1 }],
        [{ _id: 'bk2', checkIn: day('2027-02-01'), checkOut: day('2027-02-03') }]
    ),
    []);

check('no holds, nothing to flag', holdConflicts([], [{ _id: 'bk3', checkIn: day('2027-01-01'), checkOut: day('2027-01-02') }]), []);

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
