import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import { CalendarDays, ChevronLeft, ChevronRight, Loader2, Upload, X } from 'lucide-react'
import { getRoomTypeRates, saveRoomTypeRates, type RoomTypeRates } from '../services/nestizService'
import {
    collapse, daysBetween, expand, iso, MONTHS, prettyDay, startOfMonth, today,
    type Night,
} from './nestizRateDays'

// Rates for one room type, edited the way a channel manager's own extranet
// does it: a calendar you drag across, and the nights you picked priced in one
// go.
//
// The night arithmetic - and why the state is a map of nights rather than the
// list of ranges the server stores - is in nestizRateDays.ts next door.
//
// One thing about this screen is worth saying here. The price by party size is
// a straight line, and its step is the same on
// every date. That is not a simplification made here: Nestiz carries one rate
// per night plus one guests_included and one extra_guest_fee per listing, so
// a grid that steps unevenly from date to date cannot be sent at all. The
// editor shows the ladder it will really send rather than letting the
// difference surface on the live site.

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const errorOf = (err: unknown, fallback: string): string => {
    if (!axios.isAxiosError(err)) return fallback
    const d = err.response?.data as { message?: string; code?: string; requestId?: string } | undefined
    if (!d) return fallback
    return [d.message ?? fallback, d.code ? `(${d.code})` : '', d.requestId ? `· ${d.requestId}` : '']
        .filter(Boolean).join(' ')
}

type Props = { roomTypeId: string; onSaved?: () => void }

