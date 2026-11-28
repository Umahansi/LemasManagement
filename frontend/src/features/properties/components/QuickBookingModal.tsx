import { useEffect, useMemo, useState, type FormEvent } from 'react'
import axios from 'axios'
import { BedDouble, CalendarDays, ExternalLink, Loader2, X } from 'lucide-react'
import type { Unit } from '../services/unitService'
import { createBooking } from '../../bookings/services/bookingService'
import CountryPhoneField from '../../bookings/components/CountryPhoneField'
import GuestNameInput from '../../guests/components/GuestNameInput'
import { useGuestDirectory } from '../../guests/hooks/useGuestDirectory'
import type { GuestRow } from '../../guests/utils/guestDirectory'
import { countries, DEFAULT_COUNTRY_CODE } from '../../../shared/constants/countries'
import { addDays, startOfDay, type StayBooking } from './stayOverview'

export type QuickBookingDraft = { unitId?: string; checkIn: Date; checkOut: Date }

type Props = {
    propertyId: string
    units: Unit[]
    bookings: StayBooking[]
    draft: QuickBookingDraft
    onClose: () => void
    onCreated: (booking: StayBooking) => void
    // Open the full booking form with everything typed so far.
    onFullForm: (params: URLSearchParams) => void
}

const SOURCES = ['Manual', 'Booking.com', 'Airbnb', 'Expedia', 'Agoda', 'Walk-in']

const toInput = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const fromInput = (v: string) => {
    const [y, m, d] = v.split('-').map(Number)
    return new Date(y, m - 1, d)
}
const fmtLong = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })

const field = 'h-10 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring/25'
const label = 'mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground'

/**
 * Quick reservation popup opened by clicking or dragging across days on the
 * calendar. Covers the essentials; "Full form" carries on in the booking page.
 */
