import { useEffect, useMemo, useState } from 'react'
import { Outlet, useParams } from 'react-router-dom'
import { getProperties } from '../services/propertyService'
import PropertyDetailTabs from './PropertyDetailTabs'

type Property = {
    _id: string
    title: string
    location: string
    description?: string
    rating?: number
    type?: string
    price?: number
    units?: number
    status?: string
    images?: string[]
}

export type PropertyDetailContext = {
    property: Property | null
}

function PropertyDetailLayout() {
    const { id } = useParams()
    const [properties, setProperties] = useState<Property[]>([])
    const [loading, setLoading] = useState(true)

    useEffect(() => {
        const load = async () => {
            setLoading(true)
            const data = await getProperties()
            setProperties(data)
            setLoading(false)
        }

        load()
    }, [])

    const property = useMemo(
        () => properties.find((item) => item._id === id) ?? null,
        [id, properties]
    )

    if (loading) return <div className="p-4 text-slate-500">Loading property...</div>

    return (
        <div className="flex h-full flex-col bg-slate-50 px-4 pt-4 text-slate-900 sm:px-6 sm:pt-6 lg:px-8">
            <div className="mx-auto flex w-full max-w-[1700px] flex-1 min-h-0 flex-col space-y-4 pb-4">
                <div className="shrink-0 border border-slate-200 bg-white p-5 sm:p-4">
                    <h1 className="mt-2 text-xl font-semibold tracking-tight text-slate-950 sm:text-2xl">
                        {property?.title ?? 'Property not found'}
                    </h1>
                    <p className="mt-1 text-sm text-slate-500">
                        {property?.location ?? 'No property details available.'}
                    </p>
                </div>

                <div className="shrink-0">
                    <PropertyDetailTabs />
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto  border border-slate-200 bg-white">
                    <Outlet context={{ property } satisfies PropertyDetailContext} />
                </div>
            </div>
        </div>
    )
}

export default PropertyDetailLayout