import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import apiClient from '../../shared/services/apiClient'
import { setClientMode, type ClientModule } from '../../shared/clientAccess'

export type AuthUser = {
    id: string
    email: string
    name: string
    role: 'admin' | 'staff' | 'owner'
    avatar?: string
}

type AuthContextValue = {
    user: AuthUser | null
    loading: boolean
    login: (token: string, user: AuthUser) => Promise<void>
    logout: () => void
    isAdmin: () => boolean
    // Client (owner) accounts: read-only, limited to clientModules.
    isClient: boolean
    clientModules: ClientModule[]
    // Clients only: the sections an admin enabled.
    canSee: (module: ClientModule) => boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<AuthUser | null>(null)
    const [loading, setLoading] = useState(true)
    const [clientModules, setClientModules] = useState<ClientModule[]>([])

    // A client's sections are read before the app renders, so nothing they
    // can't see flashes up first.
    const loadClientAccess = async (u: AuthUser) => {
        setClientMode(u.role === 'owner')
        if (u.role !== 'owner') return
        try {
            const res = await apiClient.get('/owner/access')
            setClientModules(res.data.modules ?? [])
        } catch {
            setClientModules([])
        }
    }

    useEffect(() => {
        const token = localStorage.getItem('token')
        if (!token) {
            setLoading(false)
            return
        }
        apiClient
            .get('/auth/me')
            .then(async (res) => {
                await loadClientAccess(res.data)
                setUser(res.data)
            })
            .catch(() => {
                localStorage.removeItem('token')
                setUser(null)
            })
            .finally(() => setLoading(false))
    }, [])

    const login = async (token: string, user: AuthUser) => {
        localStorage.setItem('token', token)
        await loadClientAccess(user)
        setUser(user)
    }

    const logout = () => {
        localStorage.removeItem('token')
        setClientMode(false)
        setClientModules([])
        setUser(null)
        apiClient.post('/auth/logout').catch(() => {})
    }

    const isAdmin = () => user?.role === 'admin'
    const isClient = user?.role === 'owner'
    // Staff see everything; clients only their enabled sections.
    const canSee = (module: ClientModule) => !isClient || clientModules.includes(module)

    return (
        <AuthContext.Provider value={{ user, loading, login, logout, isAdmin, isClient, clientModules, canSee }}>
            {children}
        </AuthContext.Provider>
    )
}

export function useAuth(): AuthContextValue {
    const ctx = useContext(AuthContext)
    if (!ctx) throw new Error('useAuth must be used within an AuthProvider')
    return ctx
}
