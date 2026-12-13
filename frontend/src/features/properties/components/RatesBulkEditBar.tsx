import { useState } from 'react'
import { Loader2, Upload, X } from 'lucide-react'
import { prettyDay } from './nestizRateDays'

// What to do with the nights just picked.
//
// A bar along the bottom rather than a panel beside the grid: the grid is
// wider than the screen and scrolls sideways, so anything beside it is as
// likely to be off-screen as the cells themselves.

type Props = {
    nights: string[]
    /** The price these nights already carry, or null when they disagree. */
    current: number | null
    busy: boolean
    dirty: boolean
    onApply: (rate: number | null, minStay: number | null | undefined) => void
    onReset: () => void
    onClear: () => void
    onSave: () => void
}

export default function RatesBulkEditBar({
    nights, current, busy, dirty, onApply, onReset, onClear, onSave,
}: Props) {
    const [rate, setRate] = useState('')
    const [minStay, setMinStay] = useState('')
    const [problem, setProblem] = useState<string | null>(null)

    const first = nights[0]
    const last = nights[nights.length - 1]

    const apply = () => {
        const wanted = rate.trim() === '' ? current : Number(rate)
        if (wanted == null || !Number.isFinite(wanted) || wanted <= 0) {
            setProblem('Enter a price above zero for these nights')
            return
        }
        const ms = minStay.trim() === '' ? undefined : Number(minStay)
        if (ms !== undefined && (!Number.isInteger(ms) || ms < 1 || ms > 90)) {
            setProblem('The minimum stay must be a whole number of nights, 1 to 90')
            return
        }
        setProblem(null)
        setRate('')
        setMinStay('')
        onApply(wanted, ms)
    }

    return (
        <div className="sticky bottom-0 z-30 border-t border-border bg-card/95 px-4 py-3 backdrop-blur sm:px-6">
            <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-[10rem]">
                    <p className="text-sm font-semibold text-foreground">
                        {nights.length} night{nights.length === 1 ? '' : 's'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                        {prettyDay(first ?? '')}
                        {nights.length > 1 && <> &ndash; {prettyDay(last ?? '')}</>}
                    </p>
                </div>

                <label className="text-xs text-muted-foreground">
                    Price these nights
                    <span className="mt-0.5 flex items-center gap-1.5">
                        <span className="text-sm text-muted-foreground">US$</span>
                        <input
                            value={rate} onChange={(e) => setRate(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); apply() } }}
                            inputMode="decimal" autoFocus
                            placeholder={current == null ? 'mixed' : String(current)}
                            className="h-9 w-28 rounded-md border border-input bg-card px-2 text-sm font-medium text-foreground"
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

                <div className="ml-auto flex items-center gap-3">
                    {/* Applying changes the grid; only this sends it on. */}
                    <button
                        type="button" onClick={onSave} disabled={busy || !dirty}
                        className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                    >
                        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                        {dirty ? 'Save and send to the platforms' : 'Saved'}
                    </button>
                    <button
                        type="button" onClick={onClear} aria-label="Clear the selection"
                        className="rounded p-1 text-muted-foreground hover:bg-muted"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>
            </div>
            {problem && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{problem}</p>}
        </div>
    )
}
