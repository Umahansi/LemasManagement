import { NavLink, useParams } from 'react-router-dom'

const tabs = [
    { label: 'Overview', to: '' },
    { label: 'Bookings', to: 'bookings' },
    { label: 'Calendar', to: 'calendar' },
    { label: 'Guest Details', to: 'guests' },
]

function PropertyDetailTabs() {
    const { id } = useParams()

    if (!id) return null

    return (
        <div className="space-y-2">
            <div className="overflow-x-auto">
                <div className="flex min-w-max items-center gap-3 border border-slate-200 bg-slate-50 p-2">
                    {tabs.map((tab) => (
                        <NavLink
                            key={tab.label}
                            to={`/properties/${id}${tab.to ? `/${tab.to}` : ''}`}
                            end={tab.to === ''}
                            className={[
                                'rounded-full px-4 py-2 text-sm font-medium transition-colors',
                                false
                                    ? ''
                                    : '',
                            ].join(' ')}
                            className={({ isActive }) => [
                                'rounded-full px-4 py-2 text-sm font-medium transition-colors',
                                isActive
                                    ? 'bg-emerald-500 text-white shadow-sm'
                                    : 'bg-white text-slate-600 hover:bg-slate-100',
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
