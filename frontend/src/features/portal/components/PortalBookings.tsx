import { useState } from 'react'
import { Search } from 'lucide-react'
import type { OwnerProperty } from '../services/ownerService'
import { useOwnerBookings } from '../hooks/useOwnerBookings'
import { amountLKR, amountUSD, isCancelled, longDate, money, nightsOf, shortDate, sourceLabel, startOfDayMs } from '../utils/portalFormat'

type Filter = 'upcoming' | 'past' | 'all'

function PortalBookings({ property, showMoney }: { property: OwnerProperty; showMoney: boolean }) {
    const { bookings, loading, error } = useOwnerBookings(property._id)
    const [filter, setFilter] = useState<Filter>('upcoming')
    const [search, setSearch] = useState('')

    if (loading) return <p className="text-sm text-muted-foreground">Loading bookings…</p>
    if (error) return <p className="text-sm text-destructive">Could not load bookings. Please try again.</p>

    const today = startOfDayMs(new Date())
    const roomName = (id?: string) => property.units.find((u) => u._id === id)?.name ?? ''
    const term = search.trim().toLowerCase()
    const rows = bookings
        .filter((b) => (filter === 'upcoming' ? startOfDayMs(b.checkOut) >= today : filter === 'past' ? startOfDayMs(b.checkOut) < today : true))
        .filter((b) => !term || b.guestName.toLowerCase().includes(term) || roomName(b.unitId).toLowerCase().includes(term))
        .sort((a, b) => (filter === 'past' ? -1 : 1) * (startOfDayMs(a.checkIn) - startOfDayMs(b.checkIn)))

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
                <div role="tablist" className="flex rounded-md bg-muted p-1">
                    {(['upcoming', 'past', 'all'] as Filter[]).map((f) => (
                        <button
                            key={f}
                            type="button"
                            role="tab"
                            aria-selected={filter === f}
                            onClick={() => setFilter(f)}
                            className={`h-8 rounded px-3 text-sm font-medium capitalize ${filter === f ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                        >
                            {f}
                        </button>
                    ))}
                </div>
                <div className="relative min-w-0 flex-1 sm:max-w-xs">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search guest or room"
                        className="h-10 w-full rounded-md border border-border bg-card pl-9 pr-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring/20"
                    />
                </div>
                <span className="text-sm text-muted-foreground">{rows.length} {rows.length === 1 ? 'booking' : 'bookings'}</span>
            </div>

            {rows.length === 0 ? (
                <p className="rounded-xl border border-border bg-card px-4 py-8 text-center text-sm text-muted-foreground">No bookings to show.</p>
            ) : (
                <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-sm">
                    {rows.map((b) => {
                        const lkr = amountLKR(b)
                        const usd = amountUSD(b)
                        return (
                            <li key={b._id} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-3">
                                <div className="min-w-0 flex-1">
                                    <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
                                        <span className="truncate">{b.guestName}</span>
                                        {isCancelled(b) && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700 dark:bg-red-500/10 dark:text-red-300">Cancelled</span>}
                                    </p>
                                    <p className="text-sm text-foreground">{shortDate(b.checkIn)} – {longDate(b.checkOut)}</p>
                                    <p className="text-xs text-muted-foreground">
                                        {nightsOf(b)} {nightsOf(b) === 1 ? 'night' : 'nights'}
                                        {roomName(b.unitId) && ` · ${roomName(b.unitId)}`}
                                        {b.guests ? ` · ${b.guests} guests` : ''} · {sourceLabel(b.source)}
                                    </p>
                                </div>
                                {showMoney && (lkr > 0 || usd > 0) && (
                                    <div className="text-right text-sm font-semibold tabular-nums text-foreground">
                                        {lkr > 0 && <p>{money(lkr, 'LKR')}</p>}
                                        {usd > 0 && <p className="text-xs text-muted-foreground">{money(usd, 'USD')}</p>}
                                    </div>
                                )}
                            </li>
                        )
                    })}
                </ul>
            )}
        </div>
    )
}

export default PortalBookings
