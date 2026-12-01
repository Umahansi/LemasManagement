import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { OwnerProperty } from '../services/ownerService'
import { useOwnerBookings } from '../hooks/useOwnerBookings'
import { amountLKR, amountUSD, isCancelled, money, nightsOf, shortDate, startOfDayMs } from '../utils/portalFormat'

/** Confirmed bookings by check-in month with their amounts and totals. */
function PortalFinance({ property }: { property: OwnerProperty }) {
    const { bookings, loading, error } = useOwnerBookings(property._id)
    const [month, setMonth] = useState(() => {
        const d = new Date()
        return new Date(d.getFullYear(), d.getMonth(), 1)
    })

    if (loading) return <p className="text-sm text-muted-foreground">Loading…</p>
    if (error) return <p className="text-sm text-destructive">Could not load bookings. Please try again.</p>

    const start = month.getTime()
    const end = new Date(month.getFullYear(), month.getMonth() + 1, 1).getTime()
    const rows = bookings
        .filter((b) => !isCancelled(b) && startOfDayMs(b.checkIn) >= start && startOfDayMs(b.checkIn) < end)
        .sort((a, b) => startOfDayMs(a.checkIn) - startOfDayMs(b.checkIn))
    const roomName = (id?: string) => property.units.find((u) => u._id === id)?.name ?? ''

    const total = {
        nights: rows.reduce((s, b) => s + nightsOf(b), 0),
        lkr: rows.reduce((s, b) => s + amountLKR(b), 0),
        usd: rows.reduce((s, b) => s + amountUSD(b), 0),
        fnb: rows.reduce((s, b) => s + (b.fnbSale ?? 0), 0),
    }
    const shift = (n: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1))

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center rounded-md border border-border bg-card">
                    <button type="button" onClick={() => shift(-1)} aria-label="Previous month" className="flex h-10 w-10 items-center justify-center text-muted-foreground hover:text-foreground">
                        <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="min-w-[9rem] text-center text-sm font-semibold text-foreground">
                        {month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
                    </span>
                    <button type="button" onClick={() => shift(1)} aria-label="Next month" className="flex h-10 w-10 items-center justify-center text-muted-foreground hover:text-foreground">
                        <ChevronRight className="h-4 w-4" />
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                    ['Bookings', String(rows.length)],
                    ['Room-nights', String(total.nights)],
                    ['Revenue (LKR)', money(total.lkr + total.fnb, 'LKR')],
                    ['Revenue (USD)', money(total.usd, 'USD')],
                ].map(([label, value]) => (
                    <div key={label} className="rounded-xl border border-border bg-card p-4 shadow-sm">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
                        <p className="mt-1 text-xl font-bold tabular-nums text-foreground">{value}</p>
                    </div>
                ))}
            </div>

            <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
                <table className="w-full min-w-[560px] text-sm">
                    <thead className="bg-muted/50 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        <tr>
                            <th className="px-4 py-3">Guest</th>
                            <th className="px-4 py-3">Check-in</th>
                            <th className="px-4 py-3 text-right">Nights</th>
                            <th className="px-4 py-3 text-right">LKR</th>
                            <th className="px-4 py-3 text-right">USD</th>
                            <th className="px-4 py-3 text-right">F&amp;B</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                        {rows.length === 0 && (
                            <tr>
                                <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">No bookings checking in this month.</td>
                            </tr>
                        )}
                        {rows.map((b) => (
                            <tr key={b._id}>
                                <td className="px-4 py-3">
                                    <p className="font-medium text-foreground">{b.guestName}</p>
                                    {roomName(b.unitId) && <p className="text-xs text-muted-foreground">{roomName(b.unitId)}</p>}
                                </td>
                                <td className="px-4 py-3 text-foreground">{shortDate(b.checkIn)}</td>
                                <td className="px-4 py-3 text-right tabular-nums">{nightsOf(b)}</td>
                                <td className="px-4 py-3 text-right tabular-nums">{amountLKR(b) ? amountLKR(b).toLocaleString() : '-'}</td>
                                <td className="px-4 py-3 text-right tabular-nums">{amountUSD(b) ? amountUSD(b).toLocaleString() : '-'}</td>
                                <td className="px-4 py-3 text-right tabular-nums">{b.fnbSale ? b.fnbSale.toLocaleString() : '-'}</td>
                            </tr>
                        ))}
                    </tbody>
                    {rows.length > 0 && (
                        <tfoot className="border-t-2 border-border bg-muted/40 font-semibold text-foreground">
                            <tr>
                                <td className="px-4 py-3" colSpan={2}>Total</td>
                                <td className="px-4 py-3 text-right tabular-nums">{total.nights}</td>
                                <td className="px-4 py-3 text-right tabular-nums">{total.lkr.toLocaleString()}</td>
                                <td className="px-4 py-3 text-right tabular-nums">{total.usd.toLocaleString()}</td>
                                <td className="px-4 py-3 text-right tabular-nums">{total.fnb.toLocaleString()}</td>
                            </tr>
                        </tfoot>
                    )}
                </table>
            </div>
            <p className="text-xs text-muted-foreground">Counted by check-in date. Cancelled bookings are left out.</p>
        </div>
    )
}

export default PortalFinance
