import { useEffect, useState, type ReactNode } from 'react'
import axios from 'axios'
import { LogOut } from 'lucide-react'
import { logo } from '../../../shared/global'
import { useAuth } from '../../auth/AuthContext'
import { getOwnerProperties, type OwnerProperty } from '../services/ownerService'

type PortalLayoutProps = {
    children: (property: OwnerProperty | null, properties: OwnerProperty[]) => ReactNode
}

/**
 * The owner-facing shell. Deliberately not the staff Layout - no sidebar, no
 * AI chat, no admin, nothing that implies access to the wider system. It owns
 * the property switcher because every portal page is scoped to one property,
 * and the list it switches between comes from the API, which already returns
 * only the properties this owner was granted.
 */
function PortalLayout({ children }: PortalLayoutProps) {
    const { user, logout } = useAuth()
    const [properties, setProperties] = useState<OwnerProperty[]>([])
    const [selectedId, setSelectedId] = useState<string | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        getOwnerProperties()
            .then((data) => {
                setProperties(data)
                setSelectedId(data[0]?._id ?? null)
            })
            .catch((err) => {
                // A single "please try again" hid genuinely different
                // problems - an account without access, a backend missing
                // the owner routes, and a server that is simply down all
                // looked identical, which made the first failure much harder
                // to place than it needed to be.
                const status = axios.isAxiosError(err) ? err.response?.status : undefined
                if (status === 403) setError("This account isn't set up as a property owner. Please contact Lemas Management.")
                else if (status === 404) setError('The portal service is unavailable (owner API not found). Please contact Lemas Management.')
                else if (!status) setError('Could not reach the server. Check your connection and try again.')
                else setError(`Could not load your properties (error ${status}). Please try again.`)
            })
            .finally(() => setLoading(false))
    }, [])

    const selected = properties.find((p) => p._id === selectedId) ?? null

    return (
        <div className="flex min-h-screen flex-col bg-muted">
            <header className="flex flex-wrap items-center gap-3 border-b border-border bg-card px-4 py-3 sm:px-6">
                <img src={logo} alt="Lemas Management" className="h-9 w-auto object-contain" />

                {properties.length > 1 && (
                    <select
                        value={selectedId ?? ''}
                        onChange={(e) => setSelectedId(e.target.value)}
                        className="h-9 rounded-lg border border-input bg-card px-3 text-sm font-medium text-foreground outline-none focus:border-ring"
                    >
                        {properties.map((property) => (
                            <option key={property._id} value={property._id}>{property.title}</option>
                        ))}
                    </select>
                )}
                {properties.length === 1 && (
                    <span className="text-sm font-semibold text-foreground">{properties[0].title}</span>
                )}

                <div className="ml-auto flex items-center gap-3">
                    <span className="hidden text-sm text-muted-foreground sm:inline">{user?.name}</span>
                    <button
                        type="button"
                        onClick={logout}
                        className="flex h-9 items-center gap-1.5 rounded-lg border border-input bg-card px-3 text-sm font-medium text-foreground hover:bg-muted"
                    >
                        <LogOut className="h-4 w-4" />
                        Sign out
                    </button>
                </div>
            </header>

            <main className="flex-1 p-4 sm:p-6">
                {loading && <p className="text-sm text-muted-foreground">Loading your properties...</p>}
                {error && <p className="text-sm text-destructive">{error}</p>}
                {/* An owner with no property assigned would otherwise land on
                    an empty screen with no explanation of why. */}
                {!loading && !error && properties.length === 0 && (
                    <div className="rounded-lg border border-border bg-card p-6">
                        <p className="text-sm font-medium text-foreground">No properties yet</p>
                        <p className="mt-1 text-sm text-muted-foreground">
                            Your account isn't linked to a property. Please contact Lemas Management.
                        </p>
                    </div>
                )}
                {!loading && !error && properties.length > 0 && children(selected, properties)}
            </main>
        </div>
    )
}

export default PortalLayout
