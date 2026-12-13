import { useEffect, useRef, useState } from 'react'
import { Loader2, Upload, X } from 'lucide-react'
import { prettyDay } from './nestizRateDays'

// What to do with the nights just picked, floating over the grid beside them.
//
// Anchored inside the scrolling grid rather than fixed to the window, so it
// travels with the dates it belongs to: scroll the grid and the card stays
// over its own cells instead of pointing at someone else's.

export const POPOVER_WIDTH = 440

type Props = {
    nights: string[]
    /** The price these nights already carry, or null when they disagree. */
    current: number | null
    busy: boolean
    dirty: boolean
    /** Pixels from the left edge of the day columns. */
    left: number
    onApply: (rate: number, minStay: number | null) => void
    onReset: () => void
    onClose: () => void
    onSave: () => void
}

export default function RatesEditPopover({
    nights, current, busy, dirty, left, onApply, onReset, onClose, onSave,
}: Props) {
    const [rate, setRate] = useState('')
    const [minStay, setMinStay] = useState('')
    const [problem, setProblem] = useState<string | null>(null)
    const first = useRef<HTMLInputElement>(null)

    // Focused without scrolling: letting the browser bring the card into view
    // moves the grid, and a drag still in progress loses its row.
    useEffect(() => { first.current?.focus({ preventScroll: true }) }, [])

    useEffect(() => {
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
        document.addEventListener('keydown', esc)
        return () => document.removeEventListener('keydown', esc)
    }, [onClose])

    const apply = () => {
        const wanted = rate.trim() === '' ? current : Number(rate)
        if (wanted == null || !Number.isFinite(wanted) || wanted <= 0) {
            setProblem('Enter a price above zero for these nights')
            return
        }
        const ms = minStay.trim() === '' ? null : Number(minStay)
        if (ms !== null && (!Number.isInteger(ms) || ms < 1 || ms > 90)) {
            setProblem('The minimum stay must be a whole number of nights, 1 to 90')
            return
        }
        setProblem(null)
        setRate('')
        setMinStay('')
        onApply(wanted, ms)
    }

    const from = nights[0]
    const to = nights[nights.length - 1]

    return (
        <div
            // The grid below listens for pointer moves to extend a drag; without
            // this, dragging over the card would repaint the selection under it.
            onPointerDown={(e) => e.stopPropagation()}
            onPointerEnter={(e) => e.stopPropagation()}
            style={{ left, width: POPOVER_WIDTH }}
            className="absolute top-full z-40 mt-1 rounded-xl border border-border bg-card p-3 shadow-xl"
        >
            <div className="mb-3 flex items-start justify-between gap-2">
                <div>
                    <p className="text-sm font-semibold text-foreground">
                        {nights.length} night{nights.length === 1 ? '' : 's'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                        {prettyDay(from ?? '')}
                        {nights.length > 1 && <> &ndash; {prettyDay(to ?? '')}</>}
                    </p>
                </div>
                <button
                    type="button" onClick={onClose} aria-label="Close"
                    className="rounded p-1 text-muted-foreground hover:bg-muted"
                >
                    <X className="h-4 w-4" />
                </button>
            </div>

            <div className="flex flex-wrap items-end gap-2">
                <label className="text-xs text-muted-foreground">
                    Price these nights
                    <span className="mt-0.5 flex items-center gap-1.5">
                        <span className="text-sm text-muted-foreground">US$</span>
                        <input
                            ref={first}
                            value={rate} onChange={(e) => setRate(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); apply() } }}
                            inputMode="decimal"
                            placeholder={current == null ? 'mixed' : String(current)}
                            className="h-9 w-24 rounded-md border border-input bg-card px-2 text-sm font-medium text-foreground"
                        />
                    </span>
                </label>
                <label className="text-xs text-muted-foreground">
                    Min nights
                    <input
                        value={minStay} onChange={(e) => setMinStay(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); apply() } }}
                        inputMode="numeric" placeholder="any"
                        className="mt-0.5 block h-9 w-20 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                    />
                </label>
                <button
                    type="button" onClick={apply}
                    className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90"
                >
                    Apply
                </button>
                <button
                    type="button" onClick={onReset}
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
