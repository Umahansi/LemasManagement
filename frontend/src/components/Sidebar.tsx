import { NavLink } from 'react-router-dom'
import {
    BriefcaseBusiness,
    CalendarDays,
    ChevronDown,
    CircleHelp,
    ClipboardList,
    Home,
    LayoutDashboard,
    Settings,
    UserRound,
    UsersRound,
} from 'lucide-react'
import { logo } from "../global"

const navClass = ({ isActive }: { isActive: boolean }) =>
    [
        "flex h-9 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors",
        isActive ? "bg-emerald-50 text-emerald-600" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
    ].join(" ")

const subNavClass = ({ isActive }: { isActive: boolean }) =>
    [
        "block rounded-md px-3 py-2 text-xs font-medium transition-colors",
        isActive ? "text-emerald-600" : "text-slate-400 hover:text-slate-700",
    ].join(" ")

function Sidebar() {
    return (
        <aside className="flex h-screen w-44 flex-col border border-slate-300 bg-white">
            <div className="flex h-21 items-center justify-between  border-slate-200 px-5">
                <img src={logo} alt="Lemas Management" className="h-20 w-auto object-contain" />
            </div>

            <nav className="flex-1 space-y-6 overflow-y-auto px-4 py-5">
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
                        <NavLink to="/jobs" className={navClass}>
                            <BriefcaseBusiness className="h-4 w-4" />
                            <span className="flex-1">Jobs</span>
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
        </aside>
    )
}

export default Sidebar
