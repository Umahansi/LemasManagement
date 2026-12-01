import { useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import axios from 'axios'
import apiClient from '../../shared/services/apiClient'
import { useAuth } from './AuthContext'
import { logo } from '../../shared/global'

const MIN_PASSWORD_LENGTH = 8

type Mode = 'login' | 'register'

function LoginPage() {
    const navigate = useNavigate()
    const { login } = useAuth()
    const [searchParams] = useSearchParams()

    // Owners reach registration through a link Lemas sends them, which
    // carries their code: /login?invite=ABCD-1234. Staff just open /login and
    // never see the field, so nothing on their form hints at a code they
    // don't have. The form itself can't tell the two apart - the role lives
    // on the allowlist entry server-side - so the link, not the form, is what
    // distinguishes them.
    const invitedCode = searchParams.get('invite') ?? ''

    const [mode, setMode] = useState<Mode>(invitedCode ? 'register' : 'login')
    const [name, setName] = useState('')
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [inviteCode, setInviteCode] = useState(invitedCode)
    // An owner who mislaid the link can still reveal the field by hand rather
    // than being stuck with no way to enter a code they were given.
    const [showInvite, setShowInvite] = useState(Boolean(invitedCode))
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
                : await apiClient.post('/auth/register', {
                    name,
                    email,
                    password,
                    ...(inviteCode.trim() ? { inviteCode: inviteCode.trim() } : {}),
                })
            await login(response.data.token, response.data.user)
            // Owners have no business in the staff shell - send them straight
            // to the portal instead of letting ProtectedRoute bounce them.
            // Clients use the same app; the layout's guard sends them to a section they can see.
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
        <div className="flex min-h-screen w-full items-center justify-center bg-muted px-4">
            <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-8 shadow-sm">
                <div className="flex flex-col items-center text-center">
                    <img src={logo} alt="Lemas Management" className="h-20 w-auto object-contain" />
                    <h1 className="mt-4 text-lg font-semibold text-foreground">Lemas Management</h1>
                    <p className="mt-1 text-sm text-muted-foreground">
                        {mode === 'login' ? 'Sign in to continue.' : 'Create your account to continue.'}
                    </p>
                </div>

                <form onSubmit={handleSubmit} className="mt-8 space-y-4">
                    {mode === 'register' && (
                        <div>
                            <label className="text-sm font-medium text-foreground">Name</label>
                            <input
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                required
                                className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm text-foreground outline-none focus:border-ring"
                            />
                        </div>
                    )}

                    <div>
                        <label className="text-sm font-medium text-foreground">Email</label>
                        <input
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            required
                            className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm text-foreground outline-none focus:border-ring"
                        />
                    </div>

                    <div>
                        <label className="text-sm font-medium text-foreground">Password</label>
                        <input
                            type="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                            minLength={mode === 'register' ? MIN_PASSWORD_LENGTH : undefined}
                            className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm text-foreground outline-none focus:border-ring"
                        />
                        {mode === 'register' && (
                            <p className="mt-1 text-xs text-muted-foreground">At least {MIN_PASSWORD_LENGTH} characters.</p>
                        )}
                    </div>

                    {mode === 'register' && showInvite && (
                        <div>
                            <label className="text-sm font-medium text-foreground">Invite code</label>
                            <input
                                value={inviteCode}
                                onChange={(e) => setInviteCode(e.target.value)}
                                placeholder="ABCD-1234"
                                autoCapitalize="characters"
                                className="mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm uppercase tracking-wide text-foreground outline-none focus:border-ring"
                            />
                            <p className="mt-1 text-xs text-muted-foreground">The code Lemas Management sent you.</p>
                        </div>
                    )}

                    {error && (
                        <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-center text-sm text-destructive">
                            {error}
                        </p>
                    )}

                    <button
                        type="submit"
                        disabled={submitting}
                        className="w-full rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                    >
                        {submitting ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}
                    </button>
                </form>

                {mode === 'register' && !showInvite && (
                    <p className="mt-4 text-center text-xs text-muted-foreground">
                        <button
                            type="button"
                            onClick={() => setShowInvite(true)}
                            className="hover:text-foreground hover:underline"
                        >
                            I have an invite code
                        </button>
                    </p>
                )}

                <p className="mt-4 text-center text-sm text-muted-foreground">
                    {mode === 'login' ? (
                        <>Need an account? <button type="button" onClick={() => switchMode('register')} className="font-semibold text-primary hover:text-primary/80">Register</button></>
                    ) : (
                        <>Already have an account? <button type="button" onClick={() => switchMode('login')} className="font-semibold text-primary hover:text-primary/80">Sign in</button></>
                    )}
                </p>
            </div>
        </div>
    )
}

export default LoginPage
