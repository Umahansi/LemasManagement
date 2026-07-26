import { useEffect, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import {
    addMonths,
    eachDayOfInterval,
    endOfMonth,
    endOfWeek,
    format,
    isAfter,
    isBefore,
    isSameDay,
    parseISO,
    startOfDay,
    startOfMonth,
    startOfWeek,
} from 'date-fns'

type DateRangeCalendarProps = {
    checkIn: string
    checkOut: string
    onChange: (checkIn: string, checkOut: string) => void
}

const toValue = (d: Date) => format(d, 'yyyy-MM-dd')

function MonthGrid({
    month,
    today,
    start,
    end,
    onPick,
}: {
    month: Date
    today: Date
    start: Date | null
    end: Date | null
    onPick: (d: Date) => void
}) {
    const monthStart = startOfMonth(month)
    const monthEnd = endOfMonth(month)
    const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 })
    const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 })
    const days = eachDayOfInterval({ start: gridStart, end: gridEnd })

    return (
        <div className="w-full min-w-[248px]">
            <p className="text-center text-sm font-semibold text-foreground">{format(month, 'MMMM yyyy')}</p>
            <div className="mt-2 grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-muted-foreground">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                    <span key={d}>{d}</span>
                ))}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1 text-center text-sm">
                {days.map((day) => {
                    const inMonth = day.getMonth() === month.getMonth()
                    const isPast = isBefore(day, today)
                    const isStart = start !== null && isSameDay(day, start)
                    const isEnd = end !== null && isSameDay(day, end)
                    const inRange = start !== null && end !== null && isAfter(day, start) && isBefore(day, end)
                    const disabled = isPast || !inMonth

                    let dayClasses = 'text-foreground hover:bg-muted rounded-full'
                    if (disabled) {
                        dayClasses = 'cursor-not-allowed text-muted-foreground/50'
                    } else if (isStart || isEnd) {
                        dayClasses = 'rounded-full bg-primary text-primary-foreground'
                    } else if (inRange) {
                        dayClasses = 'rounded-md bg-accent text-accent-foreground'
                    }

                    return (
                        <button
                            type="button"
                            key={day.toISOString()}
                            disabled={disabled}
                            onClick={() => onPick(day)}
                            className={['flex aspect-square w-full items-center justify-center', !inMonth ? 'invisible' : '', dayClasses].join(' ')}
                        >
                            {format(day, 'd')}
                        </button>
                    )
                })}
            </div>
        </div>
    )
}

// A compact "Check-in -> Check-out" trigger that opens a booking.com-style
// dual-month range calendar. Click a start day, then a later day to close
// the range (or click before the current start to move it); no guest/room
// count selector, per the property availability checker's scope.
function DateRangeCalendar({ checkIn, checkOut, onChange }: DateRangeCalendarProps) {
    const [open, setOpen] = useState(false)
    const [visibleMonth, setVisibleMonth] = useState(() => startOfMonth(checkIn ? parseISO(checkIn) : new Date()))
    const containerRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setOpen(false)
            }
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [])

    const today = startOfDay(new Date())
    const start = checkIn ? parseISO(checkIn) : null
    const end = checkOut ? parseISO(checkOut) : null

    const handlePick = (day: Date) => {
        if (!start || (start && end)) {
            onChange(toValue(day), '')
            return
        }
        if (isBefore(day, start) || isSameDay(day, start)) {
            onChange(toValue(day), '')
            return
        }
        onChange(toValue(start), toValue(day))
        setOpen(false)
    }

    return (
        <div className="relative" ref={containerRef}>
            <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                className="flex items-center gap-2 rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground shadow-sm hover:border-ring"
            >
                <CalendarDays className="h-4 w-4 text-muted-foreground" />
                <span>{start ? format(start, 'dd/MM/yyyy') : 'Check-in'}</span>
                <span className="text-muted-foreground">&rarr;</span>
                <span>{end ? format(end, 'dd/MM/yyyy') : 'Check-out'}</span>
            </button>

            {open && (
                // Anchoring to the trigger button's right edge (sm: and up)
                // works fine on desktop, but on a narrow phone screen the
                // button can sit anywhere in its (often full-width) card, so
                // a fixed-width popup measured from the button's edge can run
                // off either side of the viewport - e.g. right-0 against a
                // button near the left of a 390px screen pushed this popup
                // ~64px past the left edge, clipping the first weekday column
                // and the "previous month" button entirely. Below sm, it's
                // fixed and centered in the viewport instead of anchored to
                // the button at all, which sidesteps that regardless of
                // where the trigger happens to sit.
                <div className="fixed inset-x-4 top-1/2 z-20 max-h-[80vh] -translate-y-1/2 overflow-y-auto rounded-xl border border-border bg-popover p-4 shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[min(90vw,560px)] sm:translate-y-0">
                    <div className="flex items-center justify-between">
                        <button
                            type="button"
                            onClick={() => setVisibleMonth((m) => addMonths(m, -1))}
                            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
                        >
                            <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            onClick={() => setVisibleMonth((m) => addMonths(m, 1))}
                            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
                        >
                            <ChevronRight className="h-4 w-4" />
                        </button>
                    </div>
                    <div className="mt-1 flex flex-col gap-6 sm:flex-row">
                        <MonthGrid month={visibleMonth} today={today} start={start} end={end} onPick={handlePick} />
                        <MonthGrid month={addMonths(visibleMonth, 1)} today={today} start={start} end={end} onPick={handlePick} />
                    </div>
                </div>
            )}
        </div>
    )
}

export default DateRangeCalendar
