import { Fragment, useState, type ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'
import type { Unit } from '../../properties/services/unitService'
import { MEAL_TYPES, formatNightLabel, nightDate, type MealType } from '../utils/mealPlan'
import { newLine, plansFor, plansUsed, shownRates, sortRooms, typeOf, type RoomLine, type StandardRates } from '../utils/roomLines'
import Counter from './Counter'
import { fieldClass } from './formStyles'

const PLAN_NAMES: Record<MealType, string> = { RO: 'Room only', BB: 'Breakfast', HB: 'Half board', FB: 'Full board' }

type Props = {
    units: Unit[]
    lines: RoomLine[]
    onChange: (lines: RoomLine[]) => void
    // Rooms taken on these dates; null while that isn't known.
    booked: Set<string> | null
    checkIn: string
    nights: number
    defaultPlan: MealType
    standardFor: (type: string) => StandardRates
    currency: string
    // Editing a booking made for one room: it can move, but not grow.
    oneRoomOnly: boolean
}

/**
 * What the guest is booking, as a table: a row per room type, with how many
 * rooms, their meal plan with its rate, and any extra persons. Prices are only shown here; they're edited in BillingPanel.
 */
function RoomPicker({ units, lines, onChange, booked, checkIn, nights, defaultPlan, standardFor, currency, oneRoomOnly }: Props) {
    // The room type where + was pressed with no more rooms free.
    const [overLimit, setOverLimit] = useState<string | null>(null)
    const chosen = new Set(lines.flatMap((l) => l.unitIds))
    const active = units.filter((u) => u.status === 'Active')
    const types = [...new Set([...active.map(typeOf), ...lines.map((l) => l.type).filter(Boolean)])].sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    )
    const freeRooms = (type?: string) =>
        sortRooms(active.filter((u) => (type === undefined || typeOf(u) === type) && !chosen.has(u._id) && !booked?.has(u._id)))
    const hasChoice = active.length > 1
    const unplaced = lines.filter((l) => l.type === '')

    const update = (id: string, patch: Partial<RoomLine>) => onChange(lines.map((l) => (l.id === id ? { ...l, ...patch } : l)))

    const setCount = (type: string, next: number) => {
        setOverLimit(null)
        const own = lines.filter((l) => l.type === type)
        const last = own[own.length - 1]
        const current = own.reduce((n, l) => n + l.unitIds.length, 0)
        if (next > current) {
            const room = freeRooms(type)[0]
            if (!room) return
            if (last) update(last.id, { unitIds: [...last.unitIds, room._id] })
            else onChange([...lines, newLine(type, [room._id])])
        } else if (last) {
            if (last.unitIds.length === 1) onChange(lines.filter((l) => l.id !== last.id))
            else update(last.id, { unitIds: last.unitIds.slice(0, -1) })
        }
    }

    // Moves the last room out so it can have its own meal plan and extras.
    const split = (line: RoomLine) => {
        const moved = line.unitIds[line.unitIds.length - 1]!
        const index = lines.findIndex((l) => l.id === line.id)
        const rest = { ...line, unitIds: line.unitIds.slice(0, -1) }
        const own = { ...line, id: newLine(line.type, []).id, unitIds: [moved], extraPersons: 0 }
        onChange([...lines.slice(0, index), rest, own, ...lines.slice(index + 1)])
    }

    const changeRoom = (line: RoomLine, index: number, unitId: string) => {
        const type = typeOf(units.find((u) => u._id === unitId))
        const unitIds = line.unitIds.map((id, i) => (i === index ? unitId : id))
        // Moving to another type brings that type's standard rates, not the old room's.
        update(line.id, type === line.type || oneRoomOnly ? { type, unitIds } : { type, unitIds, rates: {}, extraBed: undefined, extraMeals: {} })
    }

    const lineCells = (line: RoomLine) => (
        <LineCells line={line} nights={nights} defaultPlan={defaultPlan} standard={standardFor(line.type)} currency={currency} onUpdate={(patch) => update(line.id, patch)} />
    )
    const lineOptions = (line: RoomLine) => (
        <LineOptions
            line={line}
            units={units}
            booked={booked}
            free={line.unitIds.length === 1 ? freeRooms() : freeRooms(line.type)}
            showRooms={hasChoice && oneRoomOnly}
            checkIn={checkIn}
            nights={nights}
            defaultPlan={defaultPlan}
            rate={shownRates(line, standardFor(line.type)).rate}
            currency={currency}
            onUpdate={(patch) => update(line.id, patch)}
            onChangeRoom={(i, unitId) => changeRoom(line, i, unitId)}
            onSplit={line.unitIds.length > 1 ? () => split(line) : undefined}
        />
    )
    const roomNames = (line: RoomLine) => line.unitIds.map((id) => units.find((u) => u._id === id)?.name).filter(Boolean).join(', ')

    // One room only, or none set up: there is nothing to count.
    if (!hasChoice || oneRoomOnly) {
        return (
            <div>
                {unplaced.length > 0 && hasChoice && <NoRoomYet />}
                <RoomTable counted={false}>
                    {lines.map((line) => (
                        <tbody key={line.id} className="border-t border-border">
                            <tr className={rowClass}>
                                <NameCell name={line.type && line.type !== 'Rooms' ? line.type : roomNames(line) || 'Room'} />
                                {lineCells(line)}
                            </tr>
                            {lineOptions(line)}
                        </tbody>
                    ))}
                </RoomTable>
                {oneRoomOnly && hasChoice && (
                    <p className="mt-1.5 text-xs text-muted-foreground">This booking is for one room. For more rooms, make a new booking.</p>
                )}
            </div>
        )
    }

    return (
        <div>
            {nights < 1 && <p className="mb-2 text-sm text-muted-foreground">Choose the dates to see free rooms and add them.</p>}
            <RoomTable counted>
                {types.map((type) => {
                    const own = lines.filter((l) => l.type === type)
                    const count = own.reduce((n, l) => n + l.unitIds.length, 0)
                    const free = freeRooms(type).length
                    const known = nights > 0 && booked !== null
                    const full = known && free === 0 && count === 0
                    const from = standardFor(type).rates[defaultPlan]
                    const limitMessage =
                        overLimit !== type || !known || free > 0
                            ? null
                            : count === 0
                              ? `No ${type} is free on these dates.`
                              : `Only ${count} ${type} ${count === 1 ? 'room is' : 'rooms are'} free on these dates. You can’t add more.`
                    const only = own.length === 1 ? own[0] : undefined
                    return (
                        <tbody key={type} className={`border-t border-border ${count > 0 ? 'bg-secondary/40' : ''}`}>
                            <tr className={rowClass}>
                                <NameCell name={type} full={full} />
                                <Cell label="Rooms">
                                    <Counter label={`${type} rooms`} value={count} max={known ? count + free : count} onChange={(n) => setCount(type, n)} onLimit={known ? () => setOverLimit(type) : undefined} />
                                </Cell>
                                {only ? (
                                    lineCells(only)
                                ) : (
                                    <>
                                        <Cell label={planColumn} empty={count > 0 || !from}>
                                            <span className="text-muted-foreground">{defaultPlan} · {Number(from).toLocaleString()}</span>
                                        </Cell>
                                        <Cell label="Extra persons" empty />
                                    </>
                                )}
                            </tr>
                            {limitMessage && (
                                <tr className="max-md:block">
                                    <td colSpan={4} className="px-3 pb-2 max-md:block">
                                        <p role="alert" className="flex items-center gap-2 rounded-md bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-500/10 dark:text-red-300">
                                            <AlertTriangle className="h-4 w-4 shrink-0" /> {limitMessage}
                                        </p>
                                    </td>
                                </tr>
                            )}
                            {only && lineOptions(only)}
                            {/* Rooms of one type on different terms get a row each. */}
                            {own.length > 1 &&
                                own.map((line) => [
                                    <tr key={line.id} className={`${rowClass} border-t border-dashed border-border`}>
                                        <NameCell name={roomNames(line)} indent />
                                        <Cell label="Rooms">
                                            <span className="block w-full pl-10 tabular-nums text-muted-foreground max-md:pl-0">{line.unitIds.length}</span>
                                        </Cell>
                                        {lineCells(line)}
                                    </tr>,
                                    <Fragment key={`${line.id}-options`}>{lineOptions(line)}</Fragment>,
                                ])}
                        </tbody>
                    )
                })}
            </RoomTable>
        </div>
    )
}

