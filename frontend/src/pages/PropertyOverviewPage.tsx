import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Copy, Check } from 'lucide-react'
import type { PropertyDetailContext } from '../components/PropertyDetailLayout'

function PropertyOverviewPage() {
    const { property } = useOutletContext<PropertyDetailContext>()
    const [copied, setCopied] = useState(false)

    if (!property) {
        return <div className="p-6 text-sm text-slate-500">Property not found.</div>
    }

    const exportUrl = `${import.meta.env.VITE_API_URL}/properties/${property._id}/ical-export.ics`

    const handleCopy = async () => {
        await navigator.clipboard.writeText(exportUrl)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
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
        </div>
    )
}

export default PropertyOverviewPage