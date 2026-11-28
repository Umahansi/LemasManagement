import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { getProperties, type Property } from '../features/properties/services/propertyService'

const STORAGE_KEY = 'selectedPropertyId'

type SelectedPropertyContextValue = {
    properties: Property[]
    loading: boolean
    selectedProperty: Property | null
    selectProperty: (id: string | null) => void
    refreshProperties: () => Promise<void>
}

const SelectedPropertyContext = createContext<SelectedPropertyContextValue | null>(null)

function readStoredId(): string | null {
    try {
        return localStorage.getItem(STORAGE_KEY)
    } catch {
        return null
    }
}

function writeStoredId(id: string | null) {
    try {
        if (id) localStorage.setItem(STORAGE_KEY, id)
        else localStorage.removeItem(STORAGE_KEY)
    } catch {
        // storage unavailable - selection just won't survive a reload
    }
}

// The property id in the URL (/properties/:id/...), ignoring /properties/new.
function propertyIdFromPath(pathname: string): string | null {
    const match = pathname.match(/^\/properties\/([^/]+)/)
    if (!match || match[1] === 'new') return null
    return match[1]
}

export function SelectedPropertyProvider({ children }: { children: ReactNode }) {
    const location = useLocation()
    const [properties, setProperties] = useState<Property[]>([])
    const [loading, setLoading] = useState(true)
    const [storedId, setStoredId] = useState<string | null>(readStoredId)

    useEffect(() => {
        let cancelled = false
        getProperties()
            .then((data) => { if (!cancelled) setProperties(data) })
            .finally(() => { if (!cancelled) setLoading(false) })
        return () => { cancelled = true }
    }, [])

    const refreshProperties = useCallback(async () => {
        setProperties(await getProperties())
    }, [])

    // Landing on a property URL directly (bookmark, shared link) selects it,
    // and the selection sticks after navigating away (e.g. to Overview).
    const urlId = propertyIdFromPath(location.pathname)
    if (urlId && urlId !== storedId) setStoredId(urlId)
    const selectedId = urlId ?? storedId

    useEffect(() => {
        writeStoredId(selectedId)
    }, [selectedId])

    const selectProperty = useCallback((id: string | null) => setStoredId(id), [])

    // A stale id (property deleted, or not visible to this user) just
    // resolves to no selection.
    const selectedProperty = useMemo(
        () => properties.find((p) => p._id === selectedId) ?? null,
        [properties, selectedId]
    )

    return (
        <SelectedPropertyContext.Provider
            value={{ properties, loading, selectedProperty, selectProperty, refreshProperties }}
        >
            {children}
        </SelectedPropertyContext.Provider>
    )
}

export function useSelectedProperty(): SelectedPropertyContextValue {
    const ctx = useContext(SelectedPropertyContext)
    if (!ctx) throw new Error('useSelectedProperty must be used within SelectedPropertyProvider')
    return ctx
}
