import { NavLink, useParams } from 'react-router-dom'

const tabs = [
    { label: 'Overview', to: '' },
    { label: 'Bookings', to: 'bookings' },
    { label: 'Calendar', to: 'calendar' },
    { label: 'Guest Details', to: 'guests' },
    { label: 'Income', to: 'income' },
]

function PropertyDetailTabs() {
    const { id } = useParams()

    if (!id) return null

    return (
        <div className="space-y-2">
            <div className="overflow-x-auto">
                <div className="flex min-w-max items-center gap-3 border border-border bg-muted p-2">
                    {tabs.map((tab) => (
                        <NavLink
                            key={tab.label}
                            to={`/properties/${id}${tab.to ? `/${tab.to}` : ''}`}
                            end={tab.to === ''}
                            className={({ isActive }) => [
                                'rounded-full px-4 py-2 text-sm font-medium transition-colors',
                                isActive
                                    ? 'bg-primary text-primary-foreground shadow-sm'
                                    : 'bg-card text-muted-foreground hover:bg-muted',
                            ].join(' ')}
                        >
                            {tab.label}
                        </NavLink>
                    ))}
                </div>
            </div>
        </div>
    )
}

export default PropertyDetailTabs
