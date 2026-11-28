import { NavLink } from 'react-router-dom'
import {
    Building2,
    BriefcaseBusiness,
    CalendarDays,
    CircleHelp,
    LayoutDashboard,
    PanelLeftClose,
    PanelLeftOpen,
    RefreshCw,
    Settings,
    ShieldCheck,
    Sparkles,
    Users,
    Wallet,
    X,
    type LucideIcon,
} from 'lucide-react'
import { logo } from "../global"
import { useAuth } from "../../features/auth/AuthContext"
import { useSelectedProperty } from "../SelectedPropertyContext"

const propertyNav = [
    { label: 'Bookings', to: 'bookings', icon: BriefcaseBusiness },
    { label: 'Calendar', to: 'calendar', icon: CalendarDays },
    { label: 'Guest Details', to: 'guests', icon: Users },
    { label: 'Income', to: 'income', icon: Wallet },
    { label: 'Sync calendars', to: 'sync', icon: RefreshCw },
]

type SidebarProps = {
    collapsed: boolean
    onToggleCollapse: () => void
    onAskAi: () => void
    isMobileOpen: boolean
    onCloseMobile: () => void
}

function NavItem({ to, end, icon: Icon, label, collapsed }: { to: string; end?: boolean; icon: LucideIcon; label: string; collapsed: boolean }) {
    return (
        <NavLink
            to={to}
            end={end}
            title={collapsed ? label : undefined}
            className={({ isActive }) =>
                [
                    'group relative flex h-10 items-center gap-3 rounded-lg text-sm font-medium transition-colors',
                    collapsed ? 'justify-center px-0' : 'px-3',
                    isActive
                        ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                        : 'text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
                ].join(' ')
            }
        >
            {({ isActive }) => (
                <>
                    {isActive && <span className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-sidebar-primary" aria-hidden />}
                    <Icon className={`h-[18px] w-[18px] shrink-0 ${isActive ? 'text-sidebar-primary' : ''}`} />
                    {!collapsed && <span className="truncate">{label}</span>}
                </>
            )}
        </NavLink>
    )
}

function SectionLabel({ children, collapsed }: { children: string; collapsed: boolean }) {
    if (collapsed) return <div className="mx-auto mb-2 h-px w-6 bg-sidebar-border" aria-hidden />
    return <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-sidebar-foreground/50">{children}</p>
}

function Sidebar({ collapsed: collapsedPref, onToggleCollapse, onAskAi, isMobileOpen, onCloseMobile }: SidebarProps) {
    const { isAdmin } = useAuth()
    const { selectedProperty } = useSelectedProperty()
    // The mobile drawer is always shown expanded.
    const collapsed = collapsedPref && !isMobileOpen

    return (
        <>
            {isMobileOpen && (
                <div className="fixed inset-0 z-40 bg-black/50 md:hidden" onClick={onCloseMobile} aria-hidden="true" />
            )}
            <aside
                className={[
                    'fixed inset-y-0 left-0 z-50 flex h-screen w-64 flex-col bg-sidebar text-sidebar-foreground shadow-xl transition-[transform,width] duration-200 ease-in-out',
                    'md:static md:z-auto md:translate-x-0 md:shadow-none',
                    collapsed ? 'md:w-[76px]' : 'md:w-60',
                    isMobileOpen ? 'translate-x-0' : '-translate-x-full',
                ].join(' ')}
            >
                {/* Logo on a white ribbon level with the top bar */}
                <div className="relative flex h-16 shrink-0 items-center justify-center overflow-hidden border-b border-border bg-white px-3 pt-2.5">
                    {collapsed ? (
                        <img src="/icon-192.png" alt="Lemas Management" className="h-11 w-11 rounded-lg object-contain" />
                    ) : (
                        <img src={logo} alt="Lemas Management" className="h-[84px] w-auto max-w-none object-contain" />
                    )}
                    <button
                        type="button"
                        onClick={onCloseMobile}
                        className="absolute right-3 rounded-md p-1 text-neutral-500 hover:bg-neutral-100 md:hidden"
                        aria-label="Close menu"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {/* Collapse / expand - lives inside the sidebar (desktop only) */}
                <div className={`hidden shrink-0 pt-3 md:flex ${collapsed ? 'justify-center' : 'justify-end px-3'}`}>
                    <button
                        type="button"
                        onClick={onToggleCollapse}
                        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                        title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                        className="flex h-8 w-8 items-center justify-center rounded-md text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                    >
                        {collapsed ? <PanelLeftOpen className="h-[18px] w-[18px]" /> : <PanelLeftClose className="h-[18px] w-[18px]" />}
                    </button>
                </div>

                <nav className={`flex-1 space-y-6 overflow-y-auto pb-5 pt-1 ${collapsed ? 'px-3' : 'px-3'}`} onClick={onCloseMobile}>
                    <section>
                        <SectionLabel collapsed={collapsed}>General</SectionLabel>
                        <div className="space-y-1">
                            <NavItem to="/" end icon={LayoutDashboard} label="Overview" collapsed={collapsed} />
                        </div>
                    </section>

                    <section>
                        <SectionLabel collapsed={collapsed}>Property</SectionLabel>
                        {selectedProperty ? (
                            <div className="space-y-1">
                                <NavLink
                                    to={`/properties/${selectedProperty._id}`}
                                    end
                                    title={selectedProperty.title}
                                    className={({ isActive }) =>
                                        [
                                            'mb-1 flex items-center gap-2.5 rounded-lg text-xs font-semibold transition-colors',
                                            collapsed ? 'h-10 justify-center' : 'px-3 py-2',
                                            isActive
                                                ? 'bg-gold-soft/10 text-sidebar-primary ring-1 ring-inset ring-sidebar-primary/40'
                                                : 'text-sidebar-foreground hover:bg-sidebar-accent/60',
                                        ].join(' ')
                                    }
                                >
                                    <Building2 className="h-4 w-4 shrink-0 text-sidebar-primary" />
                                    {!collapsed && <span className="truncate">{selectedProperty.title}</span>}
                                </NavLink>
                                {propertyNav.map(({ label, to, icon }) => (
                                    <NavItem key={to} to={`/properties/${selectedProperty._id}/${to}`} icon={icon} label={label} collapsed={collapsed} />
                                ))}
                            </div>
                        ) : (
                            !collapsed && (
                                <p className="px-3 text-xs leading-relaxed text-sidebar-foreground/60">
                                    Select a property from the dropdown at the top to see its bookings, calendar, guests and income.
                                </p>
                            )
                        )}
                    </section>

                    {isAdmin() && (
                        <section>
                            <SectionLabel collapsed={collapsed}>Management</SectionLabel>
                            <div className="space-y-1">
                                <NavItem to="/admin" icon={ShieldCheck} label="Admin" collapsed={collapsed} />
                            </div>
                        </section>
                    )}

                    <section>
                        <SectionLabel collapsed={collapsed}>Support</SectionLabel>
                        <div className="space-y-1">
                            <NavItem to="/help" icon={CircleHelp} label="Help center" collapsed={collapsed} />
                            <NavItem to="/settings" icon={Settings} label="Settings" collapsed={collapsed} />
                        </div>
                    </section>
                </nav>

                <div className={`space-y-2 border-t border-sidebar-border p-3 ${collapsed ? 'flex flex-col items-center' : ''}`}>
                    <button
                        type="button"
                        onClick={onAskAi}
                        title={collapsed ? 'Ask AI' : undefined}
                        className={`flex items-center justify-center gap-2 rounded-xl bg-sidebar-primary text-sm font-semibold text-sidebar-primary-foreground shadow-sm transition hover:brightness-105 ${
                            collapsed ? 'h-11 w-11' : 'w-full py-3'
                        }`}
                    >
                        <Sparkles className="h-4 w-4" />
                        {!collapsed && 'Ask AI'}
                    </button>
                </div>
            </aside>
        </>
    )
}

export default Sidebar
