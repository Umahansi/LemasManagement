import { useEffect, useMemo, useState } from 'react'
import { Outlet, useParams } from 'react-router-dom'
import { getProperties, type Property } from '../services/propertyService'
import PropertyDetailTabs from './PropertyDetailTabs'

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

    if (loading) return <div className="p-4 text-muted-foreground">Loading property...</div>

    return (
        <div className="flex h-full flex-col bg-muted px-4 pt-4 text-foreground sm:px-6 sm:pt-6 lg:px-8">
            <div className="mx-auto flex w-full max-w-[1700px] flex-1 min-h-0 flex-col space-y-4 pb-4">
                <div className="shrink-0">
                    <PropertyDetailTabs />
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto  border border-border bg-card">
                    <Outlet context={{ property } satisfies PropertyDetailContext} />
                </div>
            </div>
        </div>
    )
}

export default PropertyDetailLayout