// On a phone each row becomes a small two-column card and its cells carry their own labels.
const rowClass = 'max-md:grid max-md:grid-cols-2 max-md:gap-x-3 max-md:gap-y-2 max-md:px-3 max-md:py-2.5'

const planColumn = 'Meal plan & rate / night'

function NoRoomYet() {
    return (
        <p className="mb-2 flex items-center gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0" /> This booking has no room yet. Choose one below.
        </p>
    )
}

function RoomTable({ counted, children }: { counted: boolean; children: ReactNode }) {
    const th = 'px-2 py-2 font-semibold first:pl-3 last:pr-3'
    return (
        <div className="overflow-hidden rounded-lg border border-border">
            <table className="w-full border-collapse text-sm max-md:block">
                <thead className="bg-muted text-left text-[11px] uppercase tracking-wide text-muted-foreground max-md:hidden">
                    <tr>
                        <th scope="col" className={th}>Room type</th>
                        {counted && <th scope="col" className={th}>Rooms</th>}
                        <th scope="col" className={th}>{planColumn}</th>
                        <th scope="col" className={th}>Extra persons</th>
                    </tr>
                </thead>
                {children}
            </table>
        </div>
    )
}

function NameCell({ name, full, indent }: { name: string; full?: boolean; indent?: boolean }) {
    return (
        <th
            scope="row"
            className={`py-2 pr-2 text-left max-md:col-span-2 max-md:p-0 ${indent ? 'pl-6 font-medium' : 'pl-3 font-semibold'} ${full ? 'text-muted-foreground' : 'text-foreground'}`}
        >
            {name}
            {full && <span className="block text-xs font-medium text-red-600 dark:text-red-400">Fully booked</span>}
        </th>
    )
}