function QuickBookingModal({ propertyId, units, bookings, draft, onClose, onCreated, onFullForm }: Props) {
    const guestDirectory = useGuestDirectory()
    const activeUnits = useMemo(() => units.filter((u) => u.status === 'Active'), [units])
    const [unitId, setUnitId] = useState(draft.unitId ?? (activeUnits.length === 1 ? activeUnits[0]._id : ''))
    const [checkIn, setCheckIn] = useState(toInput(draft.checkIn))
    const [checkOut, setCheckOut] = useState(toInput(draft.checkOut))
    const [guestName, setGuestName] = useState('')
    const [guestEmail, setGuestEmail] = useState('')
    const [guestCountry, setGuestCountry] = useState(DEFAULT_COUNTRY_CODE)
    const [guestPhone, setGuestPhone] = useState('')
    const [guests, setGuests] = useState('2')
    const [source, setSource] = useState('Manual')
    const [status, setStatus] = useState('Confirmed')
    const [currency, setCurrency] = useState('LKR')
    const [rate, setRate] = useState(() => {
        const u = units.find((x) => x._id === (draft.unitId ?? ''))
        return u?.pricePerNight != null ? String(u.pricePerNight) : ''
    })
    const [notes, setNotes] = useState('')
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [returning, setReturning] = useState<GuestRow | null>(null)

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [onClose])

    const inDate = checkIn ? fromInput(checkIn) : null
    const outDate = checkOut ? fromInput(checkOut) : null
    const nights = inDate && outDate ? Math.max(0, Math.round((outDate.getTime() - inDate.getTime()) / 86_400_000)) : 0
    const total = (Number(rate) || 0) * nights

    // Rooms already taken for these nights.
    const busyUnitIds = new Set<string>()
    if (inDate && outDate) {
        const a = inDate.getTime()
        const z = outDate.getTime()
        bookings.forEach((b) => {
            if (b.unitId && startOfDay(new Date(b.checkIn)).getTime() < z && startOfDay(new Date(b.checkOut)).getTime() > a) busyUnitIds.add(b.unitId)
        })
    }

    const pickUnit = (id: string) => {
        setUnitId(id)
        const u = units.find((x) => x._id === id)
        if (u?.pricePerNight != null) setRate(String(u.pricePerNight))
    }

    const applyGuest = (g: GuestRow) => {
        const country = countries.find((c) => c.code === g.country)
        const raw = g.phone ?? ''
        setGuestName(g.name)
        if (g.email) setGuestEmail(g.email)
        if (country) setGuestCountry(country.code)
        setGuestPhone(country && raw.startsWith(country.dialCode) ? raw.slice(country.dialCode.length).trim() : raw)
        setReturning(g)
    }

    const fullPhone = () => {
        const dial = countries.find((c) => c.code === guestCountry)?.dialCode ?? ''
        return guestPhone ? `${dial} ${guestPhone}` : ''
    }

    const submit = async (e: FormEvent) => {
        e.preventDefault()
        setError(null)
        if (!guestName.trim()) return setError('Enter the guest name.')
        if (!inDate || !outDate || nights < 1) return setError('Check-out must be after check-in.')
        if (units.length > 0 && !unitId) return setError('Choose a room.')
        if (unitId && busyUnitIds.has(unitId)) return setError('That room is already booked for some of these nights.')

        setSaving(true)
        try {
            const created = await createBooking({
                propertyId,
                unitId: unitId || undefined,
                guestName: guestName.trim(),
                guestEmail: guestEmail.trim() || undefined,
                guestCountry,
                guestPhone: fullPhone() || undefined,
                guests: guests ? Number(guests) : undefined,
                checkIn,
                checkOut,
                pricePerNight: rate ? Number(rate) : undefined,
                currency,
                totalPrice: total || undefined,
                source,
                status,
                notes: notes.trim() || undefined,
            })
            onCreated(created)
        } catch (err) {
            setError(
                axios.isAxiosError(err) && err.response?.data?.message ? err.response.data.message : 'Could not create the booking. Please try again.'
            )
        } finally {
            setSaving(false)
        }
    }

    const openFullForm = () => {
        const p = new URLSearchParams()
        if (checkIn) p.set('checkIn', checkIn)
        if (checkOut) p.set('checkOut', checkOut)
        if (unitId) p.set('unitId', unitId)
        onFullForm(p)
    }

    return (
        <>
            <div className="fixed inset-0 z-[70] bg-black/40 backdrop-blur-[1px]" onClick={onClose} />
            <div className="fixed inset-0 z-[71] flex items-start justify-center overflow-y-auto p-4 sm:items-center">
                <form
                    onSubmit={submit}
                    role="dialog"
                    aria-label="New reservation"
                    className="w-full max-w-2xl rounded-xl border border-border bg-card shadow-2xl"
                    onClick={(e) => e.stopPropagation()}
                >
                    {/* Header */}
                    <div className="flex items-start justify-between gap-4 rounded-t-xl border-b border-border bg-secondary px-5 py-4">
                        <div>
                            <h2 className="text-lg font-semibold text-foreground">New reservation</h2>
                            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                                <CalendarDays className="h-4 w-4" />
                                {inDate ? fmtLong(inDate) : '—'} → {outDate ? fmtLong(outDate) : '—'}
                                <span className="rounded-full bg-card px-2 py-0.5 text-xs font-semibold text-foreground">
                                    {nights} {nights === 1 ? 'night' : 'nights'}
                                </span>
                            </p>
                        </div>
                        <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1 text-muted-foreground hover:bg-card hover:text-foreground">
                            <X className="h-5 w-5" />
                        </button>
                    </div>

                    <div className="grid gap-4 px-5 py-5 sm:grid-cols-2">
                        {/* Stay */}
                        {units.length > 0 && (
                            <div className="sm:col-span-2">
                                <label className={label}>Room</label>
                                <div className="flex flex-wrap gap-2">
                                    {[...units]
                                        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
                                        .map((u) => {
                                            const busy = busyUnitIds.has(u._id)
                                            const inactive = u.status !== 'Active'
                                            const on = unitId === u._id
                                            return (
                                                <button
                                                    key={u._id}
                                                    type="button"
                                                    disabled={busy || inactive}
                                                    onClick={() => pickUnit(u._id)}
                                                    className={`inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                                                        on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-muted'
                                                    }`}
                                                >
                                                    <BedDouble className="h-4 w-4" />
                                                    {u.name}
                                                    {busy && <span className="text-xs font-normal">(booked)</span>}
                                                </button>
                                            )
                                        })}
                                </div>
                            </div>
                        )}
                        <div>
                            <label className={label}>Check-in</label>
                            <input type="date" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} className={field} required />
                        </div>
                        <div>
                            <label className={label}>Check-out</label>
                            <input
                                type="date"
                                value={checkOut}
                                min={checkIn ? toInput(addDays(fromInput(checkIn), 1)) : undefined}
                                onChange={(e) => setCheckOut(e.target.value)}
                                className={field}
                                required
                            />
                        </div>

                        {/* Guest */}
                        <div className="sm:col-span-2">
                            <label className={label}>Guest name</label>
                            <GuestNameInput
                                value={guestName}
                                onChange={(v) => {
                                    setGuestName(v)
                                    setReturning(null)
                                }}
                                onPick={applyGuest}
                                guests={guestDirectory}
                                autoFocus
                                required
                                placeholder="Start typing - previous guests will appear"
                                className={field}
                            />
                            {returning && (
                                <p className="mt-1.5 rounded-md bg-gold-soft px-3 py-1.5 text-xs font-medium text-gold">
                                    {returning.stays > 1
                                        ? `Returning guest - ${returning.stays} previous stays, last on ${returning.lastCheckIn.toLocaleDateString()}. Details filled in.`
                                        : `Has stayed before (${returning.lastCheckIn.toLocaleDateString()}). Details filled in.`}
                                </p>
                            )}
                        </div>
                        <div className="sm:col-span-2">
                            <label className={label}>Phone</label>
                            <CountryPhoneField countryCode={guestCountry} phone={guestPhone} onCountryChange={setGuestCountry} onPhoneChange={setGuestPhone} />
                        </div>
                        <div>
                            <label className={label}>Email</label>
                            <input type="email" value={guestEmail} onChange={(e) => setGuestEmail(e.target.value)} className={field} placeholder="Optional" />
                        </div>
                        <div>
                            <label className={label}>Guests</label>
                            <input type="number" min={1} value={guests} onChange={(e) => setGuests(e.target.value)} className={field} />
                        </div>

                        {/* Booking */}
                        <div>
                            <label className={label}>Source</label>
                            <select value={source} onChange={(e) => setSource(e.target.value)} className={field}>
                                {SOURCES.map((s) => (
                                    <option key={s}>{s}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className={label}>Status</label>
                            <select value={status} onChange={(e) => setStatus(e.target.value)} className={field}>
                                <option>Confirmed</option>
                                <option>Pending</option>
                            </select>
                        </div>
                        <div>
                            <label className={label}>Rate per night</label>
                            <div className="flex">
                                <select
                                    value={currency}
                                    onChange={(e) => setCurrency(e.target.value)}
                                    aria-label="Currency"
                                    className="h-10 rounded-l-md border border-r-0 border-input bg-muted px-2 text-sm text-foreground outline-none"
                                >
                                    <option>LKR</option>
                                    <option>USD</option>
                                </select>
                                <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    value={rate}
                                    onChange={(e) => setRate(e.target.value)}
                                    className={`${field} rounded-l-none`}
                                    placeholder="0"
                                />
                            </div>
                        </div>
                        <div>
                            <label className={label}>Total</label>
                            <div className="flex h-10 items-center rounded-md bg-muted px-3 text-sm font-semibold tabular-nums text-foreground">
                                {currency} {total.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                                <span className="ml-2 text-xs font-normal text-muted-foreground">
                                    ({nights} × {(Number(rate) || 0).toLocaleString()})
                                </span>
                            </div>
                        </div>
                        <div className="sm:col-span-2">
                            <label className={label}>Notes</label>
                            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={`${field} h-auto py-2`} placeholder="Optional" />
                        </div>

                        {error && (
                            <p className="sm:col-span-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-b-xl border-t border-border bg-muted/40 px-5 py-3">
                        <button
                            type="button"
                            onClick={openFullForm}
                            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
                        >
                            Open full form <ExternalLink className="h-3.5 w-3.5" />
                        </button>
                        <div className="flex gap-2">
                            <button type="button" onClick={onClose} className="h-10 rounded-md border border-border bg-card px-4 text-sm font-medium hover:bg-muted">
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={saving}
                                className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 disabled:opacity-60"
                            >
                                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                                Create booking
                            </button>
                        </div>
                    </div>
                </form>
            </div>
        </>
    )
}

export default QuickBookingModal
