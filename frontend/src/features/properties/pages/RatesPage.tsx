import { useEffect, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Info, Loader2 } from 'lucide-react'
import type { PropertyDetailContext } from '../components/PropertyDetailLayout'
import RatesListView, { type RoomTypeMeta, type Selection } from '../components/RatesListView'
import RoomTypeMetaConfirm, { type MetaChange } from '../components/RoomTypeMetaConfirm'
import RatesMonthView from '../components/RatesMonthView'
import RatesYearView, { type YearFilter } from '../components/RatesYearView'
import { useRoomTypeRates } from '../components/useRoomTypeRates'
import {
    rangeDays, startOfDay, startOfMonth, addDays, daysBetweenIso, type StayLike,
} from '../components/ratesListDays'
import { collapse, expand, type Night } from '../components/nestizRateDays'
import { saveRoomTypeRates } from '../services/nestizService'
import DateRangePicker from '../components/DateRangePicker'
import PerGuestPricingDialog from '../components/PerGuestPricingDialog'
import { useNestizStatus, nestizErrorText } from '../components/useNestizStatus'
import { getUnits, type Unit } from '../services/unitService'
import { getBookings } from '../../bookings/services/bookingService'
import { useAuth } from '../../auth/AuthContext'

// Rates and availability.

const VIEWS = [
    { value: 'list', label: 'List view' },
    { value: 'monthly', label: 'Monthly view' },
    { value: 'yearly', label: 'Yearly view' },
] as const

type View = typeof VIEWS[number]['value']

const WINDOW = 31   // days across to begin with, as the extranets show it

