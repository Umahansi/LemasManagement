import { useEffect, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react'
import {
    addDays, daysInMonth, iso, MONTHS_LONG, MONTHS_SHORT, startOfDay, startOfMonth,
} from '../../properties/components/ratesListDays'
import type { DateFilter, DateFilterKind } from '../hooks/useBookingsList'

// Filter the bookings list by a stretch of days: when the reservation was
// made, or when the guest stays. Two months side by side; click the first
// day, then the last. Nothing applies until Apply, so browsing is free.

const TABS: { kind: DateFilterKind; label: string }[] = [
    { kind: 'booking', label: 'Booking dates' },
    { kind: 'stay', label: 'Stay dates' },
]
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']

const parse = (s: string) => {
    const [y, m, d] = s.split('-').map(Number)
    return new Date(y!, m! - 1, d!)
}
const short = (s: string) => {
    const d = parse(s)
    return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`
}

type Props = {
    value: DateFilter | null
    onChange: (value: DateFilter | null) => void
}

export default function BookingsDateFilter({ value, onChange }: Props) {
    const [open, setOpen] = useState(false)
    const [kind, setKind] = useState<DateFilterKind>(value?.kind ?? 'booking')
    const [from, setFrom] = useState<string | null>(value?.from ?? null)
    const [to, setTo] = useState<string | null>(value?.to ?? null)
    const [hover, setHover] = useState<string | null>(null)
    const [month, setMonth] = useState(() => startOfMonth(value ? parse(value.from) : new Date()))
    const box = useRef<HTMLDivElement>(null)

    // Opening starts from what is applied, not from an abandoned pick.
    const openPicker = () => {
        setKind(value?.kind ?? 'booking')
        setFrom(value?.from ?? null)
        setTo(value?.to ?? null)
        setHover(null)
        setMonth(startOfMonth(value ? parse(value.from) : new Date()))
        setOpen(true)
    }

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

    // First click starts a range, second ends it; a third starts over.
    const choose = (day: string) => {
        if (!from || to) { setFrom(day); setTo(null); return }
        if (day < from) { setTo(from); setFrom(day) } else setTo(day)
    }

    // While the end is still to be picked, the range follows the pointer.
    const lo = from
    const hi = from && !to ? (hover ?? from) : to
    const [a, z] = lo && hi && hi < lo ? [hi, lo] : [lo, hi]

    const apply = () => {
        if (!from) { onChange(null); setOpen(false); return }
        onChange({ kind, from, to: to ?? from })
        setOpen(false)
    }

    const today = iso(startOfDay(new Date()))
    const activeLabel = value
        ? `${value.kind === 'booking' ? 'Booked' : 'Staying'} ${value.from === value.to ? short(value.from) : `${short(value.from)} – ${short(value.to)}`}`
        : 'Dates'

    return (
        <div className="relative" ref={box}>
            <div className={`flex h-10 items-center rounded-md border bg-card text-sm ${value ? 'border-primary/60' : 'border-border'}`}>
                <button
                    type="button"
                    onClick={() => (open ? setOpen(false) : openPicker())}
                    aria-expanded={open}
                    aria-haspopup="dialog"
                    className="flex h-full items-center gap-2 whitespace-nowrap px-3 text-foreground"
                >
                    <CalendarDays className="h-4 w-4 text-muted-foreground" />
                    <span className={value ? 'font-medium' : ''}>{activeLabel}</span>
                </button>
                {value && (
                    <button
                        type="button"
                        onClick={() => onChange(null)}
                        aria-label="Clear date filter"
                        className="mr-2 text-muted-foreground hover:text-foreground"
                    >
                        <X className="h-4 w-4" />
                    </button>
                )}
            </div>

            {open && (
                <div
                    role="dialog"
                    aria-label="Filter by dates"
                    className="absolute left-0 top-12 z-50 w-max max-w-[calc(100vw-1.5rem)] rounded-xl border border-border bg-card p-4 shadow-lg"
                >
                    <div role="tablist" className="mb-3 flex border-b border-border">
                        {TABS.map((t) => (
                            <button
                                key={t.kind}
                                type="button"
                                role="tab"
                                aria-selected={kind === t.kind}
                                onClick={() => setKind(t.kind)}
                                className={`-mb-px flex-1 border-b-2 px-4 pb-2 text-sm font-medium transition-colors ${
                                    kind === t.kind
                                        ? 'border-primary text-primary'
                                        : 'border-transparent text-muted-foreground hover:text-foreground'
                                }`}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>

                    <div className="flex gap-5">
                        {[0, 1].map((offset) => {
                            const shown = new Date(month.getFullYear(), month.getMonth() + offset, 1)
                            const blanks = shown.getDay()   // Sunday-first
                            return (
                                <div key={offset} className={offset === 1 ? 'hidden sm:block' : undefined}>
                                    <div className="mb-2 flex h-8 items-center justify-between">
                                        {offset === 0 ? (
                                            <button
                                                type="button" aria-label="Previous month"
                                                onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))}
                                                className="rounded-md p-1 text-primary hover:bg-muted"
                                            >
                                                <ChevronLeft className="h-5 w-5" />
                                            </button>
                                        ) : <span className="w-7" />}
                                        <p className="text-sm font-semibold text-foreground">
                                            {MONTHS_LONG[shown.getMonth()]} {shown.getFullYear()}
                                        </p>
                                        {/* On a phone only one month shows, so it carries both arrows. */}
                                        <button
                                            type="button" aria-label="Next month"
                                            onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))}
                                            className={`rounded-md p-1 text-primary hover:bg-muted ${offset === 0 ? 'sm:invisible' : ''}`}
                                        >
                                            <ChevronRight className="h-5 w-5" />
                                        </button>
                                    </div>
                                    <div className="grid" style={{ gridTemplateColumns: 'repeat(7, 2.25rem)' }}>
                                        {WEEKDAYS.map((w) => (
                                            <div key={w} className="pb-1 text-center text-xs font-semibold text-muted-foreground">{w}</div>
                                        ))}
                                        {Array.from({ length: blanks }, (_, i) => <div key={`b${i}`} className="h-9" />)}
                                        {Array.from({ length: daysInMonth(shown) }, (_, i) => {
                                            const day = iso(new Date(shown.getFullYear(), shown.getMonth(), i + 1))
                                            const inRange = a !== null && z !== null && day >= a && day <= z
                                            const edge = day === a || day === z
                                            return (
                                                <button
                                                    key={day}
                                                    type="button"
                                                    onClick={() => choose(day)}
                                                    onMouseEnter={() => from && !to && setHover(day)}
                                                    aria-pressed={edge}
                                                    className={[
                                                        'relative h-9 text-sm tabular-nums transition-colors',
                                                        edge
                                                            ? 'rounded-md bg-primary font-semibold text-primary-foreground'
                                                            : inRange
                                                              ? 'bg-primary/10 text-foreground'
                                                              : 'rounded-md text-foreground hover:bg-muted',
                                                    ].join(' ')}
                                                >
                                                    {i + 1}
                                                    {day === today && !edge && (
                                                        <span className="absolute bottom-1 left-1/2 h-0.5 w-3 -translate-x-1/2 rounded bg-primary" aria-hidden />
                                                    )}
                                                </button>
                                            )
                                        })}
                                    </div>
                                </div>
                            )
                        })}
                    </div>

                    <p className="mt-2 h-4 text-xs text-muted-foreground">
                        {!from
                            ? kind === 'booking' ? 'Pick the first day reservations were made' : 'Pick the first night of the stay'
                            : !to ? 'Now pick the last day (or Apply for one day)' : null}
                    </p>

                    <div className="mt-3 flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => { setFrom(today); setTo(today); setMonth(startOfMonth(new Date())) }}
                            className="h-9 rounded-full border border-border px-4 text-sm font-medium text-primary hover:bg-muted"
                        >
                            Today
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                const end = startOfDay(new Date())
                                setFrom(iso(addDays(end, -6))); setTo(iso(end))
                                setMonth(startOfMonth(addDays(end, -6)))
                            }}
                            className="h-9 rounded-full border border-border px-4 text-sm font-medium text-primary hover:bg-muted"
                        >
                            Last 7 days
                        </button>
                        <div className="ml-auto flex gap-2">
                            <button
                                type="button"
                                onClick={() => setOpen(false)}
                                className="h-9 rounded-full border border-border px-4 text-sm font-medium text-foreground hover:bg-muted"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={apply}
                                className="h-9 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                            >
                                Apply
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
