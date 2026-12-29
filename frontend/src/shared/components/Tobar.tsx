import { useState } from 'react'
import { Menu, LogOut, Sun, Moon } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../features/auth/AuthContext'
import { useTheme } from '../ThemeContext'
import PropertySwitcher from './PropertySwitcher'
import NotificationBell from './NotificationBell'

const SECTION_TITLES: Record<string, string> = {
    bookings: 'Bookings',
    calendar: 'Calendar',
    guests: 'Guest Details',
    income: 'Finance',
    finance: 'Finance',
    sync: 'Sync calendars',
    rates: 'Bulk edit rates and availability',
    'channel-manager': 'Channel manager',
    settings: 'Property settings',
    activity: 'Activity log',
    whatsapp: 'WhatsApp',
}

function Topbar({ onOpenMobileNav }: { onOpenMobileNav: () => void }){

    const location = useLocation()
    const navigate = useNavigate()
    const { user, logout } = useAuth()
    const { theme, toggleTheme } = useTheme()
    const [menuOpen, setMenuOpen] = useState(false)

    const segments = location.pathname.split('/').filter(Boolean);

    const rawTitle = location.pathname === '/' ? 'Overview' : segments[0]
    const isPropertyDetail = segments[0] === 'properties' && segments[1] && segments[1] !== 'new'
    const title = isPropertyDetail
        ? SECTION_TITLES[segments[2]] ?? 'Property'
        : rawTitle ? rawTitle.charAt(0).toUpperCase() + rawTitle.slice(1) : rawTitle

    const initial = (user?.name || user?.email || 'U').charAt(0).toUpperCase()

    const handleLogout = () => {
        setMenuOpen(false)
        logout()
        navigate('/login', { replace: true })
    }

    return(
        <div className='flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-3 sm:px-6'>
            <div className="flex min-w-0 items-center gap-2">
                <button
                    type="button"
                    onClick={onOpenMobileNav}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:hidden"
                    aria-label="Open menu"
                >
                    <Menu className="h-5 w-5" />
                </button>
                <h1 className='truncate text-base font-semibold text-foreground sm:text-2xl'>{title}</h1>
            </div>
            <div className='flex shrink-0 items-center gap-1'>
                <PropertySwitcher />
                {/* Staff hear about every property; an owner hears about
                    theirs, in their own words and linking somewhere they can
                    open. Which of the two a device gets is decided on the
                    server by role - see sendPushToPropertyOwners - so the
                    bell itself is the same control for everyone. */}
                <NotificationBell />
                <button
                    type="button"
                    onClick={toggleTheme}
                    className="rounded-md p-2 text-muted-foreground hover:bg-muted"
                    aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                >
                    {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>

                {/* profile */}
                <div className="relative">
                    <button
                        type="button"
                        onClick={() => setMenuOpen((open) => !open)}
                        className="flex items-center gap-2 rounded-md p-1 hover:bg-muted"
                    >
                        {user?.avatar ? (
                            <img src={user.avatar} alt={user.name} className="h-8 w-8 shrink-0 rounded-full object-cover" />
                        ) : (
                            <div className="h-8 w-8 shrink-0 rounded-full bg-primary flex items-center justify-center text-primary-foreground text-sm font-bold">
                                {initial}
                            </div>
                        )}
                        <span className="hidden text-left md:block">
                            <span className="block text-sm font-medium text-foreground">{user?.name ?? 'Account'}</span>
                            <span className="block text-xs text-muted-foreground">{user?.email}</span>
                        </span>
                    </button>

                    {menuOpen && (
                        <>
                            <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                            <div className="absolute right-0 z-50 mt-2 w-48 rounded-lg border border-border bg-popover p-1 shadow-lg">
                                <div className="px-2 py-1.5 text-xs text-muted-foreground md:hidden">{user?.email}</div>
                                <button
                                    type="button"
                                    onClick={handleLogout}
                                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-popover-foreground hover:bg-muted"
                                >
                                    <LogOut className="h-4 w-4" />
                                    Log out
                                </button>
                            </div>
                        </>
                    )}
                </div>
            </div>


        </div>
    )
}
export default Topbar