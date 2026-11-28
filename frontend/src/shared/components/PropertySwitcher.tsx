import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Building2, Check, ChevronDown, List, Plus } from 'lucide-react'
import { useSelectedProperty } from '../SelectedPropertyContext'
import { useAuth } from '../../features/auth/AuthContext'

// Sections that exist for every property - switching property keeps you on
// the same one. Anything deeper (a specific booking's edit/invoice page)
// belongs to the old property, so it falls back to that section's root.
const SECTIONS = ['bookings', 'calendar', 'guests', 'finance', 'income', 'sync', 'settings']

function PropertySwitcher() {
    const { properties, loading, selectedProperty, selectProperty } = useSelectedProperty()
    const { isAdmin } = useAuth()
    const location = useLocation()
    const navigate = useNavigate()
    const [open, setOpen] = useState(false)

    const handleSelect = (id: string) => {
        setOpen(false)
        selectProperty(id)
        const section = location.pathname.match(/^\/properties\/[^/]+\/([^/]+)/)?.[1]
        // Same section for the new property; otherwise the Overview, which follows the selection.
        navigate(section && SECTIONS.includes(section) ? `/properties/${id}/${section}` : '/')
    }

    const go = (path: string) => {
        setOpen(false)
        navigate(path)
    }

    return (
        <div className="relative shrink-0">
            <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                className="flex h-10 items-center gap-1.5 rounded-md border border-border bg-card px-2 text-sm hover:bg-muted sm:max-w-[16rem] sm:gap-2 sm:px-2.5"
                title={selectedProperty?.title ?? "Select property"}
                aria-haspopup="listbox"
                aria-expanded={open}
            >
                {selectedProperty?.coverImage ? (
                    <img src={selectedProperty.coverImage} alt="" className="h-6 w-6 shrink-0 rounded object-cover" />
                ) : (
                    <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                )}
                <span className={['hidden truncate sm:inline', selectedProperty ? 'font-medium text-foreground' : 'text-muted-foreground'].join(' ')}>
                    {selectedProperty?.title ?? (loading ? 'Loading…' : 'Select property')}
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground sm:ml-auto" />
            </button>

            {open && (
                <>
                    <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
                    <div className="absolute right-0 z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-popover p-1 shadow-lg">
                        <div className="max-h-80 overflow-y-auto" role="listbox">
                            {properties.length === 0 && (
                                <p className="px-2 py-2 text-sm text-muted-foreground">
                                    {loading ? 'Loading properties…' : 'No properties yet.'}
                                </p>
                            )}
                            {properties.map((property) => {
                                const active = property._id === selectedProperty?._id
                                return (
                                    <button
                                        key={property._id}
                                        type="button"
                                        role="option"
                                        aria-selected={active}
                                        onClick={() => handleSelect(property._id)}
                                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-popover-foreground hover:bg-muted"
                                    >
                                        {property.coverImage ? (
                                            <img src={property.coverImage} alt="" className="h-7 w-7 shrink-0 rounded object-cover" />
                                        ) : (
                                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-muted text-muted-foreground">
                                                <Building2 className="h-4 w-4" />
                                            </span>
                                        )}
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate font-medium">{property.title}</span>
                                            <span className="block truncate text-xs text-muted-foreground">{property.location}</span>
                                        </span>
                                        {active && <Check className="h-4 w-4 shrink-0 text-primary" />}
                                    </button>
                                )
                            })}
                        </div>

                        <div className="mt-1 border-t border-border pt-1">
                            <button
                                type="button"
                                onClick={() => go('/properties')}
                                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-popover-foreground hover:bg-muted"
                            >
                                <List className="h-4 w-4" />
                                Manage properties
                            </button>
                            {isAdmin() && (
                                <button
                                    type="button"
                                    onClick={() => go('/properties/new')}
                                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-popover-foreground hover:bg-muted"
                                >
                                    <Plus className="h-4 w-4" />
                                    New property
                                </button>
                            )}
                        </div>
                    </div>
                </>
            )}
        </div>
    )
}

export default PropertySwitcher