export default function RatesPage() {
    const { property } = useOutletContext<PropertyDetailContext>()
    const { isAdmin } = useAuth()
    const propertyId = property?._id

    const { status, loading, error } = useNestizStatus(propertyId)
    const [view, setView] = useState<View>('list')
    const [start, setStart] = useState(() => startOfDay(new Date()))
    const [end, setEnd] = useState(() => addDays(startOfDay(new Date()), WINDOW - 1))
    const [month, setMonth] = useState(() => startOfMonth(new Date()))
    const [yearFrom, setYearFrom] = useState(() => startOfMonth(new Date()))
    const [yearFilter, setYearFilter] = useState<YearFilter>('all')
    const [perGuest, setPerGuest] = useState(false)
    const [restrictions, setRestrictions] = useState(false)
    const [units, setUnits] = useState<Unit[]>([])
    const [bookings, setBookings] = useState<StayLike[]>([])

    useEffect(() => {
        if (!propertyId) return
        let cancelled = false
        Promise.all([getUnits(propertyId), getBookings(propertyId)])
            .then(([u, b]) => {
                if (cancelled) return
                setUnits(u ?? [])
                setBookings((b ?? []) as StayLike[])
            })
            .catch(() => { if (!cancelled) { setUnits([]); setBookings([]) } })
        return () => { cancelled = true }
    }, [propertyId])

    const days = useMemo(() => rangeDays(start, end), [start, end])
    const roomTypes = useMemo(
        () => (status?.roomTypes ?? []).filter((rt) => rt.nestizListingId),
        [status]
    )
    const { rates, reload: reloadRates } = useRoomTypeRates(roomTypes.map((rt) => rt.id))

    // Edits live here, per room type, and only user actions write them - never
    // an effect - so a reload can never quietly overwrite unsaved work.
    const [edits, setEdits] = useState<Record<string, Map<string, Night>>>({})
    const [selection, setSelection] = useState<Selection | null>(null)
    const [saving, setSaving] = useState<string | null>(null)
    const [saveNote, setSaveNote] = useState<string | null>(null)
    /** The room type whose per-guest ladder is open, if any. */
    const [ladderFor, setLadderFor] = useState<string | null>(null)
    const [ladderError, setLadderError] = useState<string | null>(null)
    /** The room type whose listing figures are being saved. */
    const [metaBusy, setMetaBusy] = useState<string | null>(null)
    /** A listing change waiting to be confirmed, with what it would replace. */
    const [metaAsk, setMetaAsk] = useState<
        { id: string; patch: RoomTypeMeta; changes: MetaChange[] } | null
    >(null)
    const [metaError, setMetaError] = useState<string | null>(null)
    const [saveError, setSaveError] = useState<string | null>(null)

    const nightsOf = (id: string) => edits[id] ?? expand(rates[id]?.rateRanges ?? [])

    const picked = selection ? daysBetweenIso(selection.anchor, selection.current) : []
    const pickedRate = (() => {
        if (!selection) return null
        const map = nightsOf(selection.roomTypeId)
        const base = rates[selection.roomTypeId]?.otaRateUSD ?? null
        const values = new Set(picked.map((d) => map.get(d)?.rate ?? base))
        return values.size === 1 ? [...values][0] ?? null : null
    })()
    // null when the picked nights disagree, so neither radio reads as chosen
    // and clicking one is a decision rather than a confirmation.
    const pickedClosed = (() => {
        if (!selection || picked.length === 0) return null
        const map = nightsOf(selection.roomTypeId)
        const values = new Set(picked.map((d) => map.get(d)?.closed === true))
        return values.size === 1 ? [...values][0] ?? false : null
    })()

    const writeNights = (id: string, change: (next: Map<string, Night>) => void) => {
        setEdits((current) => {
            const next = new Map(current[id] ?? expand(rates[id]?.rateRanges ?? []))
            change(next)
            return { ...current, [id]: next }
        })
    }

    // Base price and max guests live on the listing too.
    //
    // The dated ranges are sent back exactly as the server last gave them,
    // not re-collapsed from the edited grid: changing a base price should
    // not quietly commit whatever someone had half-typed into the calendar.
    //
    // Nothing is sent from here directly. Both figures reach every connected
    // platform within a minute, so the Save button opens the confirmation
    // below and the request goes out only once that is accepted.
    const askMeta = (id: string, patch: RoomTypeMeta) => {
        const r = rates[id]
        if (!r) return
        const changes: MetaChange[] = []
        if (patch.clearBaseRate) {
            changes.push({
                field: 'Base price',
                from: r.otaRateUSD == null ? 'none' : `US$ ${r.otaRateUSD}`,
                to: 'none',
            })
        } else if (patch.otaRateUSD !== undefined) {
            changes.push({
                field: 'Base price',
                from: r.otaRateUSD == null ? 'none' : `US$ ${r.otaRateUSD}`,
                to: `US$ ${patch.otaRateUSD}`,
            })
        }
        if (patch.maxGuestsOverride !== undefined) {
            changes.push({
                field: 'Max guests',
                from: String(r.maxGuests),
                to: String(patch.maxGuestsOverride),
            })
        }
        if (changes.length === 0) return
        setSaveError(null); setSaveNote(null); setMetaError(null)
        setMetaAsk({ id, patch, changes })
    }

    const commitMeta = async () => {
        if (!metaAsk) return
        const { id, patch } = metaAsk
        const r = rates[id]
        if (!r) return
        setMetaBusy(id); setMetaError(null)
        try {
            const result = await saveRoomTypeRates(id, {
                rateRanges: r.rateRanges,
                otaMinStay: r.otaMinStay ?? null,
                ...patch,
            })
            setMetaAsk(null)
            reloadRates()
            setSaveNote(
                (patch.maxGuestsOverride !== undefined ? 'Max guests saved. ' : '')
                + (patch.clearBaseRate ? 'Base price removed. ' : '')
                + (patch.otaRateUSD !== undefined ? 'Base price saved. ' : '')
                + (result.listingSynced ? 'The listing was re-sent to Nestiz. ' : '')
                + `${result.pushed} room type(s) pushed.`
            )
        } catch (err) {
            setMetaError(nestizErrorText(err, 'Could not save that'))
        } finally {
            setMetaBusy(null)
        }
    }

    // The ladder lives on the listing rather than the calendar, so saving it
    // re-sends the listing and then the window - which is what makes the new
    // figures apply to nights already pushed.
    const saveLadder = async (id: string, guestsIncluded: number, fewerGuestDiscount: number) => {
        const r = rates[id]
        if (!r) return
        setSaving(id); setLadderError(null); setSaveError(null); setSaveNote(null)
        try {
            await saveRoomTypeRates(id, {
                rateRanges: collapse(nightsOf(id), r.otaRateUSD, r.otaMinStay ?? undefined),
                // Same reason as in saveRoomType: null clears the base price.
                ...(r.otaRateUSD == null ? {} : { otaRateUSD: r.otaRateUSD }),
                otaMinStay: r.otaMinStay ?? null,
                guestsIncluded,
                fewerGuestDiscount,
            })
            setLadderFor(null)
            reloadRates()
            setSaveNote('Saved. Smaller parties are priced from the new ladder.')
        } catch (err) {
            setLadderError(nestizErrorText(err, 'Could not save the per-guest prices'))
        } finally {
            setSaving(null)
        }
    }

    const saveRoomType = async (id: string) => {
        const r = rates[id]
        if (!r) return
        setSaving(id); setSaveError(null); setSaveNote(null)
        try {
            const ranges = collapse(nightsOf(id), r.otaRateUSD, r.otaMinStay ?? undefined)
            const result = await saveRoomTypeRates(id, {
                rateRanges: ranges,
                // Omitted rather than sent as null when there is no base
                // price: null means "clear it", and saving the grid must not
                // wipe a base price it was never editing.
                ...(r.otaRateUSD == null ? {} : { otaRateUSD: r.otaRateUSD }),
                otaMinStay: r.otaMinStay ?? null,
            })
            setEdits((current) => { const next = { ...current }; delete next[id]; return next })
            setSelection(null)
            reloadRates()
            setSaveNote(`Saved. ${result.pushed} room type(s) pushed`
                + (result.outbox
                    ? `, ${result.outbox.succeeded} sent${result.outbox.failed ? `, ${result.outbox.failed} failed` : ''}.`
                    : '.'))
        } catch (err) {
            setSaveError(nestizErrorText(err, 'Could not save the rates'))
        } finally {
            setSaving(null)
        }
    }

    if (!property) return <div className="p-6 text-sm text-muted-foreground">Property not found.</div>
    if (!isAdmin()) {
        return <div className="p-6 text-sm text-muted-foreground">Rates and availability are admin-only.</div>
    }
    if (loading) {
        return (
            <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading...
            </div>
        )
    }

    return (
        <div className="flex h-full flex-col overflow-hidden bg-card">
            {/* ---- page header ---- */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6">
                <h1 className="text-2xl font-semibold text-foreground">Calendar</h1>
                <div className="flex items-center gap-2">
                    <select
                        value={view} onChange={(e) => setView(e.target.value as View)}
                        aria-label="Calendar view"
                        className="h-9 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                    >
                        {VIEWS.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
                    </select>
                    <button
                        type="button"
                        className="h-9 rounded-md border border-sky-600 px-3 text-sm font-semibold text-sky-700 hover:bg-sky-50 dark:border-sky-500 dark:text-sky-400 dark:hover:bg-sky-500/10"
                    >
                        Availability settings
                    </button>
                    <Info className="h-5 w-5 text-muted-foreground" />
                </div>
            </div>

            {/* ---- toolbar, different per view ---- */}
            {view === 'yearly' ? (
                <div className="flex flex-wrap items-end gap-4 px-4 py-3 sm:px-6">
                    <label className="text-xs text-muted-foreground">
                        Year
                        <select
                            value={yearFrom.getFullYear() === new Date().getFullYear()
                                && yearFrom.getMonth() === new Date().getMonth() ? 'rolling' : String(yearFrom.getFullYear())}
                            onChange={(e) => setYearFrom(e.target.value === 'rolling'
                                ? startOfMonth(new Date())
                                : new Date(Number(e.target.value), 0, 1))}
                            className="mt-0.5 block h-9 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                        >
                            <option value="rolling">Next 12 months</option>
                            {[0, 1, 2].map((n) => {
                                const y = new Date().getFullYear() + n
                                return <option key={y} value={y}>{y}</option>
                            })}
                        </select>
                    </label>
                    {/* Highlight rather than hide: the shape of the month has
                        to stay readable whichever filter is on. */}
                    <div className="flex overflow-hidden rounded-full border border-input">
                        {([
                            { value: 'all', label: 'All dates' },
                            { value: 'bookable', label: 'Bookable dates' },
                            { value: 'soldout', label: 'Sold out dates' },
                        ] as const).map((f) => (
                            <button
                                key={f.value} type="button" onClick={() => setYearFilter(f.value)}
                                className={`h-9 px-4 text-sm ${
                                    yearFilter === f.value
                                        ? 'bg-primary font-medium text-primary-foreground'
                                        : 'bg-card text-foreground hover:bg-muted'
                                }`}
                            >
                                {f.label}
                            </button>
                        ))}
                    </div>
                </div>
            ) : view === 'list' ? (
                <div className="flex flex-wrap items-center gap-4 px-4 py-3 sm:px-6">
                    <DateRangePicker
                        from={start} to={end}
                        onChange={(a, z) => { setStart(a); setEnd(z) }}
                    />
                    <label className="flex items-center gap-2 text-sm text-foreground">
                        <input
                            type="checkbox" checked={perGuest} onChange={(e) => setPerGuest(e.target.checked)}
                            className="h-4 w-4 rounded border-input"
                        />
                        Pricing per guest
                    </label>
                    <label className="flex items-center gap-2 text-sm text-foreground">
                        <input
                            type="checkbox" checked={restrictions} onChange={(e) => setRestrictions(e.target.checked)}
                            className="h-4 w-4 rounded border-input"
                        />
                        Restrictions
                    </label>
                </div>
            ) : null}

            {(error || saveError) && (
                <div className="mx-4 mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 sm:mx-6 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                    {saveError ?? error}
                </div>
            )}
            {saveNote && (
                <div className="mx-4 mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 sm:mx-6 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                    {saveNote}
                </div>
            )}

            {/* ---- the grid ---- */}
            {/* The list view scrolls both ways in this one box, so its date
                headings can stick to the top: a nested horizontal scroller
                would become what "sticky" sticks to, and it never scrolls down. */}
            <div className={`min-h-0 flex-1 border-t border-border ${view === 'list' ? 'overflow-auto' : 'overflow-y-auto'}`}>
                {!status?.nestizEnabled ? (
                    <p className="p-6 text-sm text-muted-foreground">
                        {property.title} is not on the channel manager, so there are no platform rates to show.
                    </p>
                ) : roomTypes.length === 0 ? (
                    <p className="p-6 text-sm text-muted-foreground">No room type exists in Nestiz yet.</p>
                ) : view === 'yearly' ? (
                    <RatesYearView
                        roomTypes={roomTypes} units={units} bookings={bookings}
                        from={yearFrom} filter={yearFilter}
                    />
                ) : view === 'monthly' ? (
                    <RatesMonthView
                        roomTypes={roomTypes} units={units} bookings={bookings} rates={rates}
                        month={month}
                        onShiftMonth={(by) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + by, 1))}
                    />
                ) : (
                    <RatesListView
                        roomTypes={roomTypes} units={units} bookings={bookings} days={days}
                        onShift={(by) => { setStart((d) => addDays(d, by)); setEnd((d) => addDays(d, by)) }}
                        perGuest={perGuest} restrictions={restrictions}
                        rates={rates} nightsOf={nightsOf}
                        selection={selection} onSelect={setSelection}
                        onEditLadder={(id) => { setLadderError(null); setLadderFor(id) }}
                        onMeta={askMeta}
                        metaBusy={metaBusy}
                        edit={{
                            current: pickedRate,
                            currentClosed: pickedClosed,
                            busy: saving === selection?.roomTypeId,
                            dirty: selection ? edits[selection.roomTypeId] !== undefined : false,
                            onApply: (rate, nights) => {
                                if (!selection) return
                                writeNights(selection.roomTypeId, (next) => {
                                    for (const day of nights) {
                                        // The popover no longer asks for a minimum
                                        // stay, and availability is a separate
                                        // control, so both have to survive a price
                                        // change rather than being reset by it.
                                        const was = next.get(day)
                                        next.set(day, {
                                            rate,
                                            ...(was?.minStay == null ? {} : { minStay: was.minStay }),
                                            ...(was?.closed ? { closed: true } : {}),
                                        })
                                    }
                                })
                            },
                            // Opening and shutting is its own action, not a
                            // side effect of pricing. A night with no dated
                            // entry needs one made at the standard rate, or
                            // there is nowhere to record that it is shut.
                            onAvailability: (closed, nights) => {
                                if (!selection) return
                                const base = rates[selection.roomTypeId]?.otaRateUSD
                                writeNights(selection.roomTypeId, (next) => {
                                    for (const day of nights) {
                                        const was = next.get(day)
                                        const rate = was?.rate ?? base
                                        if (rate == null) continue
                                        next.set(day, {
                                            rate,
                                            ...(was?.minStay == null ? {} : { minStay: was.minStay }),
                                            ...(closed ? { closed: true } : {}),
                                        })
                                    }
                                })
                            },
                            onReset: (nights) => {
                                if (!selection) return
                                writeNights(selection.roomTypeId, (next) => {
                                    for (const day of nights) next.delete(day)
                                })
                            },
                            onSave: () => { if (selection) void saveRoomType(selection.roomTypeId) },
                        }}
                    />
                )}
            </div>

            {ladderFor && rates[ladderFor] && (
                <PerGuestPricingDialog
                    label={rates[ladderFor].label}
                    maxGuests={rates[ladderFor].maxGuests}
                    guestsIncluded={rates[ladderFor].guestsIncluded}
                    base={rates[ladderFor].otaRateUSD}
                    discount={rates[ladderFor].fewerGuestDiscount}
                    discountEnabled={rates[ladderFor].fewerGuestDiscountEnabled}
                    busy={saving === ladderFor}
                    error={ladderError}
                    onClose={() => setLadderFor(null)}
                    onSave={(included, off) => void saveLadder(ladderFor, included, off)}
                />
            )}

            {metaAsk && rates[metaAsk.id] && (
                <RoomTypeMetaConfirm
                    roomTypeLabel={rates[metaAsk.id].label}
                    changes={metaAsk.changes}
                    // Only 'connected' means a guest can book it. A channel
                    // still authorizing is paperwork, and warning about it
                    // would teach people to click through the warning that
                    // matters.
                    connected={rates[metaAsk.id].channels
                        .filter((c) => c.status === 'connected')
                        .map((c) => c.channel)}
                    clearing={metaAsk.patch.clearBaseRate === true}
                    busy={metaBusy === metaAsk.id}
                    error={metaError}
                    onCancel={() => { setMetaAsk(null); setMetaError(null) }}
                    onConfirm={() => void commitMeta()}
                />
            )}
        </div>
    )
}
