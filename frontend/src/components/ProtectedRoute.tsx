import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'
import { useAuth } from '../context/AuthContext'

type ProtectedRouteProps = {
    children: ReactNode
    adminOnly?: boolean
}

function ProtectedRoute({ children, adminOnly = false }: ProtectedRouteProps) {
    const { user, loading, isAdmin } = useAuth()

    if (loading) {
        return <div className="flex h-screen w-full items-center justify-center text-sm text-slate-500">Loading...</div>
    }

    if (!user) {
        return <Navigate to="/login" replace />
    }

    if (adminOnly && !isAdmin()) {
        return (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-10 text-center">
                <ShieldAlert className="h-10 w-10 text-red-400" />
                <p className="text-lg font-semibold text-slate-900">Access Denied</p>
                <p className="text-sm text-slate-500">This page is only available to admins.</p>
            </div>
        )
    }

    return <>{children}</>
}

export default ProtectedRoute
