import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, X, Check, RefreshCw } from 'lucide-react'
import { createProperty } from '../services/propertyService'
import { createUnit } from '../services/unitService'

// Villas/bungalows are always sold as one whole property - a single "Whole
// Property" unit is created for them instead of a free-form room list.
// Mirrors the backend's propertyTypeNeedsUnits in unitRoute.ts.
const isWholePropertyType = (type: string): boolean => {
    const lower = type.toLowerCase()
    return lower.includes('villa') || lower.includes('bungalow')
}

type UnitRowStatus = 'pending' | 'saving' | 'done' | 'error'

type UnitRow = {
    name: string
    capacity: string
    pricePerNight: string
    icalUrl: string
    status: UnitRowStatus
    error?: string
}

const emptyRow = (name = ''): UnitRow => ({ name, capacity: '', pricePerNight: '', icalUrl: '', status: 'pending' })

function NewPropertyPage() {
    const navigate = useNavigate()
    const [title, setTitle] = useState('')
    const [location, setLocation] = useState('')
    const [description, setDescription] = useState('')
    const [type, setType] = useState('')
    const [price, setPrice] = useState('')
    const [status, setStatus] = useState('Available')
    const [icalUrl, setIcalUrl] = useState('')
    const [unitRows, setUnitRows] = useState<UnitRow[]>([emptyRow()])
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [createdPropertyId, setCreatedPropertyId] = useState<string | null>(null)

    const wholeProperty = isWholePropertyType(type)
    const isLocked = Boolean(createdPropertyId)

    // Keep the units list in sync with the whole-property heuristic, but only
    // before the property is actually created - once units start saving,
    // changing the type field shouldn't disturb in-flight/retry state.
    useEffect(() => {
        if (isLocked) return
        if (wholeProperty) {
            setUnitRows([emptyRow('Whole Property')])
        } else {
            setUnitRows((prev) => (prev.length === 1 && prev[0].name === 'Whole Property' ? [emptyRow()] : prev))
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wholeProperty, isLocked])

    useEffect(() => {
        if (createdPropertyId && unitRows.length > 0 && unitRows.every((r) => r.status === 'done')) {
            navigate(`/properties/${createdPropertyId}`)
        }
    }, [unitRows, createdPropertyId, navigate])

    const updateRow = (index: number, field: keyof Omit<UnitRow, 'status' | 'error'>, value: string) => {
        setUnitRows((prev) =>
            prev.map((row, i) =>
                i === index ? { ...row, [field]: value, status: row.status === 'error' ? 'pending' : row.status, error: undefined } : row
            )
        )
    }

    const addRow = () => setUnitRows((prev) => [...prev, emptyRow()])

    const removeRow = (index: number) => setUnitRows((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev))

    const validateUnitRows = (): string | null => {
        if (unitRows.some((r) => !r.name.trim())) return 'Every unit needs a name.'
        const names = unitRows.map((r) => r.name.trim().toLowerCase())
        if (new Set(names).size !== names.length) return 'Unit names must be unique.'
        return null
    }

    const createRow = async (propertyId: string, index: number, row: UnitRow) => {
        try {
            await createUnit(propertyId, row.name.trim(), {
                capacity: row.capacity ? Number(row.capacity) : undefined,
                pricePerNight: row.pricePerNight ? Number(row.pricePerNight) : undefined,
                icalUrl: row.icalUrl.trim() || undefined,
            })
            setUnitRows((prev) => prev.map((r, i) => (i === index ? { ...r, status: 'done', error: undefined } : r)))
        } catch {
            setUnitRows((prev) =>
                prev.map((r, i) => (i === index ? { ...r, status: 'error', error: 'Could not create this unit - the name may already be in use.' } : r))
            )
        }
    }

    const createAllUnits = async (propertyId: string, rows: UnitRow[]) => {
        const pending = rows.map((row, index) => ({ row, index })).filter(({ row }) => row.status !== 'done')
        setUnitRows((prev) => prev.map((r) => (r.status !== 'done' ? { ...r, status: 'saving' } : r)))
        await Promise.allSettled(pending.map(({ row, index }) => createRow(propertyId, index, row)))
    }

    const retryRow = async (index: number) => {
        if (!createdPropertyId) return
        setUnitRows((prev) => prev.map((r, i) => (i === index ? { ...r, status: 'saving' } : r)))
        await createRow(createdPropertyId, index, unitRows[index])
    }

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault()
        if (isLocked) return
        if (!title.trim() || !location.trim() || !description.trim() || !price) {
            setError('Title, location, description, and price are required.')
            return
        }
        const unitError = validateUnitRows()
        if (unitError) {
            setError(unitError)
            return
        }

        setSaving(true)
        setError(null)
        try {
            const created = await createProperty({
                title: title.trim(),
                location: location.trim(),
                description: description.trim(),
                type: type.trim(),
                price: Number(price),
                units: unitRows.length,
                status: status.trim(),
                icalUrl: icalUrl.trim() || undefined,
                images: [],
                manageUnitsManually: true,
            })
            setCreatedPropertyId(created._id)
            await createAllUnits(created._id, unitRows)
        } catch {
            setError('Could not create the property. Please try again.')
        } finally {
            setSaving(false)
        }
    }

    const hasFailedRows = unitRows.some((r) => r.status === 'error')
    const inputClass =
        'mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-emerald-500 disabled:bg-slate-50 disabled:text-slate-400'

    return (
        <div className="mx-auto max-w-2xl p-6">
            <h1 className="text-xl font-semibold text-slate-900">New Property</h1>
            <p className="mt-1 text-sm text-slate-500">
                After creating the property, you'll be able to upload its invoice/proforma template PDFs and map their
                fields from the property's overview page.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4 rounded-xl border border-slate-200 bg-white p-5">
                <div>
                    <label className="text-sm font-medium text-slate-700">Title</label>
                    <input
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        disabled={isLocked}
                        className={inputClass}
                    />
                </div>

                <div>
                    <label className="text-sm font-medium text-slate-700">Location</label>
                    <input
                        value={location}
                        onChange={(e) => setLocation(e.target.value)}
                        disabled={isLocked}
                        className={inputClass}
                    />
                </div>

                <div>
                    <label className="text-sm font-medium text-slate-700">Description</label>
                    <textarea
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        rows={3}
                        disabled={isLocked}
                        className={inputClass}
                    />
                </div>

                <div className="grid grid-cols-2 gap-4">
                    <div>
                        <label className="text-sm font-medium text-slate-700">Type</label>
                        <input
                            value={type}
                            onChange={(e) => setType(e.target.value)}
                            placeholder="e.g. Villa, Cabana, Room"
                            disabled={isLocked}
                            className={inputClass}
                        />
                    </div>
                    <div>
                        <label className="text-sm font-medium text-slate-700">Status</label>
                        <input
                            value={status}
                            onChange={(e) => setStatus(e.target.value)}
                            disabled={isLocked}
                            className={inputClass}
                        />
                    </div>
                </div>

                <div>
                    <label className="text-sm font-medium text-slate-700">Price / night</label>
                    <input
                        type="number"
                        min={0}
                        value={price}
                        onChange={(e) => setPrice(e.target.value)}
                        disabled={isLocked}
                        className={inputClass}
                    />
                </div>

                <div>
                    <label className="text-sm font-medium text-slate-700">Legacy property-wide iCal URL (optional)</label>
                    <input
                        value={icalUrl}
                        onChange={(e) => setIcalUrl(e.target.value)}
                        placeholder="Only needed if this property doesn't use the per-unit iCal URLs below"
                        disabled={isLocked}
                        className={inputClass}
                    />
                </div>

                {error && <p className="text-sm text-red-600">{error}</p>}

                {!isLocked && (
                    <div className="flex justify-end gap-3 pt-2">
                        <button
                            type="button"
                            onClick={() => navigate('/properties')}
                            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:border-slate-400"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                            {saving ? 'Creating...' : 'Create Property'}
                        </button>
                    </div>
                )}
            </form>

            <div className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-sm font-semibold text-slate-900">Units</p>
                <p className="mt-1 text-sm text-slate-500">
                    {wholeProperty
                        ? 'Villas and bungalows are always sold as one whole property.'
                        : 'Add each independently-bookable room/unit, with its own Booking.com iCal URL if it has one.'}
                </p>

                <div className="mt-4 space-y-3">
                    {unitRows.map((row, index) => (
                        <div key={index} className="rounded-lg border border-slate-200 p-3">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div>
                                    <label className="text-xs font-medium text-slate-600">Unit Name</label>
                                    <input
                                        value={row.name}
                                        onChange={(e) => updateRow(index, 'name', e.target.value)}
                                        disabled={wholeProperty || row.status === 'done' || row.status === 'saving'}
                                        className={inputClass}
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-medium text-slate-600">Capacity</label>
                                    <input
                                        type="number"
                                        min={0}
                                        value={row.capacity}
                                        onChange={(e) => updateRow(index, 'capacity', e.target.value)}
                                        disabled={row.status === 'done' || row.status === 'saving'}
                                        className={inputClass}
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-medium text-slate-600">Price Per Night</label>
                                    <input
                                        type="number"
                                        min={0}
                                        value={row.pricePerNight}
                                        onChange={(e) => updateRow(index, 'pricePerNight', e.target.value)}
                                        disabled={row.status === 'done' || row.status === 'saving'}
                                        className={inputClass}
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-medium text-slate-600">Booking.com iCal URL</label>
                                    <input
                                        value={row.icalUrl}
                                        onChange={(e) => updateRow(index, 'icalUrl', e.target.value)}
                                        placeholder="Optional - pasted from Booking.com"
                                        disabled={row.status === 'done' || row.status === 'saving'}
                                        className={inputClass}
                                    />
                                </div>
                            </div>

                            <div className="mt-2 flex items-center justify-between">
                                <div>
                                    {row.status === 'saving' && <span className="text-xs text-slate-400">Saving...</span>}
                                    {row.status === 'done' && (
                                        <span className="flex items-center gap-1 text-xs font-medium text-emerald-600">
                                            <Check className="h-3.5 w-3.5" /> Created
                                        </span>
                                    )}
                                    {row.status === 'error' && <span className="text-xs text-red-600">{row.error}</span>}
                                </div>
                                <div className="flex items-center gap-2">
                                    {row.status === 'error' && (
                                        <button
                                            type="button"
                                            onClick={() => retryRow(index)}
                                            className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-slate-400"
                                        >
                                            <RefreshCw className="h-3.5 w-3.5" /> Retry
                                        </button>
                                    )}
                                    {!wholeProperty && !isLocked && unitRows.length > 1 && (
                                        <button
                                            type="button"
                                            onClick={() => removeRow(index)}
                                            className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-500 hover:border-slate-400"
                                        >
                                            <X className="h-3.5 w-3.5" />
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    ))}
                </div>

                {!wholeProperty && !isLocked && (
                    <button
                        type="button"
                        onClick={addRow}
                        className="mt-3 flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:border-slate-400"
                    >
                        <Plus className="h-4 w-4" />
                        Add Unit
                    </button>
                )}

                {isLocked && (
                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4">
                        <p className="text-xs text-slate-500">
                            {hasFailedRows
                                ? 'Some units failed to create - retry them, or continue and finish setting them up later.'
                                : 'Saving units...'}
                        </p>
                        <button
                            type="button"
                            onClick={() => navigate(`/properties/${createdPropertyId}`)}
                            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                        >
                            Continue to Property
                        </button>
                    </div>
                )}
            </div>
        </div>
    )
}

export default NewPropertyPage
