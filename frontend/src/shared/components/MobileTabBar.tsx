import { NavLink } from 'react-router-dom'
import { BriefcaseBusiness, CalendarDays, LayoutDashboard, Menu, Wallet, type LucideIcon } from 'lucide-react'
import { useSelectedProperty } from '../SelectedPropertyContext'

/**
 * Bottom tab bar on phones (hidden from md up): the everyday pages one thumb
 * away. Property pages follow the property picked at the top; with none
 * picked they open the properties list to choose one.
 */
function MobileTabBar({ onOpenMenu }: { onOpenMenu: () => void }) {
    const { selectedProperty } = useSelectedProperty()
    const base = selectedProperty ? `/properties/${selectedProperty._id}` : null

    const tabs: { label: string; to: string; icon: LucideIcon; end?: boolean }[] = [
        { label: 'Overview', to: '/', icon: LayoutDashboard, end: true },
        { label: 'Bookings', to: base ? `${base}/bookings` : '/properties', icon: BriefcaseBusiness },
        { label: 'Calendar', to: base ? `${base}/calendar` : '/properties', icon: CalendarDays },
        { label: 'Finance', to: base ? `${base}/finance` : '/properties', icon: Wallet },
    ]

    return (
        <nav
            aria-label="Main"
            className="grid shrink-0 grid-cols-5 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] md:hidden"
        >
            {tabs.map(({ label, to, icon: Icon, end }) => (
                <NavLink
                    key={label}
                    to={to}
                    end={end}
                    className={({ isActive }) =>
                        `flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium transition-colors ${
                            isActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                        }`
                    }
                >
                    {({ isActive }) => (
                        <>
                            <span className={`flex h-7 w-12 items-center justify-center rounded-full ${isActive ? 'bg-secondary' : ''}`}>
                                <Icon className="h-5 w-5" />
                            </span>
                            {label}
                        </>
                    )}
                </NavLink>
            ))}
            <button
                type="button"
                onClick={onOpenMenu}
                className="flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium text-muted-foreground hover:text-foreground"
            >
                <span className="flex h-7 w-12 items-center justify-center rounded-full">
                    <Menu className="h-5 w-5" />
                </span>
                Menu
            </button>
        </nav>
    )
}

export default MobileTabBar
