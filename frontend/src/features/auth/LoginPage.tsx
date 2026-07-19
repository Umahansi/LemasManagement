import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import axios from 'axios'
import apiClient from '../../shared/services/apiClient'
import { useAuth } from './AuthContext'
import { logo } from '../../shared/global'

const MIN_PASSWORD_LENGTH = 8

type Mode = 'login' | 'register'

function LoginPage() {
    const navigate = useNavigate()
    const { login } = useAuth()
    const [mode, setMode] = useState<Mode>('login')
    const [name, setName] = useState('')
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [error, setError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)

    const switchMode = (next: Mode) => {
        setMode(next)
        setError(null)
        setPassword('')
    }

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault()
        setError(null)

        if (mode === 'register' && password.length < MIN_PASSWORD_LENGTH) {
            setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`)
            return
        }

        setSubmitting(true)
        try {
            const response = mode === 'login'
                ? await apiClient.post('/auth/login', { email, password })
                : await apiClient.post('/auth/register', { name, email, password })
            login(response.data.token, response.data.user)
            navigate('/', { replace: true })
        } catch (err) {
            if (axios.isAxiosError(err) && err.response?.data?.message) {
                setError(err.response.data.message)
            } else {
                setError(mode === 'login' ? 'Could not sign in. Please try again.' : 'Could not create your account. Please try again.')
            }
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <div className="flex min-h-screen w-full items-center justify-center bg-slate-50 px-4">
            <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
                <div className="flex flex-col items-center text-center">
                    <img src={logo} alt="Lemas Management" className="h-20 w-auto object-contain" />
                    <h1 className="mt-4 text-lg font-semibold text-slate-900">Lemas Management</h1>
                    <p className="mt-1 text-sm text-slate-500">
                        {mode === 'login' ? 'Sign in to continue.' : 'Create your account to continue.'}
                    </p>
                </div>

                <form onSubmit={handleSubmit} className="mt-8 space-y-4">
                    {mode === 'register' && (
                        <div>
                            <label className="text-sm font-medium text-slate-700">Name</label>
                            <input
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                required
                                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-emerald-500"
                            />
                        </div>
                    )}

                    <div>
                        <label className="text-sm font-medium text-slate-700">Email</label>
                        <input
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            required
                            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-emerald-500"
                        />
                    </div>

                    <div>
                        <label className="text-sm font-medium text-slate-700">Password</label>
                        <input
                            type="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                            minLength={mode === 'register' ? MIN_PASSWORD_LENGTH : undefined}
                            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-emerald-500"
                        />
                        {mode === 'register' && (
                            <p className="mt-1 text-xs text-slate-400">At least {MIN_PASSWORD_LENGTH} characters.</p>
                        )}
                    </div>

                    {error && (
                        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-center text-sm text-red-600">
                            {error}
                        </p>
                    )}

                    <button
                        type="submit"
                        disabled={submitting}
                        className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                        {submitting ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}
                    </button>
                </form>

                <p className="mt-4 text-center text-sm text-slate-500">
                    {mode === 'login' ? (
                        <>Need an account? <button type="button" onClick={() => switchMode('register')} className="font-semibold text-emerald-600 hover:text-emerald-700">Register</button></>
                    ) : (
                        <>Already have an account? <button type="button" onClick={() => switchMode('login')} className="font-semibold text-emerald-600 hover:text-emerald-700">Sign in</button></>
                    )}
                </p>
            </div>
        </div>
    )
}

export default LoginPage
