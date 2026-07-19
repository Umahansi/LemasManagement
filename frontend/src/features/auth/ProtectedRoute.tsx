import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'
import { useAuth } from './AuthContext'

type ProtectedRouteProps = {
    children: ReactNode
    adminOnly?: boolean
}

function ProtectedRoute({ children, adminOnly = false }: ProtectedRouteProps) {
    const { user, loading, isAdmin } = useAuth()

    if (loading) {
        return <div className="flex h-screen w-full items-center justify-center text-sm text-muted-foreground">Loading...</div>
    }

    if (!user) {
        return <Navigate to="/login" replace />
    }

    if (adminOnly && !isAdmin()) {
        return (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-10 text-center">
                <ShieldAlert className="h-10 w-10 text-destructive" />
                <p className="text-lg font-semibold text-foreground">Access Denied</p>
                <p className="text-sm text-muted-foreground">This page is only available to admins.</p>
            </div>
        )
    }

    return <>{children}</>
}

export default ProtectedRoute