function Cell({ label, empty, children }: { label: string; empty?: boolean; children?: ReactNode }) {
    return (
        <td className={`px-2 py-2 last:pr-3 max-md:p-0 ${empty ? 'max-md:hidden' : ''}`}>
            <span className="mb-1 hidden text-[11px] font-semibold uppercase tracking-wide text-muted-foreground max-md:block">{label}</span>
            {empty ? <span className="text-muted-foreground/60">–</span> : children}
        </td>
    )
}

type LineProps = { line: RoomLine; nights: number; defaultPlan: MealType; onUpdate: (patch: Partial<RoomLine>) => void }

/** Meal plan, rate and extra persons of one line. */
function LineCells({ line, nights, defaultPlan, standard, currency, onUpdate }: LineProps & { standard: StandardRates; currency: string }) {
    const shown = shownRates(line, standard)
    const rates = plansUsed(line, nights, defaultPlan).map((p) => shown.rate(p))
    const amounts = [...new Set(rates.filter(Boolean).map(Number))].sort((a, b) => a - b)
    return (
        <>
            <Cell label={planColumn}>
                {line.nightPlans ? (
                    <span className="text-foreground">
                        By night
                        {amounts.length > 0 && ` · ${amounts[0]!.toLocaleString()}`}
                        {amounts.length > 1 && `–${amounts[amounts.length - 1]!.toLocaleString()}`}
                    </span>
                ) : (
                    <PlanSelect value={line.plan ?? defaultPlan} label="Meal plan" onChange={(plan) => onUpdate({ plan })} rate={shown.rate} currency={currency} />
                )}
            </Cell>
            <Cell label="Extra persons">
                <Counter label="extra persons" value={line.extraPersons} max={20} onChange={(n) => onUpdate({ extraPersons: n })} />
            </Cell>
        </>
    )
}

