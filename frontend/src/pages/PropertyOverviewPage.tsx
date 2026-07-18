import { useEffect, useRef, useState } from 'react'
import { useNavigate, useOutletContext } from 'react-router-dom'
import { Copy, Check, Plus, Upload } from 'lucide-react'
import type { PropertyDetailContext } from '../components/PropertyDetailLayout'
import { getUnits, createUnit, createUnitsBulk, updateUnit, type Unit } from '../services/unitService'
import { getTemplates, uploadTemplate, type InvoiceTemplate, type InvoiceTemplateKind, type InvoiceTemplateCurrency } from '../services/invoiceTemplateService'

const TEMPLATE_SLOTS: { kind: InvoiceTemplateKind; currency: InvoiceTemplateCurrency; label: string }[] = [
    { kind: 'invoice', currency: 'LKR', label: 'Invoice - LKR' },
    { kind: 'invoice', currency: 'USD', label: 'Invoice - USD' },
    { kind: 'proforma', currency: 'LKR', label: 'Proforma - LKR' },
    { kind: 'proforma', currency: 'USD', label: 'Proforma - USD' },
]

function PropertyOverviewPage() {
    const { property } = useOutletContext<PropertyDetailContext>()
    const navigate = useNavigate()
    const [copied, setCopied] = useState(false)
    const [copiedUnitId, setCopiedUnitId] = useState<string | null>(null)
    const [units, setUnits] = useState<Unit[]>([])
    const [unitsLoading, setUnitsLoading] = useState(true)
    const [newUnitName, setNewUnitName] = useState('')
    const [bulkCount, setBulkCount] = useState('')
    const [unitsError, setUnitsError] = useState<string | null>(null)
    const showUnits = Boolean(property)

    const [templates, setTemplates] = useState<InvoiceTemplate[]>([])
    const [templatesLoading, setTemplatesLoading] = useState(true)
    const [uploadingSlot, setUploadingSlot] = useState<string | null>(null)
    const [templatesError, setTemplatesError] = useState<string | null>(null)
    const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({})

    useEffect(() => {
        if (!property || !showUnits) return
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
    }, [property, showUnits])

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
        return <div className="p-6 text-sm text-slate-500">Property not found.</div>
    }

    const exportUrl = `${import.meta.env.VITE_API_URL}/properties/${property._id}/ical-export.ics`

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
        <div className="p-6">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Type</p>
                    <p className="mt-2 text-lg font-semibold text-slate-900">{property.type ?? 'N/A'}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Price</p>
                    <p className="mt-2 text-lg font-semibold text-slate-900">
                        {property.price !== undefined ? `$${property.price}` : 'N/A'}
                    </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Units</p>
                    <p className="mt-2 text-lg font-semibold text-slate-900">{property.units ?? 'N/A'}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Status</p>
                    <p className="mt-2 text-lg font-semibold text-slate-900">{property.status ?? 'N/A'}</p>
                </div>
            </div>

            <div className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-sm font-semibold text-slate-900">Description</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                    {property.description ?? 'No description available for this property.'}
                </p>
            </div>

            {showUnits && (
            <div className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-sm font-semibold text-slate-900">Units</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                    Each unit (e.g. "Cabana 1", "Room 101") can be booked independently - a date only becomes fully closed once every Active unit is taken.
                </p>

                {unitsLoading ? (
                    <p className="mt-3 text-sm text-slate-400">Loading units...</p>
                ) : units.length === 0 ? (
                    <p className="mt-3 text-sm text-slate-400">No units yet - add one below.</p>
                ) : (
                    <ul className="mt-3 space-y-2">
                        {units.map((unit) => (
                            <li
                                key={unit._id}
                                className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-medium text-slate-800">
                                        {unit.name}
                                        {(unit.capacity || unit.pricePerNight) && (
                                            <span className="ml-2 text-xs font-normal text-slate-500">
                                                {unit.capacity ? `${unit.capacity} guests` : null}
                                                {unit.capacity && unit.pricePerNight ? ' · ' : null}
                                                {unit.pricePerNight ? `$${unit.pricePerNight}/night` : null}
                                            </span>
                                        )}
                                    </span>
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
                                </div>
                                <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                                    <input
                                        readOnly
                                        value={unitExportUrl(unit._id)}
                                        onFocus={(e) => e.target.select()}
                                        className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600 outline-none"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => handleCopyUnitUrl(unit._id)}
                                        className="flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:border-slate-400"
                                    >
                                        {copiedUnitId === unit._id ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                                        {copiedUnitId === unit._id ? 'Copied' : 'Copy'}
                                    </button>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}

                {unitsError && (
                    <p className="mt-3 text-sm text-red-600">{unitsError}</p>
                )}

                <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                    <div className="flex flex-1 gap-2">
                        <input
                            value={newUnitName}
                            onChange={(e) => setNewUnitName(e.target.value)}
                            placeholder="Unit name (e.g. Cabana 3)"
                            className="w-full min-w-0 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-emerald-500"
                        />
                        <button
                            type="button"
                            onClick={handleAddUnit}
                            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:border-slate-400"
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
                            className="w-24 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-emerald-500"
                        />
                        <button
                            type="button"
                            onClick={handleAddBulk}
                            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:border-slate-400"
                        >
                            Add Multiple
                        </button>
                    </div>
                </div>
            </div>
            )}

            <div className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-sm font-semibold text-slate-900">Booking.com Calendar Sync</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                    Paste this link into Booking.com's Extranet under <span className="font-medium">Rates &amp; Availability → Sync Calendars → Import calendar</span> so
                    manual bookings made here automatically block those dates on Booking.com. Booking.com re-checks this link every few hours, so updates aren't instant.
                </p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input
                        readOnly
                        value={exportUrl}
                        onFocus={(e) => e.target.select()}
                        className="w-full min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700 outline-none"
                    />
                    <button
                        type="button"
                        onClick={handleCopy}
                        className="flex shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:border-slate-400"
                    >
                        {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                        {copied ? 'Copied' : 'Copy'}
                    </button>
                </div>
            </div>

            <div className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-sm font-semibold text-slate-900">Invoice Templates</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                    Upload this property's own invoice/proforma PDF template for each currency it uses, then click on the
                    preview to mark where each field (guest name, dates, totals, etc.) goes. Invoices generate straight
                    from that mapping - no code changes needed for a new property or a new template layout.
                </p>

                {templatesError && <p className="mt-3 text-sm text-red-600">{templatesError}</p>}

                {templatesLoading ? (
                    <p className="mt-3 text-sm text-slate-400">Loading templates...</p>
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
                                    className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between"
                                >
                                    <div>
                                        <span className="font-medium text-slate-800">{slot.label}</span>
                                        {existing && (
                                            <span className="ml-2 text-xs text-slate-500">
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
                                            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:border-slate-400 disabled:opacity-50"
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
        </div>
    )
}

export default PropertyOverviewPage