import { useEffect, useMemo, useRef, useState } from 'react'
import { DoorClosed, DoorOpen, Loader2, Upload, X } from 'lucide-react'
import { prettyDay } from './nestizRateDays'

// What to do with the nights just picked, floating over the grid beside them.
//
// Anchored inside the scrolling grid rather than fixed to the window, so it
// travels with the dates it belongs to: scroll the grid and the card stays
// over its own cells instead of pointing at someone else's.
//
// The shape follows Booking.com's own bulk forms - Open/close rooms, Copy
// rates to future dates - which all ask the same three things in the same
// order: which dates, which days of the week, what to change them to.

export const POPOVER_WIDTH = 460

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
/** Monday-first position for a JS day number, which starts at Sunday. */
const slot = (jsDay: number) => (jsDay + 6) % 7

type Props = {
    /** Every night in the picked span, in order. */
    nights: string[]
    /** The price these nights already carry, or null when they disagree. */
    current: number | null
    /** Whether they are shut, or null when they disagree. */
    currentClosed: boolean | null
    busy: boolean
    dirty: boolean
    /** Pixels from the left edge of the day columns. */
    left: number
    /** First and last night the grid is showing; the box cannot leave them. */
    min: string
    max: string
    onRange: (from: string, to: string) => void
    onApply: (rate: number, nights: string[]) => void
    onAvailability: (closed: boolean, nights: string[]) => void
    onReset: (nights: string[]) => void
    onClose: () => void
    onSave: () => void
}

