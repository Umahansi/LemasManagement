import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import apiClient from '../../shared/services/apiClient'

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
    login: (token: string, user: AuthUser) => void
    logout: () => void
    isAdmin: () => boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<AuthUser | null>(null)
    const [loading, setLoading] = useState(true)

    useEffect(() => {
        const token = localStorage.getItem('token')
        if (!token) {
            setLoading(false)
            return
        }
        apiClient
            .get('/auth/me')
            .then((res) => setUser(res.data))
            .catch(() => {
                localStorage.removeItem('token')
                setUser(null)
            })
            .finally(() => setLoading(false))
    }, [])

    const login = (token: string, user: AuthUser) => {
        localStorage.setItem('token', token)
        setUser(user)
    }

    const logout = () => {
        localStorage.removeItem('token')
        setUser(null)
        apiClient.post('/auth/logout').catch(() => {})
    }

    const isAdmin = () => user?.role === 'admin'

    return (
        <AuthContext.Provider value={{ user, loading, login, logout, isAdmin }}>
            {children}
        </AuthContext.Provider>
    )
}

export function useAuth(): AuthContextValue {
    const ctx = useContext(AuthContext)
    if (!ctx) throw new Error('useAuth must be used within an AuthProvider')
    return ctx
}
