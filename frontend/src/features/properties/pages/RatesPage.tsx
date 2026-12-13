import { useEffect, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Info, Loader2 } from 'lucide-react'
import type { PropertyDetailContext } from '../components/PropertyDetailLayout'
import RatesListView from '../components/RatesListView'
import { rangeDays, startOfDay, addDays, type StayLike } from '../components/ratesListDays'
import DateRangePicker from '../components/DateRangePicker'
import { useNestizStatus } from '../components/useNestizStatus'
import { getUnits, type Unit } from '../services/unitService'
import { getBookings } from '../../bookings/services/bookingService'
import { useAuth } from '../../auth/AuthContext'

// Rates and availability.

const VIEWS = [
    { value: 'list', label: 'List view' },
    { value: 'monthly', label: 'Monthly view' },
    { value: 'yearly', label: 'Yearly view' },
] as const

type View = typeof VIEWS[number]['value']

const WINDOW = 31   // days across to begin with, as the extranets show it

export default function RatesPage() {
    const { property } = useOutletContext<PropertyDetailContext>()
    const { isAdmin } = useAuth()
    const propertyId = property?._id

    const { status, loading, error } = useNestizStatus(propertyId)
    const [view, setView] = useState<View>('list')
    const [start, setStart] = useState(() => startOfDay(new Date()))
    const [end, setEnd] = useState(() => addDays(startOfDay(new Date()), WINDOW - 1))
    const [perGuest, setPerGuest] = useState(false)
    const [restrictions, setRestrictions] = useState(false)
    const [units, setUnits] = useState<Unit[]>([])
    const [bookings, setBookings] = useState<StayLike[]>([])

    useEffect(() => {
        if (!propertyId) return
        let cancelled = false
        Promise.all([getUnits(propertyId), getBookings(propertyId)])
            .then(([u, b]) => {
                if (cancelled) return
                setUnits(u ?? [])
                setBookings((b ?? []) as StayLike[])
            })
            .catch(() => { if (!cancelled) { setUnits([]); setBookings([]) } })
        return () => { cancelled = true }
    }, [propertyId])

    const days = useMemo(() => rangeDays(start, end), [start, end])
    const roomTypes = useMemo(
        () => (status?.roomTypes ?? []).filter((rt) => rt.nestizListingId),
        [status]
    )

    if (!property) return <div className="p-6 text-sm text-muted-foreground">Property not found.</div>
    if (!isAdmin()) {
        return <div className="p-6 text-sm text-muted-foreground">Rates and availability are admin-only.</div>
    }
    if (loading) {
        return (
            <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading...
            </div>
        )
    }

    return (
        <div className="flex h-full flex-col overflow-hidden bg-card">
            {/* ---- page header ---- */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6">
                <h1 className="text-2xl font-semibold text-foreground">Calendar</h1>
                <div className="flex items-center gap-2">
                    <select
                        value={view} onChange={(e) => setView(e.target.value as View)}
                        aria-label="Calendar view"
                        className="h-9 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                    >
                        {VIEWS.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
                    </select>
                    <button
                        type="button"
                        className="h-9 rounded-md border border-sky-600 px-3 text-sm font-semibold text-sky-700 hover:bg-sky-50 dark:border-sky-500 dark:text-sky-400 dark:hover:bg-sky-500/10"
                    >
                        Availability settings
                    </button>
                    <Info className="h-5 w-5 text-muted-foreground" />
                </div>
            </div>

            {/* ---- toolbar ---- */}
            <div className="flex flex-wrap items-center gap-4 px-4 py-3 sm:px-6">
                <DateRangePicker
                    from={start} to={end}
                    onChange={(a, z) => { setStart(a); setEnd(z) }}
                />
                <label className="flex items-center gap-2 text-sm text-foreground">
                    <input
                        type="checkbox" checked={perGuest} onChange={(e) => setPerGuest(e.target.checked)}
                        className="h-4 w-4 rounded border-input"
                    />
                    Pricing per guest
                </label>
                <label className="flex items-center gap-2 text-sm text-foreground">
                    <input
                        type="checkbox" checked={restrictions} onChange={(e) => setRestrictions(e.target.checked)}
                        className="h-4 w-4 rounded border-input"
                    />
                    Restrictions
                </label>
            </div>

            {error && (
                <div className="mx-4 mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 sm:mx-6 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                    {error}
                </div>
            )}

            {/* ---- the grid ---- */}
            <div className="min-h-0 flex-1 overflow-y-auto border-t border-border">
                {view !== 'list' ? (
                    <p className="p-6 text-sm text-muted-foreground">
                        {VIEWS.find((v) => v.value === view)?.label} is not built yet.
                    </p>
                ) : !status?.nestizEnabled ? (
                    <p className="p-6 text-sm text-muted-foreground">
                        {property.title} is not on the channel manager, so there are no platform rates to show.
                    </p>
                ) : roomTypes.length === 0 ? (
                    <p className="p-6 text-sm text-muted-foreground">No room type exists in Nestiz yet.</p>
                ) : (
                    <RatesListView
                        roomTypes={roomTypes} units={units} bookings={bookings} days={days}
                        onShift={(by) => { setStart((d) => addDays(d, by)); setEnd((d) => addDays(d, by)) }}
                        perGuest={perGuest} restrictions={restrictions}
                    />
                )}
            </div>
        </div>
    )
}
