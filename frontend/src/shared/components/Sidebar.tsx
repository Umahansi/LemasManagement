import { NavLink } from 'react-router-dom'
import {
    BriefcaseBusiness,
    CalendarDays,
    CircleHelp,
    ClipboardList,
    Home,
    LayoutDashboard,
    Settings,
    Sparkles,
    UserRound,
    UsersRound,
    X,
} from 'lucide-react'
import { logo } from "../global"

const navClass = ({ isActive }: { isActive: boolean }) =>
    [
        "flex h-9 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors",
        isActive ? "bg-emerald-50 text-emerald-600" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
    ].join(" ")

type SidebarProps = {
    onAskAi: () => void
    isMobileOpen: boolean
    onCloseMobile: () => void
}

function Sidebar({ onAskAi, isMobileOpen, onCloseMobile }: SidebarProps) {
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
                    "fixed inset-y-0 left-0 z-50 flex h-screen w-64 flex-col border border-slate-300 bg-white transition-transform duration-200 ease-in-out",
                    "md:static md:z-auto md:w-44 md:translate-x-0",
                    isMobileOpen ? "translate-x-0" : "-translate-x-full",
                ].join(" ")}
            >
                <div className="flex h-21 items-center justify-between border-slate-200 px-5">
                    <img src={logo} alt="Lemas Management" className="h-20 w-auto object-contain" />
                    <button
                        type="button"
                        onClick={onCloseMobile}
                        className="rounded-md p-1 text-slate-500 hover:bg-slate-100 md:hidden"
                        aria-label="Close menu"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

            <nav className="flex-1 space-y-6 overflow-y-auto px-4 py-5" onClick={onCloseMobile}>
                <section>
                    <p className="mb-3 px-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">General</p>
                    <div className="space-y-1">
                        <NavLink to="/" className={navClass}>
                            <LayoutDashboard className="h-4 w-4" />
                            <span>Overview</span>
                        </NavLink>

                        <div>
                            <NavLink to="/properties" className={navClass}>
                                <Home className="h-4 w-4" />
                                <span className="flex-1">Properties</span>
                            </NavLink>
                        </div>

                        <div>
                            <NavLink to="/employees" className={navClass}>
                                <UsersRound className="h-4 w-4" />
                                <span className="flex-1">Employee</span>
                            </NavLink>
                        </div>

                        <NavLink to="/attendance" className={navClass}>
                            <ClipboardList className="h-4 w-4" />
                            <span className="flex-1">Attendance</span>
                        </NavLink>
                    </div>
                </section>

                <section>
                    <p className="mb-3 px-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Management</p>
                    <div className="space-y-1">
                        <NavLink to="/bookings" className={navClass}>
                            <BriefcaseBusiness className="h-4 w-4" />
                            <span className="flex-1">Booking</span>
                        </NavLink>
                        <NavLink to="/candidate" className={navClass}>
                            <UserRound className="h-4 w-4" />
                            <span className="flex-1">Candidate</span>
                        </NavLink>
                        <NavLink to="/calendar" className={navClass}>
                            <CalendarDays className="h-4 w-4" />
                            <span>Calendar</span>
                        </NavLink>
                    </div>
                </section>

                <section>
                    <p className="mb-3 px-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Support</p>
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

            <div className="border-t border-slate-200 p-4">
                <button
                    type="button"
                    onClick={onAskAi}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500  py-3 text-sm font-semibold text-white shadow-sm "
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
