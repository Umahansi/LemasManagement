import { Search } from 'lucide-react'
import { useLocation } from 'react-router-dom'

function Topbar(){

    const location = useLocation()

    const title = location.pathname === '/' 
    ? 'Dashboard' 
    : location.pathname.replace('/', '').charAt(0).toUpperCase() + location.pathname.slice(2) 

    return(
        <div className='flex items-center justify-between px-6 py-3 border-b border-slate-200 bg-white'>
            <h1 className='text-2xl font-semibold text-slate-700 '>{title}</h1>
            <div className='flex gap-1'>
                <Search className='h-8 w-12 text-slate-400'/>
                <input
                    placeholder='Search'
                    className='px-1 bg-transparent text-sm border border-slate-200 rounded-md text-slate-700 w-full'/>
                
                {/* profile */}
                <div className="flex items-center gap-2">
                    <div className="h-8 w-8 rounded-full bg-emerald-500 flex items-center justify-center text-white text-sm font-bold">
                        U
                    </div>
                    <p className="text-sm text-slate-700">umasha2006hansi@gmail.com</p>
                </div>
            </div>
            
        
        </div>
    )
}
export default Topbar