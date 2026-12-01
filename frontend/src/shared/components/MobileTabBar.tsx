import { NavLink } from 'react-router-dom'
import { BriefcaseBusiness, CalendarDays, LayoutDashboard, Menu, Wallet, type LucideIcon } from 'lucide-react'
import { useSelectedProperty } from '../SelectedPropertyContext'
import { useAuth } from '../../features/auth/AuthContext'
import type { ClientModule } from '../clientAccess'

/**
 * Bottom tab bar on phones (hidden from md up): the everyday pages one thumb
 * away. Property pages follow the property picked at the top; with none
 * picked they open the properties list to choose one.
 */
function MobileTabBar({ onOpenMenu }: { onOpenMenu: () => void }) {
    const { selectedProperty } = useSelectedProperty()
    const { canSee } = useAuth()
    const base = selectedProperty ? `/properties/${selectedProperty._id}` : null

    const allTabs: { label: string; to: string; icon: LucideIcon; end?: boolean; module: ClientModule }[] = [
        { label: 'Overview', to: '/', icon: LayoutDashboard, end: true, module: 'overview' },
        { label: 'Bookings', to: base ? `${base}/bookings` : '/properties', icon: BriefcaseBusiness, module: 'bookings' },
        { label: 'Calendar', to: base ? `${base}/calendar` : '/properties', icon: CalendarDays, module: 'calendar' },
        { label: 'Finance', to: base ? `${base}/finance` : '/properties', icon: Wallet, module: 'finance' },
    ]
    // Clients get only their sections; staff get all four.
    const tabs = allTabs.filter((t) => canSee(t.module))

    return (
        <nav
            aria-label="Main"
            style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}
            className="grid shrink-0 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] md:hidden"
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
