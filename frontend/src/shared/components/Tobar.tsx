import { useState } from 'react'
import { Menu, LogOut } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../features/auth/AuthContext'

function Topbar({ onOpenMobileNav }: { onOpenMobileNav: () => void }){

    const location = useLocation()
    const navigate = useNavigate()
    const { user, logout } = useAuth()
    const [menuOpen, setMenuOpen] = useState(false)

    const segments = location.pathname.split('/').filter(Boolean);

    const rawTitle = location.pathname === '/' ? 'Dashboard' : segments[0]
    const title = rawTitle ? rawTitle.charAt(0).toUpperCase() + rawTitle.slice(1) : rawTitle

    const initial = (user?.name || user?.email || 'U').charAt(0).toUpperCase()

    const handleLogout = () => {
        setMenuOpen(false)
        logout()
        navigate('/login', { replace: true })
    }

    return(
        <div className='flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 bg-white sm:px-6'>
            <div className="flex min-w-0 items-center gap-2">
                <button
                    type="button"
                    onClick={onOpenMobileNav}
                    className="rounded-md p-1 text-slate-600 hover:bg-slate-100 md:hidden"
                    aria-label="Open menu"
                >
                    <Menu className="h-6 w-6" />
                </button>
                <h1 className='truncate text-lg font-semibold text-slate-700 sm:text-2xl'>{title}</h1>
            </div>
            <div className='flex items-center gap-2 sm:gap-1'>
                {/* profile */}
                <div className="relative">
                    <button
                        type="button"
                        onClick={() => setMenuOpen((open) => !open)}
                        className="flex items-center gap-2 rounded-md p-1 hover:bg-slate-50"
                    >
                        {user?.avatar ? (
                            <img src={user.avatar} alt={user.name} className="h-8 w-8 shrink-0 rounded-full object-cover" />
                        ) : (
                            <div className="h-8 w-8 shrink-0 rounded-full bg-emerald-500 flex items-center justify-center text-white text-sm font-bold">
                                {initial}
                            </div>
                        )}
                        <span className="hidden text-left md:block">
                            <span className="block text-sm font-medium text-slate-700">{user?.name ?? 'Account'}</span>
                            <span className="block text-xs text-slate-400">{user?.email}</span>
                        </span>
                    </button>

                    {menuOpen && (
                        <>
                            <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                            <div className="absolute right-0 z-50 mt-2 w-48 rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
                                <div className="px-2 py-1.5 text-xs text-slate-400 md:hidden">{user?.email}</div>
                                <button
                                    type="button"
                                    onClick={handleLogout}
                                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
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