import { Menu, Search } from 'lucide-react'
import { useLocation } from 'react-router-dom'

function Topbar({ onOpenMobileNav }: { onOpenMobileNav: () => void }){

    const location = useLocation()

    const segments = location.pathname.split('/').filter(Boolean);

    const title = location.pathname === '/'
    ? 'Dashboard'
    : segments[0]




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
                <div className="hidden items-center gap-1 sm:flex">
                    <Search className='h-8 w-12 text-slate-400'/>
                    <input
                        placeholder='Search'
                        className='px-1 bg-transparent text-sm border border-slate-200 rounded-md text-slate-700 w-full'/>
                </div>

                {/* profile */}
                <div className="flex items-center gap-2">
                    <div className="h-8 w-8 shrink-0 rounded-full bg-emerald-500 flex items-center justify-center text-white text-sm font-bold">
                        U
                    </div>
                    <p className="hidden text-sm text-slate-700 md:block">umasha2006hansi@gmail.com</p>
                </div>
            </div>


        </div>
    )
}
export default Topbar