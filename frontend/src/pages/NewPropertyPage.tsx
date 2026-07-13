import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { createProperty } from '../services/propertyService'

function NewPropertyPage() {
    const navigate = useNavigate()
    const [title, setTitle] = useState('')
    const [location, setLocation] = useState('')
    const [description, setDescription] = useState('')
    const [type, setType] = useState('')
    const [price, setPrice] = useState('')
    const [units, setUnits] = useState('1')
    const [status, setStatus] = useState('Available')
    const [icalUrl, setIcalUrl] = useState('')
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault()
        if (!title.trim() || !location.trim() || !description.trim() || !price || !units) {
            setError('Title, location, description, price, and units are required.')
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
                units: Number(units),
                status: status.trim(),
                icalUrl: icalUrl.trim() || undefined,
                images: [],
            })
            navigate(`/properties/${created._id}`)
        } catch {
            setError('Could not create the property. Please try again.')
            setSaving(false)
        }
    }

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
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-emerald-500"
                    />
                </div>

                <div>
                    <label className="text-sm font-medium text-slate-700">Location</label>
                    <input
                        value={location}
                        onChange={(e) => setLocation(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-emerald-500"
                    />
                </div>

                <div>
                    <label className="text-sm font-medium text-slate-700">Description</label>
                    <textarea
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        rows={3}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-emerald-500"
                    />
                </div>

                <div className="grid grid-cols-2 gap-4">
                    <div>
                        <label className="text-sm font-medium text-slate-700">Type</label>
                        <input
                            value={type}
                            onChange={(e) => setType(e.target.value)}
                            placeholder="e.g. Villa, Cabana, Room"
                            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-emerald-500"
                        />
                    </div>
                    <div>
                        <label className="text-sm font-medium text-slate-700">Status</label>
                        <input
                            value={status}
                            onChange={(e) => setStatus(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-emerald-500"
                        />
                    </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                    <div>
                        <label className="text-sm font-medium text-slate-700">Price / night</label>
                        <input
                            type="number"
                            min={0}
                            value={price}
                            onChange={(e) => setPrice(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-emerald-500"
                        />
                    </div>
                    <div>
                        <label className="text-sm font-medium text-slate-700">Units</label>
                        <input
                            type="number"
                            min={1}
                            value={units}
                            onChange={(e) => setUnits(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-emerald-500"
                        />
                        <p className="mt-1 text-xs text-slate-400">Ignored for villas/bungalows - always sold as one whole property.</p>
                    </div>
                </div>

                <div>
                    <label className="text-sm font-medium text-slate-700">iCal URL (optional)</label>
                    <input
                        value={icalUrl}
                        onChange={(e) => setIcalUrl(e.target.value)}
                        placeholder="For syncing bookings from an external calendar"
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-emerald-500"
                    />
                </div>

                {error && <p className="text-sm text-red-600">{error}</p>}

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
            </form>
        </div>
    )
}

export default NewPropertyPage
