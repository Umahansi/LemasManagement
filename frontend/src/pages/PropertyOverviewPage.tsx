import { useOutletContext } from 'react-router-dom'
import type { PropertyDetailContext } from '../components/PropertyDetailLayout'

function PropertyOverviewPage() {
    const { property } = useOutletContext<PropertyDetailContext>()

    if (!property) {
        return <div className="p-6 text-sm text-slate-500">Property not found.</div>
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
        </div>
    )
}

export default PropertyOverviewPage