export default function NestizRateCalendar({ roomTypeId, onSaved }: Props) {
    const [data, setData] = useState<RoomTypeRates | null>(null)
    const [nights, setNights] = useState<Map<string, Night>>(new Map())
    const [base, setBase] = useState('')
    const [baseMinStay, setBaseMinStay] = useState('')
    const [maxGuestsDraft, setMaxGuestsDraft] = useState('')
    const [included, setIncluded] = useState('')
    const [extraFee, setExtraFee] = useState('')
    const [month, setMonth] = useState(() => startOfMonth(today()))
    const [sel, setSel] = useState<{ anchor: string; current: string } | null>(null)
    const [awaitingEnd, setAwaitingEnd] = useState(false)
    const [draftRate, setDraftRate] = useState('')
    const [draftMinStay, setDraftMinStay] = useState('')
    const [ladderDraft, setLadderDraft] = useState<{ guests: number; text: string } | null>(null)
    const [dirty, setDirty] = useState(false)
    const [loading, setLoading] = useState(true)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
    const dragging = useRef(false)
    const moved = useRef(false)
    const startedSpan = useRef(false)
    const pointerHandled = useRef(false)

    const apply = useCallback((d: RoomTypeRates) => {
        setData(d)
        setNights(expand(d.rateRanges))
        setBase(d.otaRateUSD != null ? String(d.otaRateUSD) : '')
        setBaseMinStay(d.otaMinStay != null ? String(d.otaMinStay) : '')
        setMaxGuestsDraft(String(d.maxGuests))
        setIncluded(String(d.guestsIncluded))
        setExtraFee(String(d.extraGuestFee))
        setDirty(false)
        setSel(null)
        setError(null)
    }, [])

    useEffect(() => {
        let cancelled = false
        getRoomTypeRates(roomTypeId)
            .then((d) => { if (!cancelled) apply(d) })
            .catch((err: unknown) => { if (!cancelled) setError(errorOf(err, 'Could not load the rates')) })
            .finally(() => { if (!cancelled) setLoading(false) })
        return () => { cancelled = true }
    }, [roomTypeId, apply])

    // A drag ends wherever the pointer is released, which is often outside the
    // grid, so the end is caught on the window rather than on a cell.
    //
    // Whether the span is left open for a second click is only known here: a
    // press that started a span and never moved was a click, so the next pick
    // should extend it. A press that moved, or that was itself the second
    // click, has already said where the span ends.
    useEffect(() => {
        const stop = () => {
            if (!dragging.current) return
            dragging.current = false
            setAwaitingEnd(startedSpan.current && !moved.current)
        }
        window.addEventListener('pointerup', stop)
        return () => window.removeEventListener('pointerup', stop)
    }, [])

    const baseRate = base.trim() === '' ? null : Number(base)
    const baseMin = baseMinStay.trim() === '' ? undefined : Number(baseMinStay)
    // The typed value leads, so the ladder and the "guests in the rate" list
    // grow as soon as the number is raised rather than only after a save.
    const typedMax = Number(maxGuestsDraft)
    const maxGuests = Number.isInteger(typedMax) && typedMax >= 1 && typedMax <= 30
        ? typedMax
        : data?.maxGuests ?? 2
    const inc = Math.min(Math.max(1, Number(included) || maxGuests), maxGuests)
    const fee = Number(extraFee) || 0

    const selected = useMemo(() => (sel ? daysBetween(sel.anchor, sel.current) : []), [sel])
    const selectedSet = useMemo(() => new Set(selected), [selected])

    const priceOf = useCallback(
        (day: string): number | null => nights.get(day)?.rate ?? baseRate,
        [nights, baseRate]
    )
    const minStayOf = (day: string): number | undefined => nights.get(day)?.minStay ?? baseMin

    // What the selection already holds, so the box opens on the real figure
    // rather than empty, and shows nothing when the nights disagree.
    const selectionRate = useMemo(() => {
        const values = new Set(selected.map((d) => priceOf(d)))
        return values.size === 1 ? [...values][0] ?? null : null
    }, [selected, priceOf])
    const selectionMixed = selected.length > 0 && selectionRate === null

    // Three ways to pick a span, all landing on the same {anchor, current}:
    // drag across the nights, click the first then the last, or shift-click.
    // The second and third are what make this usable on a phone, where
    // dragging fights the page scroll, and with a keyboard, where there is no
    // pointer at all.
    //
    // `awaitingEnd` is what makes the two-click form work: it means a start is
    // picked and the next pick extends rather than starting over. A drag turns
    // it off, because the drag already said where the span ends.

    const extendTo = (day: string) => {
        setSel((current) => (current ? { anchor: current.anchor, current: day } : { anchor: day, current: day }))
        setAwaitingEnd(false)
    }

    const startAt = (day: string, thenAwaitEnd: boolean) => {
        setSel({ anchor: day, current: day })
        setAwaitingEnd(thenAwaitEnd)
        setDraftRate('')
        setDraftMinStay('')
        setLadderDraft(null)
    }

    /** One pick, however it arrived: extend a pending span, or start a new one. */
    const pick = (day: string, extend: boolean, thenAwaitEnd: boolean) => {
        if (extend && sel) extendTo(day)
        else startAt(day, thenAwaitEnd)
    }

    const onCellDown = (day: string, e: React.PointerEvent) => {
        // A pointer press is followed by a click on the same cell. Both would
        // otherwise act, and the click would cancel the pending start the
        // press just made - which is exactly how the two-click form broke.
        pointerHandled.current = true
        const extend = e.shiftKey || awaitingEnd
        const mouse = e.pointerType === 'mouse'
        if (mouse) { dragging.current = true; moved.current = false; startedSpan.current = !extend }
        pick(day, extend, !mouse)
    }

    const onCellEnter = (day: string) => {
        if (!dragging.current) return
        moved.current = true
        extendTo(day)
    }

    // The keyboard path, and any pointer the press handler did not see.
    const onCellClick = (day: string) => {
        if (pointerHandled.current) { pointerHandled.current = false; return }
        pick(day, awaitingEnd, true)
    }

    /** Writes the drafted price onto every selected night. */
    const applyToSelection = () => {
        const rate = draftRate.trim() === '' ? selectionRate : Number(draftRate)
        if (rate == null || !Number.isFinite(rate) || rate <= 0) {
            setError('Enter a price above zero for these nights')
            return
        }
        const ms = draftMinStay.trim() === '' ? undefined : Number(draftMinStay)
        if (ms !== undefined && (!Number.isInteger(ms) || ms < 1 || ms > 90)) {
            setError('The minimum stay must be a whole number of nights between 1 and 90')
            return
        }
        setNights((current) => {
            const next = new Map(current)
            for (const day of selected) next.set(day, ms === undefined ? { rate } : { rate, minStay: ms })
            return next
        })
        setError(null)
        setDirty(true)
        setSel(null)
    }

    /** Drops the exception, so these nights fall back to the standard rate. */
    const resetSelection = () => {
        setNights((current) => {
            const next = new Map(current)
            for (const day of selected) next.delete(day)
            return next
        })
        setDirty(true)
        setSel(null)
    }

    /**
     * Typing a price for a party size sets the step, back-solved from the rate
     * those nights carry. Nestiz holds one step per listing, so this is the
     * same on every date - said once, under the row.
     *
     * The box has to hold what is being typed, not what the figure currently
     * works out as. Bound straight to the computed price it fought back: a box
     * reading 420 took a keystroke, solved an impossible step, clamped it to
     * zero, and painted 420 again - so typing "450" over it appended instead
     * of replacing, and 420 became 4205. The draft lives here until the box is
     * left or Enter is pressed, and only then does it mean anything.
     */
    const commitLadder = () => {
        if (!ladderDraft) return
        const { guests, text } = ladderDraft
        setLadderDraft(null)
        const anchorRate = selectionRate ?? baseRate
        if (anchorRate == null || guests <= inc || text.trim() === '') return
        const wanted = Number(text)
        if (!Number.isFinite(wanted)) {
            setError(`"${text}" is not a price`)
            return
        }
        // Below the nightly rate would be a discount for bringing more
        // people. Nestiz has no field for it, and silently clamping to zero
        // is what made the box look broken.
        if (wanted < anchorRate) {
            setError(`A party of ${guests} cannot cost less than the USD ${anchorRate} these nights already cost`)
            return
        }
        setError(null)
        setExtraFee(String(Math.round(((wanted - anchorRate) / (guests - inc)) * 100) / 100))
        setDirty(true)
    }

    const ladderAgainst = selectionRate ?? baseRate
    const ladder = useMemo(() => Array.from({ length: maxGuests }, (_, i) => {
        const guests = i + 1
        const price = ladderAgainst == null
            ? null
            : Math.round((ladderAgainst + Math.max(0, guests - inc) * fee) * 100) / 100
        return { guests, price }
    }), [maxGuests, ladderAgainst, inc, fee])

    const ranges = useMemo(() => collapse(nights, baseRate, baseMin), [nights, baseRate, baseMin])

    const save = async () => {
        setBusy(true); setError(null); setNotice(null)
        try {
            const result = await saveRoomTypeRates(roomTypeId, {
                rateRanges: ranges,
                otaRateUSD: baseRate,
                otaMinStay: baseMin ?? null,
                maxGuestsOverride: maxGuests,
                guestsIncluded: inc,
                extraGuestFee: fee,
            })
            setNotice(`Saved. ${result.pushed} room type(s) pushed`
                + (result.outbox
                    ? `, ${result.outbox.succeeded} sent${result.outbox.failed ? `, ${result.outbox.failed} failed` : ''}`
                    : '')
                + (result.listingSynced ? `, guest limit re-sent to the platforms.` : '.'))
            apply(await getRoomTypeRates(roomTypeId))
            onSaved?.()
        } catch (err) {
            setError(errorOf(err, 'Could not save the rates'))
        } finally {
            setBusy(false)
        }
    }

    if (loading) {
        return <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading rates...
        </div>
    }
    if (!data) return <p className="text-sm text-red-600 dark:text-red-400">{error ?? 'Could not load the rates'}</p>

    const firstNight = today()

    return (
        <div className="space-y-4">
            {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                    {error}
                </div>
            )}
            {notice && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                    {notice}
                </div>
            )}

            {/* ---- the rate every unpainted night sells at ---- */}
            <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-muted/30 p-3">
                <label className="text-xs text-muted-foreground">
                    Standard rate
                    <span className="mt-0.5 flex items-center gap-1.5">
                        <span className="text-sm text-muted-foreground">USD</span>
                        <input
                            value={base} onChange={(e) => { setBase(e.target.value); setDirty(true) }}
                            inputMode="decimal" placeholder="400"
                            className="h-9 w-24 rounded-md border border-input bg-card px-2 text-sm font-medium text-foreground"
                        />
                    </span>
                </label>
                <label className="text-xs text-muted-foreground">
                    Min nights
                    <input
                        value={baseMinStay} onChange={(e) => { setBaseMinStay(e.target.value); setDirty(true) }}
                        inputMode="numeric" placeholder="any"
                        className="mt-0.5 block h-9 w-20 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                    />
                </label>
                {/* The ceiling everything else here is bounded by, and the one
                    figure the platforms disagree with most often. */}
                <label className="text-xs text-muted-foreground">
                    Max guests
                    <input
                        value={maxGuestsDraft}
                        onChange={(e) => {
                            // "Everyone is included" is how Lemas prices a whole
                            // unit, and it is written as guests included = max
                            // guests. Raising the ceiling on its own would quietly
                            // turn the new places into chargeable extras, which is
                            // never what raising it meant.
                            if (Number(included) === maxGuests) setIncluded(e.target.value)
                            setMaxGuestsDraft(e.target.value)
                            setLadderDraft(null)
                            setDirty(true)
                        }}
                        inputMode="numeric" placeholder="2"
                        className="mt-0.5 block h-9 w-20 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                    />
                </label>
                <label className="text-xs text-muted-foreground">
                    Guests in the rate
                    <select
                        value={String(inc)} onChange={(e) => { setIncluded(e.target.value); setDirty(true) }}
                        className="mt-0.5 block h-9 w-24 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                    >
                        {Array.from({ length: maxGuests }, (_, i) => i + 1).map((n) => (
                            <option key={n} value={n}>{n}</option>
                        ))}
                    </select>
                </label>
                <p className="min-w-[12rem] flex-1 text-xs text-muted-foreground">
                    Every night sells at the standard rate unless you price it on the calendar.
                    Changing max guests re-sends the listing to the platforms.
                </p>
            </div>

            {/* Each platform keeps its own idea of how big a party the room
                takes, and Lemas does not get a vote. Where it reaches past
                ours, the parties in between are priced from the platform's own
                table and the only sign of it is in that platform's extranet. */}
            {data.channels.some((c) => c.gap) && (
                <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                    {data.channels.filter((c) => c.gap).map((c) => (
                        <p key={c.channel}><strong className="capitalize">{c.channel}</strong>: {c.gap}</p>
                    ))}
                </div>
            )}

            {/* Calendar on the left, what to do with the picked nights on the
                right. The panel holds its place whether or not anything is
                selected, so picking dates never shifts the grid under the
                pointer mid-drag. */}
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
                <div className="min-w-0 flex-1">
                    <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-xs text-muted-foreground">
                            Drag across nights, or click the first and then the last
                        </p>
                        <div className="flex items-center gap-1">
                            <button
                                type="button" aria-label="Previous month"
                                onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))}
                                className="rounded-md border border-input bg-card p-1.5 text-foreground hover:bg-muted"
                            >
                                <ChevronLeft className="h-4 w-4" />
                            </button>
                            <button
                                type="button" aria-label="Next month"
                                onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))}
                                className="rounded-md border border-input bg-card p-1.5 text-foreground hover:bg-muted"
                            >
                                <ChevronRight className="h-4 w-4" />
                            </button>
                        </div>
                    </div>

                    <div className="space-y-5">
                        {[0, 1].map((offset) => {
                            const shown = new Date(month.getFullYear(), month.getMonth() + offset, 1)
                            const blanks = (shown.getDay() + 6) % 7      // Monday-first grid
                            const length = new Date(shown.getFullYear(), shown.getMonth() + 1, 0).getDate()
                            return (
                                <div key={offset}>
                                    <p className="mb-2 text-base font-semibold text-foreground">
                                        {MONTHS[shown.getMonth()]} {shown.getFullYear()}
                                    </p>
                                    {/* One bordered sheet rather than loose tiles: at
                                        this size the gaps read as missing days. */}
                                    <div className="grid grid-cols-7 overflow-hidden rounded-lg border border-border [&>*:nth-child(7n)]:border-r-0">
                                        {WEEKDAYS.map((d) => (
                                            <div
                                                key={d}
                                                className="border-b border-r border-border bg-muted/40 py-1.5 text-center text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
                                            >
                                                {d}
                                            </div>
                                        ))}
                                        {Array.from({ length: blanks }, (_, i) => (
                                            <div key={`blank${i}`} className="min-h-[4rem] border-b border-r border-border bg-muted/20" />
                                        ))}
                                        {Array.from({ length }, (_, i) => {
                                            const date = new Date(shown.getFullYear(), shown.getMonth(), i + 1)
                                            const day = iso(date)
                                            const past = date < firstNight
                                            const price = priceOf(day)
                                            const isSelected = selectedSet.has(day)
                                            const overridden = nights.has(day)
                                            const ms = minStayOf(day)
                                            return (
                                                <button
                                                    key={day} type="button" disabled={past}
                                                    onPointerDown={(e) => onCellDown(day, e)}
                                                    onPointerEnter={() => onCellEnter(day)}
                                                    onClick={() => onCellClick(day)}
                                                    className={[
                                                        'flex min-h-[4rem] flex-col justify-between border-b border-r border-border p-1.5 text-left transition-colors',
                                                        past
                                                            ? 'cursor-default bg-muted/20 text-muted-foreground/40'
                                                            : isSelected
                                                                ? 'bg-primary text-primary-foreground'
                                                                : overridden
                                                                    ? 'bg-gold/10 text-foreground hover:bg-gold/20'
                                                                    : 'bg-card text-foreground hover:bg-muted',
                                                    ].join(' ')}
                                                >
                                                    <span className={`text-xs font-medium ${isSelected || past ? '' : 'text-foreground'}`}>
                                                        {i + 1}
                                                    </span>
                                                    {!past && (
                                                        <span className="self-end text-right leading-tight">
                                                            <span className={`text-[10px] ${isSelected ? 'opacity-80' : 'text-muted-foreground'}`}>
                                                                USD{' '}
                                                            </span>
                                                            <span className="text-xs font-semibold tabular-nums">
                                                                {price != null ? price : '--'}
                                                            </span>
                                                            {ms ? (
                                                                <span className={`block text-[9px] ${isSelected ? 'opacity-80' : 'text-muted-foreground'}`}>
                                                                    {ms}n min
                                                                </span>
                                                            ) : null}
                                                        </span>
                                                    )}
                                                </button>
                                            )
                                        })}
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                </div>

                {/* ---- what to do with the nights just picked ---- */}
                <aside className="w-full shrink-0 self-start rounded-xl border border-border bg-card p-4 lg:sticky lg:top-4 lg:w-80">
                    {selected.length === 0 ? (
                        <div className="py-8 text-center">
                            <div className="mx-auto grid w-fit grid-cols-5 gap-1" aria-hidden="true">
                                {Array.from({ length: 15 }, (_, i) => (
                                    <span
                                        key={i}
                                        className={`h-3.5 w-3.5 rounded-[3px] ${
                                            i === 6 ? 'bg-primary' : i === 7 || i === 8 ? 'bg-primary/40' : 'bg-muted'
                                        }`}
                                    />
                                ))}
                            </div>
                            <p className="mt-4 text-sm font-semibold text-foreground">
                                Select a date to edit rates
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                                Click a date in the calendar, or drag to select a range.
                            </p>
                        </div>
                    ) : (
                        <div className="space-y-4">
                            <div className="flex items-center justify-between gap-2">
                                <p className="text-sm font-semibold text-foreground">
                                    {selected.length} night{selected.length === 1 ? '' : 's'} selected
                                </p>
                                <button
                                    type="button" onClick={() => setSel(null)} aria-label="Clear the selection"
                                    className="rounded p-1 text-muted-foreground hover:bg-muted"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            </div>

                            <p className="flex items-center gap-1.5 rounded-md border border-border bg-muted/40 px-2.5 py-2 text-xs text-foreground">
                                <CalendarDays className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                {prettyDay(selected[0] ?? '')}
                                {selected.length > 1 && <> &ndash; {prettyDay(selected[selected.length - 1] ?? '')}</>}
                            </p>

                            <label className="block text-xs text-muted-foreground">
                                Price these nights
                                <span className="mt-1 flex items-center gap-1.5">
                                    <span className="text-sm text-muted-foreground">USD</span>
                                    <input
                                        value={draftRate} onChange={(e) => setDraftRate(e.target.value)}
                                        inputMode="decimal"
                                        placeholder={selectionMixed ? 'mixed' : String(selectionRate ?? '')}
                                        className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm font-medium text-foreground"
                                    />
                                </span>
                            </label>
                            <label className="block text-xs text-muted-foreground">
                                Min nights
                                <input
                                    value={draftMinStay} onChange={(e) => setDraftMinStay(e.target.value)}
                                    inputMode="numeric" placeholder="any"
                                    className="mt-1 block h-9 w-full rounded-md border border-input bg-card px-2 text-sm text-foreground"
                                />
                            </label>

                            <div className="flex gap-2">
                                <button
                                    type="button" onClick={applyToSelection}
                                    className="h-9 flex-1 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90"
                                >
                                    Apply
                                </button>
                                <button
                                    type="button" onClick={resetSelection}
                                    title="Drop the dated price so these nights fall back to the standard rate"
                                    className="h-9 rounded-md border border-input bg-card px-3 text-sm font-medium text-foreground hover:bg-muted"
                                >
                                    Back to standard
                                </button>
                            </div>

                            {/* The per-guest ladder, against whatever these nights cost. */}
                            <div className="border-t border-border pt-3">
                                <p className="mb-1.5 text-xs font-medium text-foreground">Price by party size</p>
                                <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
                                    {ladder.map(({ guests, price }) => (
                                        <label key={guests} className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                                            <span>{guests} guest{guests === 1 ? '' : 's'}</span>
                                            <input
                                                value={ladderDraft?.guests === guests ? ladderDraft.text : price ?? ''}
                                                readOnly={guests <= inc}
                                                onChange={(e) => setLadderDraft({ guests, text: e.target.value })}
                                                onBlur={commitLadder}
                                                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitLadder() } }}
                                                inputMode="decimal"
                                                title={guests <= inc ? 'Covered by the nightly rate' : 'Sets the charge per extra guest'}
                                                className={`h-8 w-24 rounded-md border px-2 text-right text-sm tabular-nums ${
                                                    guests <= inc
                                                        ? 'border-transparent bg-muted text-muted-foreground'
                                                        : 'border-input bg-card font-medium text-foreground'
                                                }`}
                                            />
                                        </label>
                                    ))}
                                </div>
                                {/* With every guest included there is no "extra guest"
                                    to charge for, so every box is read-only and the row
                                    looks broken unless it says why. */}
                                <p className="mt-2 text-xs text-muted-foreground">
                                    {inc >= maxGuests
                                        ? <>The nightly rate covers all {maxGuests} guests. To charge more for a
                                            bigger party, lower <strong>Guests in the rate</strong> above, then type the
                                            price you want here. </>
                                        : fee > 0
                                            ? <>USD {fee} for each guest above {inc}. Type any box to change it. </>
                                            : <>Type a box to charge for guests above {inc}. </>}
                                    The step per extra guest is one figure for the whole room type, so setting it
                                    here sets it on every date.
                                </p>
                                {/* What the platforms do with it afterwards is theirs,
                                    not ours - Booking.com discounts smaller parties by
                                    its own rules, Expedia keeps a fixed table. Naming
                                    the number here is the only warning anyone gets
                                    before reading it off a live listing. */}
                                {data.channels.filter((c) => c.maxOccupancy).length > 0 && (
                                    <p className="mt-1.5 text-xs text-muted-foreground">
                                        {data.channels.filter((c) => c.maxOccupancy).map((c) => (
                                            <span key={c.channel} className="mr-2 inline-block">
                                                <span className="capitalize">{c.channel}</span> prices parties of 1&ndash;{c.maxOccupancy}
                                                {c.pricing === 'per_room' ? ' from its own table' : ''}.
                                            </span>
                                        ))}
                                        Check each platform&rsquo;s own grid for what a smaller party is quoted.
                                    </p>
                                )}
                            </div>
                        </div>
                    )}
                </aside>
            </div>

            {/* ---- save ---- */}
            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
                <button
                    type="button" onClick={save} disabled={busy || !dirty}
                    className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    {dirty ? 'Save and send to the platforms' : 'Saved'}
                </button>
                <span className="text-xs text-muted-foreground">
                    {ranges.length === 0
                        ? 'No dated prices - every night is at the standard rate.'
                        : `${ranges.length} dated price${ranges.length === 1 ? '' : 's'}.`}
                    {data.calendarPushedThrough && <> Sent through {String(data.calendarPushedThrough).slice(0, 10)}.</>}
                </span>
                {ranges.length > 500 && (
                    <span className="text-xs text-red-600 dark:text-red-400">
                        Too many separate prices &mdash; Nestiz takes 500 at most. Merge some of them.
                    </span>
                )}
            </div>
        </div>
    )
}
