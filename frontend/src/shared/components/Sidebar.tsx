import { NavLink } from 'react-router-dom'
import {
    BarChart3,
    BriefcaseBusiness,
    CircleHelp,
    Home,
    LayoutDashboard,
    Settings,
    ShieldCheck,
    Sparkles,
    X,
} from 'lucide-react'
import { logo } from "../global"
import { useAuth } from "../../features/auth/AuthContext"

const navClass = ({ isActive }: { isActive: boolean }) =>
    [
        "flex h-9 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors",
        isActive ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground",
    ].join(" ")

type SidebarProps = {
    onAskAi: () => void
    isMobileOpen: boolean
    onCloseMobile: () => void
}

function Sidebar({ onAskAi, isMobileOpen, onCloseMobile }: SidebarProps) {
    const { isAdmin } = useAuth()

    return (
        <>
            {isMobileOpen && (
                <div
                    className="fixed inset-0 z-40 bg-black/40 md:hidden"
                    onClick={onCloseMobile}
                    aria-hidden="true"
                />
            )}
            <aside
                className={[
                    "fixed inset-y-0 left-0 z-50 flex h-screen w-64 flex-col border border-sidebar-border bg-sidebar transition-transform duration-200 ease-in-out",
                    "md:static md:z-auto md:w-44 md:translate-x-0",
                    isMobileOpen ? "translate-x-0" : "-translate-x-full",
                ].join(" ")}
            >
                <div className="flex h-21 items-center justify-between border-sidebar-border px-5">
                    <img src={logo} alt="Lemas Management" className="h-25 w-auto object-contain" />
                    <button
                        type="button"
                        onClick={onCloseMobile}
                        className="rounded-md p-1 text-muted-foreground hover:bg-sidebar-accent md:hidden"
                        aria-label="Close menu"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

            <nav className="flex-1 space-y-6 overflow-y-auto px-4 py-5" onClick={onCloseMobile}>
                <section>
                    <p className="mb-3 px-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">General</p>
                    <div className="space-y-1">
                        <NavLink to="/" className={navClass}>
                            <LayoutDashboard className="h-4 w-4" />
                            <span>Overview</span>
                        </NavLink>

                        <NavLink to="/reports" className={navClass}>
                            <BarChart3 className="h-4 w-4" />
                            <span>Reports</span>
                        </NavLink>

                        <div>
                            <NavLink to="/properties" className={navClass}>
                                <Home className="h-4 w-4" />
                                <span className="flex-1">Properties</span>
                            </NavLink>
                        </div>
                    </div>
                </section>

                <section>
                    <p className="mb-3 px-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Management</p>
                    <div className="space-y-1">
                        <NavLink to="/bookings" className={navClass}>
                            <BriefcaseBusiness className="h-4 w-4" />
                            <span className="flex-1">Booking</span>
                        </NavLink>
                        {isAdmin() && (
                            <NavLink to="/admin" className={navClass}>
                                <ShieldCheck className="h-4 w-4" />
                                <span className="flex-1">Admin</span>
                            </NavLink>
                        )}
                    </div>
                </section>

                <section>
                    <p className="mb-3 px-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Support</p>
                    <div className="space-y-1">
                        <NavLink to="/help" className={navClass}>
                            <CircleHelp className="h-4 w-4" />
                            <span>Help center</span>
                        </NavLink>
                        <NavLink to="/settings" className={navClass}>
                            <Settings className="h-4 w-4" />
                            <span>Setting</span>
                        </NavLink>
                    </div>
                </section>
            </nav>

            <div className="border-t border-sidebar-border p-4">
                <button
                    type="button"
                    onClick={onAskAi}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
                >
                    <Sparkles className="h-4 w-4" />
                    Ask AI
                </button>
            </div>
            </aside>
        </>
    )
}

export default Sidebar
