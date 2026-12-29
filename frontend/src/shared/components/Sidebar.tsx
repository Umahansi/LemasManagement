import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import {
    Building2,
    BriefcaseBusiness,
    CalendarDays,
    DollarSign,
    History,
    LayoutDashboard,
    Plug,
    RefreshCw,
    ShieldCheck,
    SlidersHorizontal,
    Sparkles,
    Users,
    Wallet,
    X,
    type LucideIcon,
} from 'lucide-react'
import { logo } from "../global"
import { useAuth } from "../../features/auth/AuthContext"
import { useSelectedProperty } from "../SelectedPropertyContext"
import type { ClientModule } from "../clientAccess"

// `module`: the client section this page belongs to. Pages without one are
// staff-only and never shown to clients.
// `adminOnly`: hidden from staff as well as clients.
const propertyNav: { label: string; to: string; icon: LucideIcon; module?: ClientModule; adminOnly?: boolean }[] = [
    { label: 'Bookings', to: 'bookings', icon: BriefcaseBusiness, module: 'bookings' },
    { label: 'Calendar', to: 'calendar', icon: CalendarDays, module: 'calendar' },
    { label: 'Guest Details', to: 'guests', icon: Users },
    { label: 'Finance', to: 'finance', icon: Wallet, module: 'finance' },
    { label: 'Sync calendars', to: 'sync', icon: RefreshCw },
    { label: 'Rates & availability', to: 'rates', icon: DollarSign },
    { label: 'Channel manager', to: 'channel-manager', icon: Plug },
    { label: 'Property settings', to: 'settings', icon: SlidersHorizontal },
    { label: 'Activity', to: 'activity', icon: History, adminOnly: true },
]

type SidebarProps = {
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
                    // Same padding collapsed or expanded, so icons don't move under the cursor.
                    'group relative flex h-10 items-center gap-3 rounded-lg px-[18px] text-sm font-medium transition-colors',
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
    // Fixed height in both states, so the items below stay put.
    return (
        <div className="mb-2 flex h-4 items-center">
            {collapsed ? (
                <div className="mx-auto h-px w-6 bg-sidebar-border" aria-hidden />
            ) : (
                <p className="truncate px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-sidebar-foreground/50">{children}</p>
            )}
        </div>
    )
}

function Sidebar({ onAskAi, isMobileOpen, onCloseMobile }: SidebarProps) {
    const { isAdmin, isClient, canSee } = useAuth()
    const visibleNav = propertyNav.filter((item) =>
        (!item.adminOnly || isAdmin()) && (!isClient || (item.module && canSee(item.module))))
    const { selectedProperty } = useSelectedProperty()
    // Desktop: icons only, expanding while the mouse is over it (or while it's
    // being used with the keyboard). The mobile drawer is always expanded.
    const [hovered, setHovered] = useState(false)
    const [keyboardFocus, setKeyboardFocus] = useState(false)
    const collapsed = !hovered && !keyboardFocus && !isMobileOpen

    return (
        <>
            {isMobileOpen && (
                <div className="fixed inset-0 z-40 bg-black/50 md:hidden" onClick={onCloseMobile} aria-hidden="true" />
            )}
            {/* Holds the collapsed width; the sidebar expands over the page, so
                the content next to it doesn't resize on every hover. */}
            <div className="hidden w-[76px] shrink-0 md:block" aria-hidden />
            <aside
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                onFocus={(e) => setKeyboardFocus(e.target.matches(':focus-visible'))}
                onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget)) setKeyboardFocus(false)
                }}
                className={[
                    'fixed inset-y-0 left-0 z-50 flex h-screen w-64 flex-col bg-sidebar text-sidebar-foreground shadow-xl transition-[transform,width] duration-200 ease-in-out',
                    'md:z-40 md:translate-x-0',
                    collapsed ? 'md:w-[76px] md:shadow-none' : 'md:w-60',
                    isMobileOpen ? 'translate-x-0' : '-translate-x-full',
                ].join(' ')}
            >
                {/* Logo on a white ribbon level with the top bar */}
                <div className="relative flex h-16 shrink-0 items-center justify-center overflow-hidden border-b border-border bg-white px-3 pt-2.5">
                    {collapsed ? (
                        <img src="/icon-192.png" alt="Lemas Management" className="h-11 w-11 rounded-lg object-contain" />
                    ) : (
                        <img src={logo} alt="Lemas Management" className="h-[5.25rem] w-auto max-w-none object-contain" />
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

                <nav className="flex-1 space-y-6 overflow-y-auto overflow-x-hidden px-3 pb-5 pt-5" onClick={onCloseMobile}>
                    {canSee('overview') && (
                        <section>
                            <SectionLabel collapsed={collapsed}>General</SectionLabel>
                            <div className="space-y-1">
                                <NavItem to="/" end icon={LayoutDashboard} label="Overview" collapsed={collapsed} />
                            </div>
                        </section>
                    )}

                    <section>
                        <SectionLabel collapsed={collapsed}>Property</SectionLabel>
                        {selectedProperty ? (
                            <div className="space-y-1">
                                {/* The selected property's name - its details live on Overview and Property settings. */}
                                <div
                                    title={selectedProperty.title}
                                    className="mb-1 flex h-10 items-center gap-2.5 rounded-lg px-5 text-xs font-semibold text-sidebar-primary"
                                >
                                    <Building2 className="h-4 w-4 shrink-0" />
                                    {!collapsed && <span className="truncate">{selectedProperty.title}</span>}
                                </div>
                                {visibleNav.map(({ label, to, icon }) => (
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

                </nav>

                {!isClient && <div className="border-t border-sidebar-border p-3">
                    <button
                        type="button"
                        onClick={onAskAi}
                        title={collapsed ? 'Ask AI' : undefined}
                        className="flex h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-sidebar-primary text-sm font-semibold text-sidebar-primary-foreground shadow-sm transition hover:brightness-105"
                    >
                        <Sparkles className="h-4 w-4" />
                        {!collapsed && 'Ask AI'}
                    </button>
                </div>}
            </aside>
        </>
    )
}

export default Sidebar
