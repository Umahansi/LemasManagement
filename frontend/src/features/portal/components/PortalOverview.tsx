import { ArrowDownToLine, ArrowUpFromLine, BedDouble, Moon, Wallet } from 'lucide-react'
import type { OwnerProperty } from '../services/ownerService'
import { useOwnerBookings } from '../hooks/useOwnerBookings'
import { amountLKR, isCancelled, longDate, money, nightsOf, shortDate, sourceLabel, startOfDayMs } from '../utils/portalFormat'

const DAY = 86_400_000

function Stat({ icon: Icon, label, value, sub }: { icon: typeof Moon; label: string; value: string | number; sub?: string }) {
    return (
        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-secondary text-secondary-foreground">
                    <Icon className="h-4 w-4" />
                </span>
                {label}
            </div>
            <p className="mt-2 text-2xl font-bold tabular-nums text-foreground">{value}</p>
            {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
        </div>
    )
}

function PortalOverview({ property, showMoney }: { property: OwnerProperty; showMoney: boolean }) {
    const { bookings, loading, error } = useOwnerBookings(property._id)
    if (loading) return <p className="text-sm text-muted-foreground">Loading…</p>
    if (error) return <p className="text-sm text-destructive">Could not load bookings. Please try again.</p>

    const active = bookings.filter((b) => !isCancelled(b))
    const today = startOfDayMs(new Date())
    const roomName = (id?: string) => property.units.find((u) => u._id === id)?.name ?? ''

    const arrivals = active.filter((b) => startOfDayMs(b.checkIn) === today)
    const departures = active.filter((b) => startOfDayMs(b.checkOut) === today)
    const inHouse = active.filter((b) => startOfDayMs(b.checkIn) <= today && startOfDayMs(b.checkOut) > today)
    const upcoming = active
        .filter((b) => startOfDayMs(b.checkIn) > today && startOfDayMs(b.checkIn) <= today + 30 * DAY)
        .sort((a, b) => startOfDayMs(a.checkIn) - startOfDayMs(b.checkIn))

    // Room-nights booked this month / rooms × days in month.
    const now = new Date()
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime()
    const daysInMonth = Math.round((monthEnd - monthStart) / DAY)
    const rooms = Math.max(1, property.units.length)
    const bookedNights = active.reduce((sum, b) => {
        const from = Math.max(startOfDayMs(b.checkIn), monthStart)
        const to = Math.min(startOfDayMs(b.checkOut), monthEnd)
        return sum + Math.max(0, Math.round((to - from) / DAY))
    }, 0)
    const occupancy = Math.round((bookedNights / (rooms * daysInMonth)) * 100)
    const monthName = now.toLocaleDateString(undefined, { month: 'long' })
    const monthRevenue = active
        .filter((b) => startOfDayMs(b.checkIn) >= monthStart && startOfDayMs(b.checkIn) < monthEnd)
        .reduce((sum, b) => sum + amountLKR(b), 0)

    return (
        <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat icon={ArrowDownToLine} label="Arrivals today" value={arrivals.length} />
                <Stat icon={ArrowUpFromLine} label="Check-outs today" value={departures.length} />
                <Stat icon={Moon} label="In-house tonight" value={inHouse.length} sub={`${inHouse.reduce((s, b) => s + (b.guests ?? 0), 0)} guests`} />
                <Stat icon={BedDouble} label={`${monthName} occupancy`} value={`${occupancy}%`} sub={`${bookedNights}/${rooms * daysInMonth} room-nights`} />
                {showMoney && <Stat icon={Wallet} label={`${monthName} revenue`} value={money(monthRevenue, 'LKR')} sub="By check-in date" />}
            </div>

            <section className="rounded-xl border border-border bg-card shadow-sm">
                <h2 className="border-b border-border px-4 py-3 text-sm font-semibold text-foreground">Upcoming arrivals · next 30 days</h2>
                {upcoming.length === 0 ? (
                    <p className="px-4 py-6 text-sm text-muted-foreground">No arrivals in the next 30 days.</p>
                ) : (
                    <ul className="divide-y divide-border">
                        {upcoming.map((b) => (
                            <li key={b._id} className="flex items-center gap-3 px-4 py-3">
                                <span className="flex w-12 shrink-0 flex-col items-center rounded-md bg-secondary py-1 text-secondary-foreground">
                                    <span className="text-[10px] font-semibold uppercase">{new Date(b.checkIn).toLocaleDateString(undefined, { month: 'short' })}</span>
                                    <span className="text-lg font-bold leading-none">{new Date(b.checkIn).getDate()}</span>
                                </span>
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-semibold text-foreground">{b.guestName}</p>
                                    <p className="truncate text-xs text-muted-foreground">
                                        {shortDate(b.checkIn)} – {longDate(b.checkOut)} · {nightsOf(b)} {nightsOf(b) === 1 ? 'night' : 'nights'}
                                        {roomName(b.unitId) && ` · ${roomName(b.unitId)}`} · {sourceLabel(b.source)}
                                    </p>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    )
}

export default PortalOverview
