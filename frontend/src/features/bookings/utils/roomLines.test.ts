// Run with: npm test
import { linesForUnits, linesFromSaved, moveToFreeRooms, priceLine, roomsPayload, spreadPersons, standardRates, type Room, type SavedRoom } from './roomLines.js'

let failures = 0
const check = (name: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual), e = JSON.stringify(expected)
    if (a !== e) { failures++; console.log(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`) }
    else console.log(`ok   ${name}`)
}
const unit = (id: string, type: string, more: Partial<Room> = {}): Room => ({ _id: id, name: id, type, status: 'Active', ...more })
const card = { USD: { RO: 100, BB: 120, HB: 140, FB: 160, extraBed: 25, extraBB: 5, extraHB: 15, extraFB: 25 } }
const triples = ['T1', 'T2', 'T3'].map((id) => unit(id, 'Triple', { rateCard: card, pricePerNight: 30000 }))
const usd = standardRates(triples, 'USD')

const line = { ...linesForUnits(triples.slice(0, 2))[0]!, plan: 'HB' as const }
const hb = priceLine(line, usd, 3, 'BB')
check('HB rate already includes meals: 2 rooms x 3 nights x 140', hb.total, 840)
check('switching to FB uses the FB rate', priceLine({ ...line, plan: 'FB' }, usd, 3, 'BB').total, 960)

const withExtra = { ...line, extraPersons: 1 }
const priced = priceLine(withExtra, usd, 3, 'BB')
check('one extra person: 3 nights x (25 bed + 15 HB meals)', priced.extrasTotal, 120)
const saved = roomsPayload(priced, usd, 3, 'BB')
check('saved totals add up to the shown total', saved.reduce((s, r) => s + r.totalPrice!, 0), priced.total)
check('no separate meal supplement is saved', saved.map((r) => [r.pricePerNight, r.mealSupplementPerNight]), [[140, 0], [140, 0]])

const dates = { checkIn: '2027-01-01', checkOut: '2027-01-04' }
const reopened = linesFromSaved(saved.map((r) => ({ ...r, ...dates })) as SavedRoom[], triples, 3)
check('reopens as one line', reopened.length, 1)
check('reopens with the same total', priceLine(reopened[0]!, usd, 3, 'BB').total, priced.total)

const mixed = { ...line, extraPersons: 1, nightPlans: ['HB' as const, 'FB' as const] }
const mixedPriced = priceLine(mixed, usd, 3, 'BB')
check('meals by night, last plan carries on', mixedPriced.perRoom, 140 + 160 + 160)
const mixedSaved = roomsPayload(mixedPriced, usd, 3, 'BB')
check('supplement holds only the difference', mixedSaved[0]!.mealNights!.map((n) => n.supplement), [0, 20, 20])
check('meals by night reopen the same', priceLine(linesFromSaved(mixedSaved.map((r) => ({ ...r, ...dates })) as SavedRoom[], triples, 3)[0]!, usd, 3, 'BB').total, mixedPriced.total)

const old = linesFromSaved([{ unitId: 'T1', ...dates, pricePerNight: 35000, mealType: 'HB', mealSupplementPerNight: 3000 }], triples, 3)
check('an older booking folds its supplement into the rate', priceLine(old[0]!, usd, 3, 'BB').total, 114000)
const oldNights = linesFromSaved([{ unitId: 'T1', ...dates, pricePerNight: 100, mealType: 'HB', mealNights: [{ mealType: 'HB', supplement: 30 }, { mealType: 'HB', supplement: 40 }, { mealType: 'FB', supplement: 50 }] }], triples, 3)
check('an older mixed stay keeps its total', priceLine(oldNights[0]!, usd, 3, 'BB').total, 420)
const noPrice = linesFromSaved([{ unitId: 'T1', ...dates }], triples, 3)
check('a booking with no price stays blank, not the standard rate', priceLine(noPrice[0]!, usd, 3, 'BB').missingRate, true)
check('and saves no price', roomsPayload(priceLine(noPrice[0]!, usd, 3, 'BB'), usd, 3, 'BB')[0]!.totalPrice, undefined)

const noCard = [unit('A', 'Double', { pricePerNight: 20000 })]
check('LKR price is never reused as USD', standardRates(noCard, 'USD').rates.BB, '')
check('single LKR price stands in for every plan', standardRates(noCard, 'LKR').rates.HB, '20000')

check('extra persons spread', spreadPersons(4, 3), [2, 1, 1])
const moved = moveToFreeRooms([line], triples, new Set(['T1']))
check('a taken room is swapped for a free one', moved[0]!.unitIds, ['T3', 'T2'])
check('nothing free: left as is', moveToFreeRooms([line], triples, new Set(['T1', 'T3']))[0]!.unitIds, ['T1', 'T2'])

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`)
if (failures) throw new Error(`${failures} failed`)
