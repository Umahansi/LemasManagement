import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'
import { useAuth } from './AuthContext'

type ProtectedRouteProps = {
    children: ReactNode
    adminOnly?: boolean
    // Set on the portal tree. Without it, every route is staff-only: an
    // owner who lands on a staff page would see the full navigation while
    // each request behind it failed with 403, which looks like a broken app
    // rather than a place they aren't meant to be.
    ownerOnly?: boolean
}

function ProtectedRoute({ children, adminOnly = false, ownerOnly = false }: ProtectedRouteProps) {
    const { user, loading, isAdmin } = useAuth()

    if (loading) {
        return <div className="flex h-screen w-full items-center justify-center text-sm text-muted-foreground">Loading...</div>
    }

    if (!user) {
        return <Navigate to="/login" replace />
    }

    // Send each role to the tree it belongs in rather than showing an error.
    // This is presentation only - the API enforces the same split on every
    // request, so nothing here is what actually protects the data.
    if (ownerOnly && user.role !== 'owner') {
        return <Navigate to="/" replace />
    }
    // Clients (owners) use the staff app too, limited by ClientRouteGuard;
    // admin-only pages are never theirs.
    if (adminOnly && user.role === 'owner') {
        return <Navigate to="/" replace />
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
