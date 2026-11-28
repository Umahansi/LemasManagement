import { useMemo } from 'react'
import { Outlet, useParams } from 'react-router-dom'
import { type Property } from '../services/propertyService'
import { useSelectedProperty } from '../../../shared/SelectedPropertyContext'

export type PropertyDetailContext = {
    property: Property | null
}

function PropertyDetailLayout() {
    const { id } = useParams()
    const { properties, loading } = useSelectedProperty()

    const property = useMemo(
        () => properties.find((item) => item._id === id) ?? null,
        [id, properties]
    )

    if (loading) return <div className="p-4 text-muted-foreground">Loading property...</div>

    return (
        <div className="h-full overflow-y-auto bg-card text-foreground">
            <Outlet context={{ property } satisfies PropertyDetailContext} />
        </div>
    )
}

export default PropertyDetailLayout
