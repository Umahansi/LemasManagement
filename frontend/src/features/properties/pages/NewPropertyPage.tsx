import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSelectedProperty } from '../../../shared/SelectedPropertyContext'
import axios from 'axios'
import { BedDouble, ImagePlus, Minus, Plus, Trash2, X } from 'lucide-react'
import { createProperty, uploadCoverImage } from '../services/propertyService'
import PropertyTypeSelect from '../components/PropertyTypeSelect'
import { generateRoomNames, previewNames } from '../utils/roomNames'

// A room type and how many rooms of it the property has. Each room is still
// created as its own bookable record (bookings and the calendar are per room).
type RoomTypeRow = {
    type: string
    count: string
    pricePerNight: string
    // Optional first room name/number, e.g. "100" -> 100, 101, 102…
    firstName: string
}

const emptyRow = (type = ''): RoomTypeRow => ({ type, count: '1', pricePerNight: '', firstName: '' })

const ROOM_TYPE_SUGGESTIONS = ['Standard Room', 'Deluxe Room', 'Superior Room', 'Family Room', 'Suite', 'Cabana', 'Villa', 'Whole Bungalow', 'Dormitory']

const inputClass =
    'mt-1 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-ring disabled:bg-muted disabled:text-muted-foreground'

function NewPropertyPage() {
    const { refreshProperties } = useSelectedProperty()
    const navigate = useNavigate()
    const [name, setName] = useState('')
    const [location, setLocation] = useState('')
    const [type, setType] = useState('')
    const [mealPlanEnabled, setMealPlanEnabled] = useState(false)
    const [coverFile, setCoverFile] = useState<File | null>(null)
    const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null)
    const [rows, setRows] = useState<RoomTypeRow[]>([emptyRow()])
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        return () => {
            if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl)
        }
    }, [coverPreviewUrl])

    const totalRooms = rows.reduce((n, r) => n + (Math.floor(Number(r.count)) || 0), 0)
    const singleRoomProperty = rows.length === 1 && (Math.floor(Number(rows[0].count)) || 0) === 1

    // A property with a single room (a villa or bungalow) names it after the property.
    const namesFor = (row: RoomTypeRow) => {
        const count = Math.max(1, Math.floor(Number(row.count)) || 1)
        if (singleRoomProperty && !row.firstName.trim()) return [name.trim() || row.type.trim()]
        return generateRoomNames(count, row.type.trim(), row.firstName)
    }

    const updateRow = (index: number, field: keyof RoomTypeRow, value: string) =>
        setRows((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)))

    const stepCount = (index: number, delta: number) =>
        setRows((prev) =>
            prev.map((row, i) => (i === index ? { ...row, count: String(Math.max(1, (Math.floor(Number(row.count)) || 1) + delta)) } : row))
        )

    const removeRow = (index: number) => {
        const row = rows[index]
        if (row && (row.type.trim() || row.pricePerNight.trim()) && !window.confirm('Remove this room type?')) return
        setRows((prev) => prev.filter((_, i) => i !== index))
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
        if (rows.length === 0) return 'Add at least one room type.'
        if (rows.some((r) => !r.type.trim())) return 'Every room type needs a name.'
        if (rows.some((r) => !(Math.floor(Number(r.count)) >= 1))) return 'Every room type needs at least 1 room.'
        if (rows.some((r) => r.pricePerNight.trim() !== '' && Number(r.pricePerNight) < 0)) return 'Prices can’t be negative.'
        const types = rows.map((r) => r.type.trim().toLowerCase())
        if (new Set(types).size !== types.length) return 'Room type names must be different.'
        const allNames = rows.flatMap((r) => namesFor(r)).map((n) => n.toLowerCase())
        if (new Set(allNames).size !== allNames.length) return 'Two rooms would get the same name - change a starting room number.'
        if (totalRooms > 300) return 'That is more than 300 rooms - please check the counts.'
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
            // One room record per room. A property with a single room (a villa
            // or bungalow) names that room after the property itself.
            const unitsList = rows.flatMap((row) =>
                namesFor(row).map((roomName) => ({
                    name: roomName,
                    type: row.type.trim(),
                    // Optional - left empty, the rate is entered on each booking.
                    ...(Number(row.pricePerNight) > 0 ? { pricePerNight: Number(row.pricePerNight) } : {}),
                }))
            )

            const created = await createProperty({
                title: name.trim(),
                location: location.trim(),
                type: type.trim(),
                mealPlanEnabled,
                unitsList,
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
            // Straight to its settings: cover photo, room types and invoice templates.
            navigate(`/properties/${created._id}/settings`, { state: coverImageWarning ? { coverImageWarning } : undefined })
        } catch (err) {
            setError(axios.isAxiosError(err) && err.response?.data?.message ? err.response.data.message : 'Could not create the property. Please try again.')
        } finally {
            setSaving(false)
        }
    }

    return (
        <div className="h-full overflow-y-auto bg-card">
            <form onSubmit={handleSubmit} className="mx-auto grid max-w-5xl grid-cols-1 gap-6 p-4 sm:p-6 lg:grid-cols-2 lg:items-start">
                <div className="space-y-4 rounded-xl border border-border bg-card p-5">
                    <p className="text-sm font-semibold text-foreground">Property details</p>

                    <div>
                        <label className="text-sm font-medium text-foreground">Name</label>
                        <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-sm font-medium text-foreground">Location</label>
                        <input value={location} onChange={(e) => setLocation(e.target.value)} className={inputClass} />
                    </div>
                    <div>
                        <label className="text-sm font-medium text-foreground">Property type</label>
                        <PropertyTypeSelect value={type} onChange={setType} />
                    </div>

                    <div>
                        <label className="text-sm font-medium text-foreground">Cover image</label>
                        {coverPreviewUrl ? (
                            <div className="mt-1 flex items-center gap-3">
                                <img src={coverPreviewUrl} alt="Cover preview" className="h-20 w-28 rounded-lg object-cover" />
                                <div className="flex flex-col gap-1.5">
                                    <label className="cursor-pointer text-xs font-semibold text-primary hover:text-primary/80">
                                        Replace
                                        <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleCoverFileChange} />
                                    </label>
                                    <button type="button" onClick={handleRemoveCoverFile} className="flex items-center gap-1 text-xs font-semibold text-destructive hover:text-destructive/80">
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

                    <label className="flex items-center gap-2 text-sm font-medium text-foreground">
                        <input type="checkbox" checked={mealPlanEnabled} onChange={(e) => setMealPlanEnabled(e.target.checked)} className="h-4 w-4 rounded border-input accent-[var(--primary)]" />
                        Include meal plan options
                    </label>

                    {error && <p className="text-sm text-destructive">{error}</p>}

                    <div className="flex justify-end gap-3 pt-2">
                        <button type="button" onClick={() => navigate('/properties')} className="rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted">
                            Cancel
                        </button>
                        <button type="submit" disabled={saving} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
                            {saving ? 'Creating…' : 'Create property'}
                        </button>
                    </div>
                </div>

                <div className="space-y-4 rounded-xl border border-border bg-card p-5">
                    <div className="flex items-start justify-between gap-3">
                        <div>
                            <p className="text-sm font-semibold text-foreground">Room types</p>
                            <p className="mt-1 text-sm text-muted-foreground">
                                Add each room category, how many rooms it has, and (optionally) the first room number - e.g. 100 names them 100, 101, 102. Rooms can be renamed later in Property settings.
                            </p>
                        </div>
                        <span className="shrink-0 rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold text-secondary-foreground">
                            {totalRooms} {totalRooms === 1 ? 'room' : 'rooms'}
                        </span>
                    </div>

                    <datalist id="room-type-suggestions">
                        {ROOM_TYPE_SUGGESTIONS.map((s) => (
                            <option key={s} value={s} />
                        ))}
                    </datalist>

                    <div className="space-y-3">
                        {rows.map((row, index) => {
                            const preview = row.type.trim() ? namesFor(row) : []
                            return (
                                <div key={index} className="rounded-lg border border-border p-3">
                                    <div className="grid grid-cols-2 items-end gap-3">
                                        <div>
                                            <label className="block truncate text-xs font-medium text-muted-foreground">Room type</label>
                                            <input
                                                value={row.type}
                                                onChange={(e) => updateRow(index, 'type', e.target.value)}
                                                list="room-type-suggestions"
                                                placeholder="e.g. Deluxe Room"
                                                className={inputClass}
                                            />
                                        </div>
                                        <div>
                                            <label className="block truncate text-xs font-medium text-muted-foreground">Rooms</label>
                                            <div className="mt-1 flex h-[38px] items-center rounded-lg border border-input bg-card">
                                                <button type="button" onClick={() => stepCount(index, -1)} aria-label="Fewer rooms" className="flex h-full w-9 items-center justify-center text-primary hover:bg-muted">
                                                    <Minus className="h-3.5 w-3.5" />
                                                </button>
                                                <input
                                                    type="number"
                                                    min={1}
                                                    value={row.count}
                                                    onChange={(e) => updateRow(index, 'count', e.target.value)}
                                                    aria-label="Number of rooms"
                                                    className="h-full min-w-0 flex-1 bg-transparent text-center text-sm font-semibold text-foreground outline-none"
                                                />
                                                <button type="button" onClick={() => stepCount(index, 1)} aria-label="More rooms" className="flex h-full w-9 items-center justify-center text-primary hover:bg-muted">
                                                    <Plus className="h-3.5 w-3.5" />
                                                </button>
                                            </div>
                                        </div>
                                        <div>
                                            <label className="block truncate text-xs font-medium text-muted-foreground">
                                                Price / night <span className="font-normal">(optional)</span>
                                            </label>
                                            <input type="number" min={0} value={row.pricePerNight} onChange={(e) => updateRow(index, 'pricePerNight', e.target.value)} placeholder="Set on each booking" className={inputClass} />
                                        </div>
                                        <div>
                                            <label className="block truncate text-xs font-medium text-muted-foreground">
                                                First room no. <span className="font-normal">(optional)</span>
                                            </label>
                                            <input
                                                value={row.firstName}
                                                onChange={(e) => updateRow(index, 'firstName', e.target.value)}
                                                placeholder="e.g. 100"
                                                title="Rooms are numbered from here, e.g. 100 -> 100, 101, 102. Leave empty to name them after the room type."
                                                className={inputClass}
                                            />
                                        </div>
                                    </div>
                                    <div className="mt-2 flex items-center justify-between gap-2">
                                        <p className="flex min-w-0 items-center gap-1.5 truncate text-xs text-muted-foreground">
                                            <BedDouble className="h-3.5 w-3.5 shrink-0" />
                                            {preview.length === 0 ? 'Name the room type to see its rooms' : previewNames(preview)}
                                        </p>
                                        {rows.length > 1 && (
                                            <button type="button" onClick={() => removeRow(index)} aria-label="Remove room type" className="rounded-md border border-border p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
                                                <X className="h-3.5 w-3.5" />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            )
                        })}
                    </div>

                    <button
                        type="button"
                        onClick={() => setRows((prev) => [...prev, emptyRow()])}
                        className="flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground shadow-sm hover:bg-muted"
                    >
                        <Plus className="h-4 w-4" />
                        Add room type
                    </button>
                </div>
            </form>
        </div>
    )
}

export default NewPropertyPage
