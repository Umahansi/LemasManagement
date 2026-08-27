import { useEffect, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import type { PropertyDetailContext } from '../components/PropertyDetailLayout'
import { getBookings, updateBookingIncome } from '../../bookings/services/bookingService'

type Booking = {
    _id: string
    guestName: string
    checkIn: string
    checkOut: string
    source: string
    currency?: string
    totalPrice?: number
    amountLKR?: number | null
    amountUSD?: number | null
}

type RangeMode = 'month' | 'year' | 'custom'
type AmountField = 'lkr' | 'usd'
type AmountState = { lkr: string; usd: string }

// Shared between the scrollable header/body table and the fixed totals table
// below it - identical <colgroup> widths on both is what keeps their columns
// lined up despite being two separate <table> elements.
const COLUMNS = [
    { key: 'guest', width: '22%' },
    { key: 'checkin', width: '13%' },
    { key: 'checkout', width: '13%' },
    { key: 'nights', width: '8%' },
    { key: 'source', width: '12%' },
    { key: 'usd', width: '16%' },
    { key: 'lkr', width: '16%' },
]

const ColGroup = () => (
    <colgroup>
        {COLUMNS.map((c) => (
            <col key={c.key} style={{ width: c.width }} />
        ))}
    </colgroup>
)

const toDateInputValue = (d: Date) => {
    const year = d.getFullYear()
    const month = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
}

const nightsFor = (b: Booking) => {
    const ms = new Date(b.checkOut).getTime() - new Date(b.checkIn).getTime()
    return Math.max(0, Math.round(ms / (24 * 60 * 60 * 1000)))
}

const now = new Date()
const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`

function PropertyIncomePage() {
    const { property } = useOutletContext<PropertyDetailContext>()
    const [bookings, setBookings] = useState<Booking[]>([])
    const [loading, setLoading] = useState(true)

    // The actually-displayed/edited amounts, keyed by booking id - source of
    // truth for both the inputs and the totals once loaded, so typing in a
    // field recalculates the total instantly without waiting on a save
    // round-trip.
    const [amounts, setAmounts] = useState<Record<string, AmountState>>({})

    const [mode, setMode] = useState<RangeMode>('month')
    const [selectedMonth, setSelectedMonth] = useState(defaultMonth)
    const [selectedYear, setSelectedYear] = useState(now.getFullYear())
    const [rangeStart, setRangeStart] = useState(toDateInputValue(new Date(now.getFullYear(), now.getMonth(), 1)))
    const [rangeEnd, setRangeEnd] = useState(toDateInputValue(new Date(now.getFullYear(), now.getMonth() + 1, 0)))

    useEffect(() => {
        if (!property?._id) return
        setLoading(true)
        getBookings(property._id).then((data: Booking[]) => {
            setBookings(data)
            const initial: Record<string, AmountState> = {}
            for (const b of data) {
                // Falls back to the booking's own totalPrice/currency only
                // when amountLKR/amountUSD have never been explicitly set -
                // keeps existing manual bookings showing their known price
                // instead of appearing blank just because this is a new field.
                const lkrDefault = b.amountLKR ?? (b.currency !== 'USD' ? b.totalPrice : undefined)
                const usdDefault = b.amountUSD ?? (b.currency === 'USD' ? b.totalPrice : undefined)
                initial[b._id] = {
                    lkr: lkrDefault != null ? String(lkrDefault) : '',
                    usd: usdDefault != null ? String(usdDefault) : '',
                }
            }
            setAmounts(initial)
            setLoading(false)
        })
    }, [property?._id])

    // Income is attributed by check-in date - same anchor date the rest of
    // the app already uses for date-based booking logic (see icalSync.ts).
    const { start, end } = useMemo(() => {
        if (mode === 'month') {
            const [y, m] = selectedMonth.split('-').map(Number)
            return { start: new Date(y, m - 1, 1), end: new Date(y, m, 0, 23, 59, 59, 999) }
        }
        if (mode === 'year') {
            return { start: new Date(selectedYear, 0, 1), end: new Date(selectedYear, 11, 31, 23, 59, 59, 999) }
        }
        return {
            start: rangeStart ? new Date(`${rangeStart}T00:00:00`) : null,
            end: rangeEnd ? new Date(`${rangeEnd}T23:59:59.999`) : null,
        }
    }, [mode, selectedMonth, selectedYear, rangeStart, rangeEnd])

    const filtered = useMemo(() => {
        return bookings
            .filter((b) => {
                const checkIn = new Date(b.checkIn)
                if (start && checkIn < start) return false
                if (end && checkIn > end) return false
                return true
            })
            .sort((a, b) => new Date(a.checkIn).getTime() - new Date(b.checkIn).getTime())
    }, [bookings, start, end])

    const totals = useMemo(() => {
        let lkr = 0
        let usd = 0
        let nights = 0
        for (const b of filtered) {
            const a = amounts[b._id]
            lkr += a?.lkr ? Number(a.lkr) || 0 : 0
            usd += a?.usd ? Number(a.usd) || 0 : 0
            nights += nightsFor(b)
        }
        return { lkr, usd, nights }
    }, [filtered, amounts])

    const handleAmountChange = (bookingId: string, field: AmountField, value: string) => {
        setAmounts((prev) => ({ ...prev, [bookingId]: { ...prev[bookingId], [field]: value } }))
    }

    const handleAmountBlur = (bookingId: string, field: AmountField) => {
        const raw = amounts[bookingId]?.[field] ?? ''
        const parsed = raw === '' ? null : Number(raw)
        if (parsed !== null && Number.isNaN(parsed)) return
        const payload = field === 'lkr' ? { amountLKR: parsed } : { amountUSD: parsed }
        updateBookingIncome(bookingId, payload).catch((err) => console.error('Failed to save income amount', err))
    }

    if (loading) return <div className="p-4 text-muted-foreground">Loading income...</div>

    return (
        <div className="bg-card text-foreground p-4 h-full flex flex-col space-y-4">
            <div className="flex flex-wrap items-end gap-3 border border-border bg-muted p-4">
                <div className="flex border border-input bg-card overflow-hidden">
                    {(['month', 'year', 'custom'] as RangeMode[]).map((m) => (
                        <button
                            key={m}
                            type="button"
                            onClick={() => setMode(m)}
                            className={[
                                'px-4 py-2 text-sm font-medium capitalize',
                                mode === m ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted',
                            ].join(' ')}
                        >
                            {m === 'custom' ? 'Custom Range' : m}
                        </button>
                    ))}
                </div>

                {mode === 'month' && (
                    <div className="space-y-1">
                        <label className="text-sm font-medium text-foreground px-6">Month</label>
                        <input
                            type="month"
                            value={selectedMonth}
                            onChange={(e) => setSelectedMonth(e.target.value)}
                            className="h-10 border border-input bg-card px-3 text-sm text-foreground outline-none focus:border-ring"
                        />
                    </div>
                )}

                {mode === 'year' && (
                    <div className="space-y-1">
                        <label className="text-sm font-medium text-foreground">Year</label>
                        <input
                            type="number"
                            value={selectedYear}
                            onChange={(e) => setSelectedYear(Number(e.target.value))}
                            className="h-10 w-28 border border-input bg-card px-3 text-sm text-foreground outline-none focus:border-ring"
                        />
                    </div>
                )}

                {mode === 'custom' && (
                    <>
                        <div className="space-y-1">
                            <label className="text-sm font-medium text-foreground">From</label>
                            <input
                                type="date"
                                value={rangeStart}
                                onChange={(e) => setRangeStart(e.target.value)}
                                className="h-10 border border-input bg-card px-3 text-sm text-foreground outline-none focus:border-ring"
                            />
                        </div>
                        <div className="space-y-1">
                            <label className="text-sm font-medium text-foreground">To</label>
                            <input
                                type="date"
                                value={rangeEnd}
                                onChange={(e) => setRangeEnd(e.target.value)}
                                className="h-10 border border-input bg-card px-3 text-sm text-foreground outline-none focus:border-ring"
                            />
                        </div>
                    </>
                )}
            </div>

            <div className="flex-1 min-h-0 flex flex-col border border-border">
                <div className="flex-1 min-h-0 overflow-auto">
                    <table className="w-full table-fixed border-collapse">
                        <ColGroup />
                        <thead className="sticky top-0 z-10">
                            <tr className="bg-muted text-left text-sm text-muted-foreground">
                                <th rowSpan={2} className="p-3 font-medium align-bottom">Guest</th>
                                <th rowSpan={2} className="p-3 font-medium align-bottom">Check-in</th>
                                <th rowSpan={2} className="p-3 font-medium align-bottom">Check-out</th>
                                <th rowSpan={2} className="p-3 font-medium align-bottom">Nights</th>
                                <th rowSpan={2} className="p-3 font-medium align-bottom">Source</th>
                                <th colSpan={2} className="p-2 font-medium text-center border-b border-border">Amount</th>
                            </tr>
                            <tr className="bg-muted text-left text-sm text-muted-foreground">
                                <th className="p-2 font-medium text-right">USD</th>
                                <th className="p-2 font-medium text-right">LKR</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filtered.map((b) => {
                                const isBookingCom = b.source?.toLowerCase() === 'booking.com'
                                const a = amounts[b._id] ?? { lkr: '', usd: '' }
                                return (
                                    <tr key={b._id} className="border-b border-border">
                                        <td className="p-3 text-sm font-medium text-foreground truncate">{b.guestName}</td>
                                        <td className="p-3 text-sm text-muted-foreground">{new Date(b.checkIn).toLocaleDateString()}</td>
                                        <td className="p-3 text-sm text-muted-foreground">{new Date(b.checkOut).toLocaleDateString()}</td>
                                        <td className="p-3 text-sm text-muted-foreground">{nightsFor(b)}</td>
                                        <td className="p-3 text-sm text-muted-foreground truncate">{b.source}</td>
                                        <td className="p-1.5">
                                            <input
                                                type="number"
                                                inputMode="decimal"
                                                value={a.usd}
                                                disabled={!isBookingCom}
                                                placeholder={isBookingCom ? '0' : '—'}
                                                onChange={(e) => handleAmountChange(b._id, 'usd', e.target.value)}
                                                onBlur={() => handleAmountBlur(b._id, 'usd')}
                                                className={[
                                                    'w-full rounded-md border px-2 py-1.5 text-sm text-right outline-none',
                                                    isBookingCom
                                                        ? 'border-input bg-card text-foreground focus:border-ring'
                                                        : 'border-transparent bg-muted text-muted-foreground cursor-not-allowed',
                                                ].join(' ')}
                                            />
                                        </td>
                                        <td className="p-1.5">
                                            <input
                                                type="number"
                                                inputMode="decimal"
                                                value={a.lkr}
                                                placeholder="0"
                                                onChange={(e) => handleAmountChange(b._id, 'lkr', e.target.value)}
                                                onBlur={() => handleAmountBlur(b._id, 'lkr')}
                                                className="w-full rounded-md border border-input bg-card px-2 py-1.5 text-sm text-right text-foreground outline-none focus:border-ring"
                                            />
                                        </td>
                                    </tr>
                                )
                            })}
                            {filtered.length === 0 && (
                                <tr>
                                    <td colSpan={7} className="p-3 text-center text-sm text-muted-foreground">
                                        No bookings in this period.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>

                <table className="w-full table-fixed border-collapse shrink-0">
                    <ColGroup />
                    <tbody>
                        <tr className="bg-primary/10 border-t-2 border-primary">
                            <td colSpan={3} className="p-3 text-sm font-semibold text-foreground text-left">Total</td>
                            <td className="p-3 text-sm font-semibold text-foreground">{totals.nights}</td>
                            <td className="p-3" />
                            <td className="p-3 text-sm font-semibold text-foreground text-right">
                                USD {totals.usd.toLocaleString()}
                            </td>
                            <td className="p-3 text-sm font-semibold text-foreground text-right">
                                LKR {totals.lkr.toLocaleString()}
                            </td>
                        </tr>
                    </tbody>
                </table>
            </div>
        </div>
    )
}

export default PropertyIncomePage
