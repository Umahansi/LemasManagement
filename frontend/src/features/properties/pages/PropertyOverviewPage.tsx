import { useEffect, useRef, useState, type ChangeEvent, type MouseEvent } from 'react'
import { useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import { Building2, Camera, Copy, Check, Plus, Upload, CalendarCheck } from 'lucide-react'
import type { PropertyDetailContext } from '../components/PropertyDetailLayout'
import DateRangeCalendar from '../components/DateRangeCalendar'
import { getUnits, createUnit, createUnitsBulk, updateUnit, type Unit } from '../services/unitService'
import { uploadCoverImage, updateCoverImagePosition, checkAvailability } from '../services/propertyService'
import { getTemplates, uploadTemplate, type InvoiceTemplate, type InvoiceTemplateKind, type InvoiceTemplateCurrency } from '../../invoices/services/invoiceTemplateService'
import { useAuth } from '../../auth/AuthContext'
import { useSelectedProperty } from '../../../shared/SelectedPropertyContext'

// Local calendar-day formatting (not UTC) so the date picker's default
// check-in/check-out always reflects the browser's own "today", matching
// what a native <input type="date"> shows/accepts.
const toDateInputValue = (d: Date) => {
    const year = d.getFullYear()
    const month = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
}

const TEMPLATE_SLOTS: { kind: InvoiceTemplateKind; currency: InvoiceTemplateCurrency; label: string }[] = [
    { kind: 'invoice', currency: 'LKR', label: 'Invoice - LKR' },
    { kind: 'invoice', currency: 'USD', label: 'Invoice - USD' },
    { kind: 'proforma', currency: 'LKR', label: 'Proforma - LKR' },
    { kind: 'proforma', currency: 'USD', label: 'Proforma - USD' },
]

function PropertyOverviewPage() {
    const { property } = useOutletContext<PropertyDetailContext>()
    const navigate = useNavigate()
    const location = useLocation()
    const { isAdmin } = useAuth()
    const { refreshProperties } = useSelectedProperty()
    const [copied, setCopied] = useState(false)
    const [copiedUnitId, setCopiedUnitId] = useState<string | null>(null)
    const [units, setUnits] = useState<Unit[]>([])
    const [unitsLoading, setUnitsLoading] = useState(true)
    const [newUnitName, setNewUnitName] = useState('')
    const [bulkCount, setBulkCount] = useState('')
    const [unitsError, setUnitsError] = useState<string | null>(null)
    const admin = isAdmin()

    const [templates, setTemplates] = useState<InvoiceTemplate[]>([])
    const [templatesLoading, setTemplatesLoading] = useState(true)
    const [uploadingSlot, setUploadingSlot] = useState<string | null>(null)
    const [templatesError, setTemplatesError] = useState<string | null>(null)
    const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({})

    const [coverImageOverride, setCoverImageOverride] = useState<string | null>(null)
    const [coverImageUploading, setCoverImageUploading] = useState(false)
    const [coverImageError, setCoverImageError] = useState<string | null>(null)
    const [coverPositionOverride, setCoverPositionOverride] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(
        (location.state as { coverImageWarning?: string } | null)?.coverImageWarning ?? null
    )

    const [checkInDate, setCheckInDate] = useState(() => toDateInputValue(new Date()))
    const [checkOutDate, setCheckOutDate] = useState(() => {
        const tomorrow = new Date()
        tomorrow.setDate(tomorrow.getDate() + 1)
        return toDateInputValue(tomorrow)
    })
    const [availability, setAvailability] = useState<Map<string, boolean> | null>(null)
    const [checkingAvailability, setCheckingAvailability] = useState(false)
    const [availabilityError, setAvailabilityError] = useState<string | null>(null)

    useEffect(() => {
        if (!property) return
        const load = async () => {
            setUnitsLoading(true)
            try {
                const data = await getUnits(property._id)
                setUnits(data)
            } finally {
                setUnitsLoading(false)
            }
        }
        load()
    }, [property])

    useEffect(() => {
        if (!property) return
        const load = async () => {
            setTemplatesLoading(true)
            try {
                const data = await getTemplates(property._id)
                setTemplates(data)
            } finally {
                setTemplatesLoading(false)
            }
        }
        load()
    }, [property])

    if (!property) {
        return <div className="p-6 text-sm text-muted-foreground">Property not found.</div>
    }

    const coverImage = coverImageOverride ?? property.coverImage
    const coverImagePosition = coverPositionOverride ?? property.coverImagePosition ?? 'center'

    const exportUrl = `${import.meta.env.VITE_API_URL}/properties/${property._id}/ical-export.ics`

    // Click anywhere on the hero photo to choose what part of it stays
    // visible once it's cropped to fill the box - the click position becomes
    // the new CSS object-position, applied instantly and saved in the
    // background.
    const handleRepositionCover = async (e: MouseEvent<HTMLImageElement>) => {
        const rect = e.currentTarget.getBoundingClientRect()
        const x = Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100))
        const y = Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100))
        const position = `${x.toFixed(1)}% ${y.toFixed(1)}%`
        setCoverPositionOverride(position)
        try {
            await updateCoverImagePosition(property._id, position)
        } catch {
            setCoverImageError('Could not save the new image position. It will reset next time you reload this page.')
        }
    }

    const runAvailabilityCheck = async (ci: string, co: string) => {
        setAvailabilityError(null)
        if (!ci || !co || co <= ci) {
            setAvailabilityError('Check-out date must be after check-in date.')
            return
        }
        setCheckingAvailability(true)
        try {
            const result = await checkAvailability(property._id, ci, co)
            setAvailability(new Map(result.map((r) => [r.unitId, r.available])))
        } catch {
            setAvailabilityError('Could not check availability. Please try again.')
        } finally {
            setCheckingAvailability(false)
        }
    }

    const handleCheckAvailability = () => runAvailabilityCheck(checkInDate, checkOutDate)

    const handleClearAvailability = () => {
        setAvailability(null)
        setAvailabilityError(null)
    }

    const displayedUnits = availability
        ? units.filter((unit) => availability.get(unit._id) === true)
        : units

    const handleCopy = async () => {
        await navigator.clipboard.writeText(exportUrl)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
    }

    const unitExportUrl = (unitId: string) => `${exportUrl}?unitId=${unitId}`

    const handleCopyUnitUrl = async (unitId: string) => {
        await navigator.clipboard.writeText(unitExportUrl(unitId))
        setCopiedUnitId(unitId)
        setTimeout(() => setCopiedUnitId((current) => (current === unitId ? null : current)), 2000)
    }

    const handleAddUnit = async () => {
        if (!newUnitName.trim()) return
        setUnitsError(null)
        try {
            const unit = await createUnit(property._id, newUnitName.trim())
            setUnits((prev) => [...prev, unit])
            setNewUnitName('')
        } catch {
            setUnitsError('Could not add unit. That name may already be in use for this property.')
        }
    }

    const handleAddBulk = async () => {
        const count = Number(bulkCount)
        if (!count || count < 1) return
        setUnitsError(null)
        try {
            const newUnits = await createUnitsBulk(property._id, count)
            setUnits((prev) => [...prev, ...newUnits])
            setBulkCount('')
        } catch {
            setUnitsError('Could not add units.')
        }
    }

    const handleToggleStatus = async (unit: Unit) => {
        const nextStatus = unit.status === 'Active' ? 'Inactive' : 'Active'
        const updated = await updateUnit(unit._id, { status: nextStatus })
        setUnits((prev) => prev.map((u) => (u._id === updated._id ? updated : u)))
    }

    const handleCoverImageChange = async (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        setCoverImageUploading(true)
        setCoverImageError(null)
        try {
            const updated = await uploadCoverImage(property._id, file)
            setCoverImageOverride(updated.coverImage ?? null)
            refreshProperties()
        } catch {
            setCoverImageError('Could not upload the cover image. Make sure it is a JPG, PNG, or WEBP under 5MB.')
        } finally {
            setCoverImageUploading(false)
        }
    }

    const slotKey = (kind: InvoiceTemplateKind, currency: InvoiceTemplateCurrency) => `${kind}-${currency}`

    const handleUploadTemplate = async (kind: InvoiceTemplateKind, currency: InvoiceTemplateCurrency, file: File) => {
        const key = slotKey(kind, currency)
        setUploadingSlot(key)
        setTemplatesError(null)
        try {
            const uploaded = await uploadTemplate(property._id, kind, currency, file)
            setTemplates((prev) => [...prev.filter((t) => !(t.kind === kind && t.currency === currency)), uploaded])
            navigate(`/properties/${property._id}/invoice-templates/${uploaded._id}/map`)
        } catch {
            setTemplatesError('Could not upload the template. Make sure it is a valid PDF.')
        } finally {
            setUploadingSlot(null)
        }
    }

    return (
        <div className="pb-6">
            {notice && (
                <div className="m-4 flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
                    <span>{notice}</span>
                    <button type="button" onClick={() => setNotice(null)} className="text-amber-500 hover:text-amber-700">
                        &times;
                    </button>
                </div>
            )}

            {/* Hero - height controlled here (h-[380px]/sm:h-[480px] below). No overflow-hidden:
                the availability card's date-range popover is absolutely positioned and needs to
                escape the hero's bounds to render below it uncropped. */}
            <div className="relative h-[380px] w-full bg-foreground sm:h-[480px]">
                {coverImage ? (
                    <img
                        src={coverImage}
                        alt={property.title}
                        onClick={admin ? handleRepositionCover : undefined}
                        style={{ objectPosition: coverImagePosition }}
                        className={['h-full w-full object-cover', admin ? 'cursor-crosshair' : ''].join(' ')}
                    />
                ) : (
                    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-muted to-border">
                        <Building2 className="h-12 w-12 text-muted-foreground" />
                    </div>
                )}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />

                {/* Title + availability checker, side by side along the bottom of the cover image */}
                <div className="absolute inset-x-0 bottom-0 flex flex-col gap-4 p-4 sm:flex-row sm:items-end sm:justify-between sm:p-5">
                    <div className="pointer-events-none">
                        <h1 className="text-xl font-semibold text-white sm:text-2xl">{property.title}</h1>
                        <p className="mt-1 text-sm text-white/80">
                            {property.location}
                            {property.type ? ` · ${property.type}` : ''}
                        </p>
                    </div>
                    <div className="w-full sm:w-auto">
                        <div className="rounded-xl border border-border/30 bg-card/95 p-4 shadow-lg backdrop-blur-sm">
                            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Check availability</p>
                            <div className="mt-3 flex flex-wrap items-center gap-3">
                                <DateRangeCalendar
                                    checkIn={checkInDate}
                                    checkOut={checkOutDate}
                                    onChange={(ci, co) => {
                                        setCheckInDate(ci)
                                        setCheckOutDate(co)
                                        if (ci && co) runAvailabilityCheck(ci, co)
                                    }}
                                />
                                <button
                                    type="button"
                                    onClick={handleCheckAvailability}
                                    disabled={checkingAvailability}
                                    className="flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 disabled:opacity-50"
                                >
                                    <CalendarCheck className="h-4 w-4" />
                                    {checkingAvailability ? 'Checking...' : 'Check Now'}
                                </button>
                                {availability && (
                                    <button
                                        type="button"
                                        onClick={handleClearAvailability}
                                        className="text-sm font-medium text-muted-foreground hover:text-foreground"
                                    >
                                        Clear
                                    </button>
                                )}
                            </div>
                            {availabilityError && <p className="mt-2 text-sm text-destructive">{availabilityError}</p>}
                            {availability && !availabilityError && (
                                <p className="mt-2 text-sm text-muted-foreground">
                                    {displayedUnits.length} of {units.length} units available for the selected dates.
                                </p>
                            )}
                        </div>
                    </div>
                </div>

                {admin && coverImage && (
                    <p className="pointer-events-none absolute left-4 top-4 rounded-lg bg-black/40 px-2.5 py-1 text-xs text-white/90">
                        Click the photo to choose what part shows
                    </p>
                )}
                {admin && (
                    <label className="absolute right-4 top-4 flex cursor-pointer items-center gap-1.5 rounded-lg bg-card/90 px-3 py-1.5 text-xs font-semibold text-foreground shadow-sm hover:bg-card">
                        <Camera className="h-3.5 w-3.5" />
                        {coverImageUploading ? 'Uploading...' : 'Change cover image'}
                        <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            disabled={coverImageUploading}
                            onChange={handleCoverImageChange}
                        />
                    </label>
                )}
            </div>
            {coverImageError && <p className="mx-4 mt-2 text-sm text-destructive">{coverImageError}</p>}

            <div className="p-6">

                {property.description && (
                    <div className="mt-6 rounded-xl border border-border bg-card p-5">
                        <p className="text-sm font-semibold text-foreground">Description</p>
                        <p className="mt-2 text-sm leading-6 text-muted-foreground">{property.description}</p>
                    </div>
                )}

                {/* Units - always visible; admin gets management controls, staff sees read-only */}
                <div className="mt-6 rounded-xl border border-border bg-card p-5">
                    <p className="text-sm font-semibold text-foreground">Available Units</p>

                    {unitsLoading ? (
                        <p className="mt-3 text-sm text-muted-foreground">Loading units...</p>
                    ) : checkingAvailability ? (
                        <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
                            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-muted border-t-primary" />
                            Checking availability...
                        </p>
                    ) : units.length === 0 ? (
                        <p className="mt-3 text-sm text-muted-foreground">No units yet{admin ? ' - add one below.' : '.'}</p>
                    ) : displayedUnits.length === 0 ? (
                        <p className="mt-3 text-sm text-muted-foreground">No units available for the selected dates.</p>
                    ) : (
                        <ul className="mt-3 space-y-2">
                            {displayedUnits.map((unit) => (
                                <li
                                    key={unit._id}
                                    className="flex flex-col gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-sm"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-medium text-foreground">
                                            {unit.name}
                                            {(unit.type || unit.capacity || unit.pricePerNight) && (
                                                <span className="ml-2 text-xs font-normal text-muted-foreground">
                                                    {unit.type ?? null}
                                                    {unit.type && unit.capacity ? ' · ' : null}
                                                    {unit.capacity ? `${unit.capacity} guests` : null}
                                                    {(unit.type || unit.capacity) && unit.pricePerNight ? ' · ' : null}
                                                    {unit.pricePerNight ? `Rs ${unit.pricePerNight}/night` : null}
                                                </span>
                                            )}
                                        </span>
                                        {admin ? (
                                            <button
                                                type="button"
                                                onClick={() => handleToggleStatus(unit)}
                                                className={[
                                                    'rounded-full px-2.5 py-0.5 text-xs font-medium',
                                                    unit.status === 'Active'
                                                        ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                                        : 'bg-slate-200 text-slate-600 hover:bg-slate-300',
                                                ].join(' ')}
                                            >
                                                {unit.status}
                                            </button>
                                        ) : (
                                            <span
                                                className={[
                                                    'rounded-full px-2.5 py-0.5 text-xs font-medium',
                                                    unit.status === 'Active'
                                                        ? 'bg-emerald-50 text-emerald-700'
                                                        : 'bg-slate-200 text-slate-600',
                                                ].join(' ')}
                                            >
                                                {unit.status}
                                            </span>
                                        )}
                                    </div>

                                    {admin && (
                                        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                                            <input
                                                readOnly
                                                value={unitExportUrl(unit._id)}
                                                onFocus={(e) => e.target.select()}
                                                className="w-full min-w-0 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-muted-foreground outline-none"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => handleCopyUnitUrl(unit._id)}
                                                className="flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground shadow-sm hover:border-ring"
                                            >
                                                {copiedUnitId === unit._id ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                                                {copiedUnitId === unit._id ? 'Copied' : 'Copy'}
                                            </button>
                                        </div>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}

                    {unitsError && (
                        <p className="mt-3 text-sm text-destructive">{unitsError}</p>
                    )}

                    {admin && (
                        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                            <div className="flex flex-1 gap-2">
                                <input
                                    value={newUnitName}
                                    onChange={(e) => setNewUnitName(e.target.value)}
                                    placeholder="Unit name (e.g. Cabana 3)"
                                    className="w-full min-w-0 rounded-lg border border-input px-3 py-2 text-sm text-foreground outline-none focus:border-ring"
                                />
                                <button
                                    type="button"
                                    onClick={handleAddUnit}
                                    className="flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground shadow-sm hover:border-ring"
                                >
                                    <Plus className="h-4 w-4" />
                                    Add
                                </button>
                            </div>
                            <div className="flex gap-2">
                                <input
                                    type="number"
                                    min={1}
                                    value={bulkCount}
                                    onChange={(e) => setBulkCount(e.target.value)}
                                    placeholder="Count"
                                    className="w-24 rounded-lg border border-input px-3 py-2 text-sm text-foreground outline-none focus:border-ring"
                                />
                                <button
                                    type="button"
                                    onClick={handleAddBulk}
                                    className="flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground shadow-sm hover:border-ring"
                                >
                                    Add Multiple
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                {admin && (
                <div className="mt-6 rounded-xl border border-border bg-card p-5">
                    <p className="text-sm font-semibold text-foreground">Booking.com Calendar Sync</p>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">
                        Paste this link into Booking.com's Extranet under <span className="font-medium">Rates &amp; Availability → Sync Calendars → Import calendar</span> so
                        manual bookings made here automatically block those dates on Booking.com. Booking.com re-checks this link every few hours, so updates aren't instant.
                    </p>
                    <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                        <input
                            readOnly
                            value={exportUrl}
                            onFocus={(e) => e.target.select()}
                            className="w-full min-w-0 rounded-lg border border-border bg-muted px-3 py-2 text-sm text-foreground outline-none"
                        />
                        <button
                            type="button"
                            onClick={handleCopy}
                            className="flex shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground shadow-sm hover:border-ring"
                        >
                            {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                            {copied ? 'Copied' : 'Copy'}
                        </button>
                    </div>
                </div>
                )}

                {admin && (
                <div className="mt-6 rounded-xl border border-border bg-card p-5">
                    <p className="text-sm font-semibold text-foreground">Invoice Templates</p>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">
                        Upload this property's own invoice/proforma PDF template for each currency it uses, then click on the
                        preview to mark where each field (guest name, dates, totals, etc.) goes. Invoices generate straight
                        from that mapping - no code changes needed for a new property or a new template layout.
                    </p>

                    {templatesError && <p className="mt-3 text-sm text-destructive">{templatesError}</p>}

                    {templatesLoading ? (
                        <p className="mt-3 text-sm text-muted-foreground">Loading templates...</p>
                    ) : (
                        <ul className="mt-4 space-y-2">
                            {TEMPLATE_SLOTS.map((slot) => {
                                const key = slotKey(slot.kind, slot.currency)
                                const existing = templates.find((t) => t.kind === slot.kind && t.currency === slot.currency)
                                const isUploading = uploadingSlot === key
                                const isMapped = Boolean(existing && existing.fields.length > 0)

                                return (
                                    <li
                                        key={key}
                                        className="flex flex-col gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between"
                                    >
                                        <div>
                                            <span className="font-medium text-foreground">{slot.label}</span>
                                            {existing && (
                                                <span className="ml-2 text-xs text-muted-foreground">
                                                    {existing.fileName} &middot; {isMapped ? `${existing.fields.length} fields mapped` : 'not mapped yet'}
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex shrink-0 items-center gap-2">
                                            {existing && (
                                                <button
                                                    type="button"
                                                    onClick={() => navigate(`/properties/${property._id}/invoice-templates/${existing._id}/map`)}
                                                    className={[
                                                        'rounded-full px-2.5 py-0.5 text-xs font-medium',
                                                        isMapped
                                                            ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                                            : 'bg-amber-50 text-amber-700 hover:bg-amber-100',
                                                    ].join(' ')}
                                                >
                                                    {isMapped ? 'Edit Mapping' : 'Map Fields'}
                                                </button>
                                            )}
                                            <input
                                                ref={(el) => { fileInputRefs.current[key] = el }}
                                                type="file"
                                                accept="application/pdf"
                                                className="hidden"
                                                onChange={(e) => {
                                                    const file = e.target.files?.[0]
                                                    e.target.value = ''
                                                    if (file) handleUploadTemplate(slot.kind, slot.currency, file)
                                                }}
                                            />
                                            <button
                                                type="button"
                                                disabled={isUploading}
                                                onClick={() => fileInputRefs.current[key]?.click()}
                                                className="flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground shadow-sm hover:border-ring disabled:opacity-50"
                                            >
                                                <Upload className="h-3.5 w-3.5" />
                                                {isUploading ? 'Uploading...' : existing ? 'Replace' : 'Upload'}
                                            </button>
                                        </div>
                                    </li>
                                )
                            })}
                        </ul>
                    )}
                </div>
                )}
            </div>
        </div>
    )
}

export default PropertyOverviewPage
