import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSelectedProperty } from '../../../shared/SelectedPropertyContext'
import axios from 'axios'
import { Plus, X, ImagePlus, Trash2 } from 'lucide-react'
import { createProperty, uploadCoverImage } from '../services/propertyService'
import PropertyTypeSelect from '../components/PropertyTypeSelect'

type UnitRow = {
    name: string
    type: string
    pricePerNight: string
    icalUrl: string
}

const emptyRow = (name = '', type = ''): UnitRow => ({ name, type, pricePerNight: '', icalUrl: '' })

const inputClass =
    'mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm text-foreground outline-none focus:border-ring disabled:bg-muted disabled:text-muted-foreground'

function NewPropertyPage() {
    const { refreshProperties } = useSelectedProperty()
    const navigate = useNavigate()
    const [name, setName] = useState('')
    const [location, setLocation] = useState('')
    const [type, setType] = useState('')
    const [unitCount, setUnitCount] = useState('1')
    const [icalUrl, setIcalUrl] = useState('')
    const [mealPlanEnabled, setMealPlanEnabled] = useState(false)
    const [coverFile, setCoverFile] = useState<File | null>(null)
    const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null)
    const [unitRows, setUnitRows] = useState<UnitRow[]>([emptyRow()])
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const isSingleUnit = unitRows.length === 1

    // Single-unit special case: mirror the property's own Name/Type live into
    // the one unit row for as long as there's exactly one. Bails out early
    // (returns the same array reference) when nothing actually changed, so
    // this can't loop with the row-count effect below.
    useEffect(() => {
        if (!isSingleUnit) return
        setUnitRows((prev) => {
            if (prev.length !== 1) return prev
            const row = prev[0]
            if (row.name === name && row.type === type) return prev
            return [{ ...row, name, type }]
        })
    }, [name, type, isSingleUnit])

    useEffect(() => {
        return () => {
            if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl)
        }
    }, [coverPreviewUrl])

    const handleUnitCountChange = (rawValue: string) => {
        setUnitCount(rawValue)
        const parsed = Math.max(1, Math.floor(Number(rawValue)) || 1)
        setUnitRows((prev) => {
            if (parsed === prev.length) return prev
            if (parsed > prev.length) {
                return [...prev, ...Array.from({ length: parsed - prev.length }, () => emptyRow())]
            }
            const removed = prev.slice(parsed)
            const hasData = removed.some((r) => r.name.trim() || r.pricePerNight.trim() || r.icalUrl.trim() || r.type.trim())
            if (hasData && !window.confirm(`Remove ${removed.length} unit row(s)? Details you've entered for them will be lost.`)) {
                setUnitCount(String(prev.length))
                return prev
            }
            return prev.slice(0, parsed)
        })
    }

    const removeRow = (index: number) => {
        const row = unitRows[index]
        if (row && (row.name.trim() || row.pricePerNight.trim() || row.icalUrl.trim() || row.type.trim())) {
            if (!window.confirm('Remove this unit row? Details you\'ve entered for it will be lost.')) return
        }
        setUnitRows((prev) => {
            const next = prev.filter((_, i) => i !== index)
            setUnitCount(String(next.length))
            return next
        })
    }

    const addRow = () => {
        setUnitRows((prev) => {
            const next = [...prev, emptyRow()]
            setUnitCount(String(next.length))
            return next
        })
    }

    const updateRow = (index: number, field: keyof UnitRow, value: string) => {
        setUnitRows((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)))
    }

    const handleCoverFileChange = (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl)
        setCoverFile(file)
        setCoverPreviewUrl(URL.createObjectURL(file))
    }

    const handleRemoveCoverFile = () => {
        if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl)
        setCoverFile(null)
        setCoverPreviewUrl(null)
    }

    const validateForm = (): string | null => {
        if (!name.trim()) return 'Property name is required.'
        if (!location.trim()) return 'Location is required.'
        if (!type.trim()) return 'Property type is required.'
        if (unitRows.some((r) => !r.name.trim())) return 'Every unit needs a name.'
        if (unitRows.some((r) => !r.pricePerNight || Number(r.pricePerNight) <= 0)) return 'Every unit needs a price greater than 0.'
        const names = unitRows.map((r) => r.name.trim().toLowerCase())
        if (new Set(names).size !== names.length) return 'Unit names must be unique.'
        return null
    }

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault()
        const validationError = validateForm()
        if (validationError) {
            setError(validationError)
            return
        }

        setSaving(true)
        setError(null)
        try {
            const created = await createProperty({
                title: name.trim(),
                location: location.trim(),
                type: type.trim(),
                icalUrl: icalUrl.trim() || undefined,
                mealPlanEnabled,
                unitsList: unitRows.map((row) => ({
                    name: row.name.trim(),
                    type: row.type.trim() || undefined,
                    pricePerNight: Number(row.pricePerNight),
                    icalUrl: row.icalUrl.trim() || undefined,
                })),
            })

            let coverImageWarning: string | undefined
            if (coverFile) {
                try {
                    await uploadCoverImage(created._id, coverFile)
                } catch {
                    coverImageWarning = 'Property created, but the cover image failed to upload. You can add one from the property page.'
                }
            }

            await refreshProperties()
            navigate(`/properties/${created._id}`, { state: coverImageWarning ? { coverImageWarning } : undefined })
        } catch (err) {
            if (axios.isAxiosError(err) && err.response?.data?.message) {
                setError(err.response.data.message)
            } else {
                setError('Could not create the property. Please try again.')
            }
        } finally {
            setSaving(false)
        }
    }

    return (
        <div className="mx-auto max-w-5xl p-6">
            <h1 className="text-xl font-semibold text-foreground">New Property</h1>
            <p className="mt-1 text-sm text-muted-foreground">
                After creating the property, you'll be able to upload its invoice/proforma template PDFs and map their
                fields from the property's overview page.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
                <div className="space-y-4 rounded-xl border border-border bg-card p-5">
                    <p className="text-sm font-semibold text-foreground">Property Details</p>

                    <div>
                        <label className="text-sm font-medium text-foreground">Name</label>
                        <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
                    </div>

                    <div>
                        <label className="text-sm font-medium text-foreground">Location</label>
                        <input value={location} onChange={(e) => setLocation(e.target.value)} className={inputClass} />
                    </div>

                    <div>
                        <label className="text-sm font-medium text-foreground">Property Type</label>
                        <PropertyTypeSelect value={type} onChange={setType} />
                    </div>

                    <div>
                        <label className="text-sm font-medium text-foreground">Number of Units</label>
                        <input
                            type="number"
                            min={1}
                            value={unitCount}
                            onChange={(e) => handleUnitCountChange(e.target.value)}
                            className={inputClass}
                        />
                    </div>

                    <div>
                        <label className="text-sm font-medium text-foreground">Cover Image</label>
                        {coverPreviewUrl ? (
                            <div className="mt-1 flex items-center gap-3">
                                <img src={coverPreviewUrl} alt="Cover preview" className="h-20 w-28 rounded-lg object-cover" />
                                <div className="flex flex-col gap-1.5">
                                    <label className="cursor-pointer text-xs font-semibold text-primary hover:text-primary/80">
                                        Replace
                                        <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleCoverFileChange} />
                                    </label>
                                    <button
                                        type="button"
                                        onClick={handleRemoveCoverFile}
                                        className="flex items-center gap-1 text-xs font-semibold text-destructive hover:text-destructive/80"
                                    >
                                        <Trash2 className="h-3.5 w-3.5" /> Remove
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <label className="mt-1 flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted px-3 py-6 text-sm text-muted-foreground hover:border-primary hover:text-primary">
                                <ImagePlus className="h-4 w-4" />
                                Upload a cover photo (JPG, PNG, or WEBP)
                                <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleCoverFileChange} />
                            </label>
                        )}
                    </div>

                    <div>
                        <label className="text-sm font-medium text-foreground">Legacy property-wide iCal URL (optional)</label>
                        <input
                            value={icalUrl}
                            onChange={(e) => setIcalUrl(e.target.value)}
                            placeholder="Only needed if this property doesn't use the per-unit iCal URLs"
                            className={inputClass}
                        />
                    </div>

                    <label className="flex items-center gap-2 text-sm font-medium text-foreground">
                        <input
                            type="checkbox"
                            checked={mealPlanEnabled}
                            onChange={(e) => setMealPlanEnabled(e.target.checked)}
                            className="h-4 w-4 rounded border-input"
                        />
                        Include meal plan options
                    </label>

                    {error && <p className="text-sm text-destructive">{error}</p>}

                    <div className="flex justify-end gap-3 pt-2">
                        <button
                            type="button"
                            onClick={() => navigate('/properties')}
                            className="rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:border-ring"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                        >
                            {saving ? 'Creating...' : 'Create Property'}
                        </button>
                    </div>
                </div>

                <div className="space-y-4 rounded-xl border border-border bg-card p-5">
                    <div>
                        <p className="text-sm font-semibold text-foreground">Units</p>
                        <p className="mt-1 text-sm text-muted-foreground">
                            {isSingleUnit
                                ? 'This property has one unit - its name and type are auto-filled from the property details.'
                                : 'Add each independently-bookable room/unit, with its own Booking.com iCal URL if it has one.'}
                        </p>
                    </div>

                    <div className="space-y-3">
                        {unitRows.map((row, index) => (
                            <div key={index} className="rounded-lg border border-border p-3">
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                    <div>
                                        <label className="text-xs font-medium text-muted-foreground">Unit Name</label>
                                        <input
                                            value={row.name}
                                            onChange={(e) => updateRow(index, 'name', e.target.value)}
                                            disabled={isSingleUnit}
                                            className={inputClass}
                                        />
                                        {isSingleUnit && (
                                            <p className="mt-1 text-[11px] text-muted-foreground">
                                                Auto-filled from property details - this property has one unit.
                                            </p>
                                        )}
                                    </div>
                                    <div>
                                        <label className="text-xs font-medium text-muted-foreground">Unit Type</label>
                                        <PropertyTypeSelect
                                            value={row.type}
                                            onChange={(value) => updateRow(index, 'type', value)}
                                            disabled={isSingleUnit}
                                        />
                                    </div>
                                    <div>
                                        <label className="text-xs font-medium text-muted-foreground">Price Per Night</label>
                                        <input
                                            type="number"
                                            min={0}
                                            value={row.pricePerNight}
                                            onChange={(e) => updateRow(index, 'pricePerNight', e.target.value)}
                                            className={inputClass}
                                        />
                                    </div>
                                    <div>
                                        <label className="text-xs font-medium text-muted-foreground">Booking.com iCal URL</label>
                                        <input
                                            value={row.icalUrl}
                                            onChange={(e) => updateRow(index, 'icalUrl', e.target.value)}
                                            placeholder="Optional - pasted from Booking.com"
                                            className={inputClass}
                                        />
                                    </div>
                                </div>

                                {!isSingleUnit && unitRows.length > 1 && (
                                    <div className="mt-2 flex justify-end">
                                        <button
                                            type="button"
                                            onClick={() => removeRow(index)}
                                            className="rounded-lg border border-border bg-card p-1.5 text-muted-foreground hover:border-ring"
                                        >
                                            <X className="h-3.5 w-3.5" />
                                        </button>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>

                    {!isSingleUnit && (
                        <button
                            type="button"
                            onClick={addRow}
                            className="flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground shadow-sm hover:border-ring"
                        >
                            <Plus className="h-4 w-4" />
                            Add Unit
                        </button>
                    )}
                </div>
            </form>
        </div>
    )
}

export default NewPropertyPage
