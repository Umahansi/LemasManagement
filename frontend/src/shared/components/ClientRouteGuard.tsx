import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../../features/auth/AuthContext'
import { useSelectedProperty } from '../SelectedPropertyContext'
import { clientHomePath, moduleForPath } from '../clientAccess'

/**
 * Keeps a client on the sections an admin enabled: any other page sends them
 * to their first allowed section. Staff pass straight through. This only
 * shapes the screen - the API refuses the same things on its side.
 */
function ClientRouteGuard({ children }: { children: ReactNode }) {
    const { isClient, clientModules } = useAuth()
    const { selectedProperty, properties, loading } = useSelectedProperty()
    const location = useLocation()

    if (!isClient) return <>{children}</>
    if (loading) return <div className="p-6 text-sm text-muted-foreground">Loading…</div>

    if (properties.length === 0 || clientModules.length === 0) {
        return (
            <div className="m-6 rounded-xl border border-border bg-card p-6">
                <p className="text-sm font-semibold text-foreground">Nothing to show yet</p>
                <p className="mt-1 text-sm text-muted-foreground">
                    {properties.length === 0 ? "Your account isn't linked to a property yet." : 'No sections are enabled for your account yet.'} Please contact Lemas
                    Management.
                </p>
            </div>
        )
    }

    const module = moduleForPath(location.pathname)
    if (module && clientModules.includes(module)) return <>{children}</>

    const home = clientHomePath(clientModules, selectedProperty?._id ?? properties[0]._id)
    // Overview not allowed and already at "/" would loop - home is a property page then.
    return <Navigate to={home} replace />
}

export default ClientRouteGuard
