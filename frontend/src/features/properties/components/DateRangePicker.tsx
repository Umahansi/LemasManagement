import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import {
    addDays, daysInMonth, iso, MONTHS_LONG, MONTHS_SHORT, RANGE_CAP, startOfDay, startOfMonth,
} from './ratesListDays'

// Pick the stretch of dates the grid shows. Two months, click the first night
// then the last - the same gesture as the extranets, and the only one that
// works on a phone, where dragging fights the page scroll.

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const label = (d: Date) => `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`

type Props = {
    from: Date
    to: Date
    onChange: (from: Date, to: Date) => void
}

export default function DateRangePicker({ from, to, onChange }: Props) {
    const [open, setOpen] = useState(false)
    const [month, setMonth] = useState(() => startOfMonth(from))
    // Set once the first night is picked and the second is still to come.
    const [pending, setPending] = useState<Date | null>(null)
    const [hover, setHover] = useState<Date | null>(null)
    const box = useRef<HTMLDivElement>(null)

    useEffect(() => {
        if (!open) return
        const away = (e: MouseEvent) => {
            if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
        }
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
        document.addEventListener('mousedown', away)
        document.addEventListener('keydown', esc)
        return () => {
            document.removeEventListener('mousedown', away)
            document.removeEventListener('keydown', esc)
        }
    }, [open])

    // While picking, the range follows the pointer so the stretch is visible
    // before it is committed.
    const [lo, hi] = useMemo(() => {
        const a = pending ?? from
        const b = pending ? (hover ?? pending) : to
        return b < a ? [b, a] : [a, b]
    }, [pending, hover, from, to])

    const tooLong = pending !== null
        && Math.round((hi.getTime() - lo.getTime()) / 86_400_000) + 1 > RANGE_CAP

    const choose = (day: Date) => {
        if (!pending) { setPending(day); setHover(day); return }
        let a = pending
        let b = day
        if (b < a) { const swap = a; a = b; b = swap }
        setPending(null)
        setHover(null)
        setOpen(false)
        onChange(a, b)
    }

    return (
        <div className="relative" ref={box}>
            <button
                type="button"
                onClick={() => {
                    // Reopening shows where the current range is, not wherever
                    // the user last browsed to.
                    if (!open) { setMonth(startOfMonth(from)); setPending(null); setHover(null) }
                    setOpen((o) => !o)
                }}
                aria-expanded={open}
                className="flex h-9 min-w-[13rem] items-center gap-2 rounded-md border border-input bg-card px-3 text-sm text-foreground hover:bg-muted"
            >
                <CalendarDays className="h-4 w-4 text-muted-foreground" />
                {label(from)} &ndash; {label(to)}
            </button>

            {open && (
                <div className="absolute left-0 top-10 z-50 rounded-xl border border-border bg-card p-3 shadow-lg">
                    <div className="mb-2 flex items-center justify-between gap-4">
                        <button
                            type="button" aria-label="Previous month"
                            onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))}
                            className="rounded-md border border-input bg-card p-1 text-foreground hover:bg-muted"
                        >
                            <ChevronLeft className="h-4 w-4" />
                        </button>
                        <span className="text-xs text-muted-foreground">
                            {pending ? 'Now pick the last night' : 'Pick the first night'}
                        </span>
                        <button
                            type="button" aria-label="Next month"
                            onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))}
                            className="rounded-md border border-input bg-card p-1 text-foreground hover:bg-muted"
                        >
                            <ChevronRight className="h-4 w-4" />
                        </button>
                    </div>

                    <div className="flex gap-4">
                        {[0, 1].map((offset) => {
                            const shown = new Date(month.getFullYear(), month.getMonth() + offset, 1)
                            const blanks = (shown.getDay() + 6) % 7      // Monday-first
                            return (
                                <div key={offset} className={offset === 1 ? 'hidden sm:block' : undefined}>
                                    <p className="mb-1 text-center text-xs font-semibold text-foreground">
                                        {MONTHS_LONG[shown.getMonth()]} {shown.getFullYear()}
                                    </p>
                                    <div className="grid gap-0.5" style={{ gridTemplateColumns: 'repeat(7, 2rem)' }}>
                                        {WEEKDAYS.map((w) => (
                                            <div key={w} className="pb-1 text-center text-[10px] font-semibold uppercase text-muted-foreground">
                                                {w.slice(0, 1)}
                                            </div>
                                        ))}
                                        {Array.from({ length: blanks }, (_, i) => <div key={`b${i}`} className="h-8" />)}
                                        {Array.from({ length: daysInMonth(shown) }, (_, i) => {
                                            const day = startOfDay(new Date(shown.getFullYear(), shown.getMonth(), i + 1))
                                            const inRange = day >= lo && day <= hi
                                            const edge = iso(day) === iso(lo) || iso(day) === iso(hi)
                                            return (
                                                <button
                                                    key={iso(day)} type="button"
                                                    onClick={() => choose(day)}
                                                    onMouseEnter={() => pending && setHover(day)}
                                                    className={[
                                                        'h-8 rounded text-xs transition-colors',
                                                        edge
                                                            ? 'bg-primary font-semibold text-primary-foreground'
                                                            : inRange
                                                                ? 'bg-primary/15 text-foreground'
                                                                : 'text-foreground hover:bg-muted',
                                                    ].join(' ')}
                                                >
                                                    {i + 1}
                                                </button>
                                            )
                                        })}
                                    </div>
                                </div>
                            )
                        })}
                    </div>

                    {/* Every day is a column, so a year-long pick would lay out
                        365 of them. Say so while it can still be changed. */}
                    {tooLong && (
                        <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                            Only the first {RANGE_CAP} days will be shown.
                        </p>
                    )}

                    <div className="mt-2 flex flex-wrap gap-1.5 border-t border-border pt-2">
                        {[
                            { label: '7 days', days: 7 },
                            { label: '14 days', days: 14 },
                            { label: '30 days', days: 30 },
                            { label: '90 days', days: 90 },
                        ].map((preset) => (
                            <button
                                key={preset.days} type="button"
                                onClick={() => {
                                    const a = startOfDay(new Date())
                                    setPending(null); setOpen(false)
                                    onChange(a, addDays(a, preset.days - 1))
                                }}
                                className="rounded-md border border-input bg-card px-2 py-1 text-xs text-foreground hover:bg-muted"
                            >
                                {preset.label}
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </div>
    )
}