export default function RatesEditPopover({
    nights, current, currentClosed, busy, dirty, left, min, max,
    onRange, onApply, onAvailability, onReset, onClose, onSave,
}: Props) {
    const [rate, setRate] = useState('')
    const [weekdays, setWeekdays] = useState<boolean[]>(() => Array(7).fill(true))
    const [problem, setProblem] = useState<string | null>(null)
    const price = useRef<HTMLInputElement>(null)

    // Focused without scrolling: letting the browser bring the card into view
    // moves the grid, and a drag still in progress loses its row.
    useEffect(() => { price.current?.focus({ preventScroll: true }) }, [])

    useEffect(() => {
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
        document.addEventListener('keydown', esc)
        return () => document.removeEventListener('keydown', esc)
    }, [onClose])

    const from = nights[0] ?? ''
    const to = nights[nights.length - 1] ?? ''

    // Only the nights whose weekday is still ticked. Unticking Sat and Sun
    // over a month prices the weekdays and leaves the weekends alone.
    const chosen = useMemo(
        () => nights.filter((d) => weekdays[slot(new Date(`${d}T00:00:00`).getDay())]),
        [nights, weekdays]
    )
    const everyDay = weekdays.every(Boolean)

    const apply = () => {
        if (chosen.length === 0) { setProblem('No nights are selected - tick a day of the week'); return }
        const wanted = rate.trim() === '' ? current : Number(rate)
        if (wanted == null || !Number.isFinite(wanted) || wanted <= 0) {
            setProblem('Enter a price above zero for these nights')
            return
        }
        setProblem(null)
        setRate('')
        onApply(wanted, chosen)
    }

    return (
        <div
            // The grid below listens for pointer moves to extend a drag; without
            // this, dragging over the card would repaint the selection under it.
            onPointerDown={(e) => e.stopPropagation()}
            onPointerEnter={(e) => e.stopPropagation()}
            style={{ left, width: POPOVER_WIDTH }}
            className="absolute top-full z-40 mt-1 rounded-xl border border-border bg-card p-4 shadow-xl"
        >
            <div className="mb-3 flex items-start justify-between gap-2">
                <div>
                    <p className="text-sm font-semibold text-foreground">
                        {chosen.length} night{chosen.length === 1 ? '' : 's'}
                        {!everyDay && nights.length !== chosen.length && (
                            <span className="font-normal text-muted-foreground"> of {nights.length}</span>
                        )}
                    </p>
                    <p className="text-xs text-muted-foreground">
                        {prettyDay(from)}
                        {nights.length > 1 && <> &ndash; {prettyDay(to)}</>}
                    </p>
                </div>
                <button
                    type="button" onClick={onClose} aria-label="Close"
                    className="rounded p-1 text-muted-foreground hover:bg-muted"
                >
                    <X className="h-4 w-4" />
                </button>
            </div>

            {/* ---- which dates ---- */}
            <div className="flex items-end gap-2">
                <label className="flex-1 text-xs text-muted-foreground">
                    From
                    <input
                        type="date" value={from} min={min} max={max}
                        onChange={(e) => e.target.value && onRange(e.target.value, to)}
                        className="mt-0.5 block h-9 w-full rounded-md border border-input bg-card px-2 text-sm text-foreground"
                    />
                </label>
                <label className="flex-1 text-xs text-muted-foreground">
                    To
                    <input
                        type="date" value={to} min={min} max={max}
                        onChange={(e) => e.target.value && onRange(from, e.target.value)}
                        className="mt-0.5 block h-9 w-full rounded-md border border-input bg-card px-2 text-sm text-foreground"
                    />
                </label>
            </div>

            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                {WEEKDAY_LABELS.map((label, i) => (
                    <label key={label} className="flex items-center gap-1 text-xs text-foreground">
                        <input
                            type="checkbox" checked={weekdays[i] ?? true}
                            onChange={(e) => setWeekdays((w) => w.map((on, j) => (j === i ? e.target.checked : on)))}
                            className="h-3.5 w-3.5 rounded border-input"
                        />
                        {label}
                    </label>
                ))}
            </div>

            {/* ---- open or shut ----
                Booking's panel puts this above the price, and acts on the
                radio rather than waiting for a submit, so the grid answers
                straight away. It is deliberately not folded into Apply: a
                price change should not quietly reopen nights someone shut. */}
            <div className="mt-3 flex items-center gap-4 border-t border-border pt-3">
                <span className="text-xs text-muted-foreground">Availability</span>
                {([
                    [false, 'Open', DoorOpen],
                    [true, 'Close', DoorClosed],
                ] as const).map(([shut, label, Icon]) => (
                    <label key={label} className="flex items-center gap-1.5 text-sm text-foreground">
                        <input
                            type="radio" name="availability"
                            checked={currentClosed === shut}
                            onChange={() => {
                                if (chosen.length === 0) { setProblem('No nights are selected - tick a day of the week'); return }
                                setProblem(null)
                                onAvailability(shut, chosen)
                            }}
                            className="h-3.5 w-3.5"
                        />
                        <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                        {label}
                    </label>
                ))}
                {currentClosed === null && (
                    <span className="text-xs text-muted-foreground">mixed</span>
                )}
            </div>

            {/* ---- what they cost ---- */}
            <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-border pt-3">
                <label className="text-xs text-muted-foreground">
                    Price these nights
                    <span className="mt-0.5 flex items-center gap-1.5">
                        <span className="text-sm text-muted-foreground">US$</span>
                        <input
                            ref={price}
                            value={rate} onChange={(e) => setRate(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); apply() } }}
                            inputMode="decimal"
                            placeholder={current == null ? 'mixed' : String(current)}
                            className="h-9 w-24 rounded-md border border-input bg-card px-2 text-sm font-medium text-foreground"
                        />
                    </span>
                </label>
                <button
                    type="button" onClick={apply}
                    className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90"
                >
                    Apply
                </button>
                <button
                    type="button" onClick={() => onReset(chosen)}
                    title="Drop the dated price so these nights fall back to the standard rate"
                    className="h-9 rounded-md border border-input bg-card px-3 text-sm font-medium text-foreground hover:bg-muted"
                >
                    Back to standard
                </button>
            </div>

            {problem && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{problem}</p>}

            {/* Applying only changes the grid. This is the only thing that
                reaches a platform, so it stays separate and stays visible. */}
            <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3">
                <span className="text-xs text-muted-foreground">
                    {dirty ? 'Not sent yet' : 'Nothing to send'}
                </span>
                <button
                    type="button" onClick={onSave} disabled={busy || !dirty}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    {dirty ? 'Save and send to the platforms' : 'Saved'}
                </button>
            </div>
        </div>
    )
}