type OptionsProps = LineProps & {
    units: Unit[]
    booked: Set<string> | null
    free: Unit[]
    showRooms: boolean
    checkIn: string
    rate: (p: MealType) => string
    currency: string
    onChangeRoom: (index: number, unitId: string) => void
    onSplit?: () => void
}

/** The slim row under a line: which rooms, and the less common choices. */
function LineOptions({ line, units, booked, free, showRooms, checkIn, nights, defaultPlan, rate, currency, onUpdate, onChangeRoom, onSplit }: OptionsProps) {
    const nightly = plansFor(line, nights, defaultPlan)
    const byNight = nights > 1 || line.nightPlans !== null
    const link = 'text-xs font-medium text-primary underline-offset-2 hover:underline'
    const freeByType = [...new Set(free.map(typeOf))].map((type) => ({ type, rooms: free.filter((u) => typeOf(u) === type) }))
    if (!showRooms && !byNight && !onSplit) return null

    return (
        <tr className="max-md:block">
            <td colSpan={4} className="px-3 pb-2.5 max-md:block">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    {showRooms && (
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs text-muted-foreground">Room no.</span>
                            {line.unitIds.map((id, i) => {
                                const taken = Boolean(id && booked?.has(id))
                                return (
                                    <select
                                        key={`${id}-${i}`}
                                        value={id}
                                        onChange={(e) => onChangeRoom(i, e.target.value)}
                                        aria-label={`Room ${i + 1}`}
                                        className={`${fieldClass.replace('h-9 w-full', 'h-8 max-w-full')} ${taken ? 'border-red-400 text-red-700 dark:text-red-400' : ''}`}
                                    >
                                        {id ? (
                                            <option value={id}>{units.find((u) => u._id === id)?.name ?? 'Room'}{taken ? ' (already booked)' : ''}</option>
                                        ) : (
                                            <option value="">Choose a room</option>
                                        )}
                                        {freeByType.map(({ type, rooms }) => (
                                            <optgroup key={type} label={type}>
                                                {rooms.map((u) => <option key={u._id} value={u._id}>{u.name}</option>)}
                                            </optgroup>
                                        ))}
                                    </select>
                                )
                            })}
                        </div>
                    )}
                    {byNight && (
                        <button
                            type="button"
                            onClick={() => onUpdate(line.nightPlans ? { nightPlans: null, plan: nightly[0] ?? line.plan } : { nightPlans: nightly })}
                            className={link}
                        >
                            {line.nightPlans ? 'Same meals every night' : 'Different meals each night'}
                        </button>
                    )}
                    {onSplit && <button type="button" onClick={onSplit} className={link}>Different meals or rate for one room</button>}
                </div>
                {line.nightPlans && (
                    <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">
                        {nightly.map((p, i) => (
                            <li key={i} className="flex items-center gap-2">
                                <span className="w-20 text-xs text-foreground">{formatNightLabel(nightDate(checkIn, i))}</span>
                                <PlanSelect
                                    value={p}
                                    label={`Meal plan for night ${i + 1}`}
                                    onChange={(next) => onUpdate({ nightPlans: nightly.map((old, n) => (n === i ? next : old)) })}
                                    rate={rate}
                                    currency={currency}
                                />
                            </li>
                        ))}
                    </ul>
                )}
            </td>
        </tr>
    )
}

type PlanSelectProps = { value: MealType; onChange: (p: MealType) => void; label: string; rate: (p: MealType) => string; currency: string }

/** The meal plan with its full nightly rate, e.g. "HB · LKR 14,000". */
function PlanSelect({ value, onChange, label, rate, currency }: PlanSelectProps) {
    return (
        <select
            value={value}
            onChange={(e) => onChange(e.target.value as MealType)}
            aria-label={label}
            title={PLAN_NAMES[value]}
            className={`${fieldClass.replace('w-full', 'w-full max-w-48')} font-medium`}
        >
            {MEAL_TYPES.map((p) => (
                <option key={p} value={p}>
                    {p} · {rate(p) ? `${currency} ${Number(rate(p)).toLocaleString()}` : 'no rate'}
                </option>
            ))}
        </select>
    )
}

export default RoomPicker
