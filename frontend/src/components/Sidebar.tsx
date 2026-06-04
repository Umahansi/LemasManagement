import { Link } from 'react-router-dom'
import logo from '../global'

function Sidebar() {
    return (
        <div className="w-64 h-screen bg-white border-r border-gray-200 flex flex-col ml-3">
            
            {/* Logo */}
            <div className="mb-6 mt-7">
                <h1 className="text-xl font-bold text-gray-800">Lemas Management</h1>
            </div>

            {/* General Section */}
            <p className="text-xs text-gray-400 uppercase tracking-widest mb-2">General</p>
            
            <Link to="/" className="flex items-center p-2 hover:bg-gray-100 text-gray-700 mb-1">
                Dashboard
            </Link>
            <Link to="/properties" className="flex items-center p-2 hover:bg-gray-100 text-gray-700 mb-1">
                Properties
            </Link>
            <Link to="/calendar" className="flex items-center p-2 hover:bg-gray-100 text-gray-700 mb-1">
                Calendar
            </Link>

            {/* Management Section */}
            <p className="text-xs text-gray-400 uppercase tracking-widest mt-6 mb-2">Management</p>
            
            <Link to="/invoices" className="flex items-center p-2 hover:bg-gray-100 text-gray-700 mb-1">
                Invoices
            </Link>

            {/* Support Section */}
            <p className="text-xs text-gray-400 uppercase tracking-widest mt-6 mb-2">Support</p>
            
            <Link to="/settings" className="flex items-center p-2 hover:bg-gray-100 text-gray-700 mb-1">
                Settings
            </Link>

        </div>
    )
}

export default Sidebar