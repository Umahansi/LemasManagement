import { useCallback, useEffect, useState } from 'react'
import axios from 'axios'
import { AlertTriangle, CheckCircle2, Copy, Loader2, Radio, RefreshCw } from 'lucide-react'
import {
    getWebhookStatus, registerWebhook,
    type WebhookRegistration, type WebhookStatus,
} from '../services/nestizService'

// Registering the webhook from inside the admin panel, rather than from a
// terminal.
//
// Two reasons it belongs here. The API key never has to leave the server: the
// button asks the server to register its own address using the key already in
// its environment, so a live key is never copied onto anyone's laptop. And the
// signing secret is issued exactly once and can never be fetched again - a
// value like that should not be arriving in a console log or a shell history,
// where it is easy to close the window on.
//
// The secret is shown once, here, and deliberately not stored: not in state
// beyond this render, not in localStorage, not sent anywhere else. It has one
// destination, the host's environment variables.

const errorOf = (err: unknown, fallback: string): string => {
    if (!axios.isAxiosError(err)) return fallback
    const d = err.response?.data as { message?: string; code?: string; requestId?: string } | undefined
    if (!d) return fallback
    return [d.message ?? fallback, d.code ? `(${d.code})` : '', d.requestId ? `· ${d.requestId}` : '']
        .filter(Boolean).join(' ')
}

export default function NestizWebhook() {
    const [status, setStatus] = useState<WebhookStatus | null>(null)
    const [issued, setIssued] = useState<WebhookRegistration | null>(null)
    const [busy, setBusy] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [copied, setCopied] = useState(false)
    const [loading, setLoading] = useState(true)

    const load = useCallback(async () => {
        try {
            setStatus(await getWebhookStatus())
            setError(null)
        } catch (err) {
            setError(errorOf(err, 'Could not read the webhook status'))
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        let cancelled = false
        getWebhookStatus()
            .then((s) => { if (!cancelled) { setStatus(s); setError(null) } })
            .catch((err: unknown) => { if (!cancelled) setError(errorOf(err, 'Could not read the webhook status')) })
            .finally(() => { if (!cancelled) setLoading(false) })
        return () => { cancelled = true }
    }, [])

    const onRegister = async () => {
        if (!window.confirm(
            'Register this site as the Nestiz webhook?\n\n'
            + 'Any webhook already registered for this mode is removed first, and Nestiz issues a new '
            + 'signing secret. The secret is shown ONCE and can never be retrieved again - have the '
            + 'hosting environment variables open before you continue.'
        )) return

        setBusy('register'); setError(null); setCopied(false)
        try {
            const result = await registerWebhook()
            setIssued(result)
            await load()
        } catch (err) {
            setError(errorOf(err, 'Could not register the webhook'))
        } finally {
            setBusy(null)
        }
    }

    if (loading) {
        return <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking the webhook...
        </div>
    }

    const live = status?.webhooks.filter((w) => w.enabled) ?? []
    const failing = live.some((w) => w.recentDeliveries.some((d) => (d.http_status ?? 200) >= 300))

    return (
        <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
            <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                    <Radio className="h-4 w-4" /> Webhook
                </span>
                {/* Account-wide, not per property: Nestiz keeps one set of
                    endpoints per mode, shared by every listing. */}
                <span className="text-xs text-muted-foreground">
                    one per {status?.mode ?? '?'} mode, shared by every property
                </span>
                <button
                    type="button" onClick={() => { setLoading(true); void load() }} disabled={busy !== null}
                    title="Re-check" className="ml-auto rounded border border-input px-1.5 py-0.5 hover:bg-muted disabled:opacity-50"
                >
                    <RefreshCw className="h-3 w-3" />
                </button>
            </div>

            {error && (
                <div className="rounded-md border border-red-200 bg-red-50 px-2 py-1.5 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                    {error}
                </div>
            )}

            <div className="space-y-1 text-xs">
                <div className="flex items-start gap-1.5">
                    {status?.secretConfigured
                        ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        : <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />}
                    <span className={status?.secretConfigured ? 'text-muted-foreground' : 'text-foreground'}>
                        {status?.secretConfigured
                            ? 'A signing secret is configured on this server'
                            : 'No signing secret on this server - every incoming webhook is rejected with 401'}
                    </span>
                </div>
                {live.length === 0 && (
                    <div className="flex items-start gap-1.5">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                        <span>Nothing registered. Bookings would only arrive on the 5-minute poll.</span>
                    </div>
                )}
                {live.map((w) => (
                    <div key={w.id} className="flex items-start gap-1.5">
                        {failing
                            ? <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                            : <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />}
                        <span className="min-w-0 break-all text-muted-foreground">
                            {w.url}
                            {w.recentDeliveries.length > 0 && (
                                <> &mdash; last {w.recentDeliveries.length} deliveries:{' '}
                                    {w.recentDeliveries.filter((d) => (d.http_status ?? 200) < 300).length} ok,{' '}
                                    {w.recentDeliveries.filter((d) => (d.http_status ?? 200) >= 300).length} failed
                                </>
                            )}
                        </span>
                    </div>
                ))}
            </div>

            <button
                type="button" onClick={onRegister} disabled={busy !== null}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-card px-3 text-sm font-medium hover:bg-muted disabled:opacity-50"
            >
                {busy === 'register' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radio className="h-3.5 w-3.5" />}
                {live.length ? 'Re-register this site' : 'Register this site'}
            </button>

            {/* Shown once. There is no second chance at this value. */}
            {issued?.secret && (
                <div className="space-y-2 rounded-md border-2 border-amber-400 bg-amber-50 p-3 dark:border-amber-500/50 dark:bg-amber-500/10">
                    <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                        Copy this now &mdash; it cannot be shown again
                    </p>
                    <p className="text-xs text-amber-800 dark:text-amber-300">
                        Set it as <code className="rounded bg-amber-100 px-1 dark:bg-amber-500/20">NESTIZ_WEBHOOK_SECRET</code> in
                        the hosting environment (Render &rarr; Environment), then redeploy. Until you do, every
                        incoming booking webhook is rejected.
                    </p>
                    <div className="flex items-center gap-2">
                        <code className="min-w-0 flex-1 break-all rounded bg-card px-2 py-1.5 font-mono text-xs text-foreground">
                            {issued.secret}
                        </code>
                        <button
                            type="button"
                            onClick={() => {
                                void navigator.clipboard?.writeText(issued.secret ?? '').then(
                                    () => setCopied(true),
                                    () => setCopied(false),
                                )
                            }}
                            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-input bg-card px-2 text-xs font-medium hover:bg-muted"
                        >
                            <Copy className="h-3.5 w-3.5" />{copied ? 'Copied' : 'Copy'}
                        </button>
                    </div>
                    <p className="text-xs text-amber-800 dark:text-amber-300">
                        Registered <code className="break-all">{issued.endpoint}</code> in <strong>{issued.mode}</strong> mode
                        {issued.removed.length > 0 && <> &middot; removed {issued.removed.length} previous endpoint(s)</>}
                    </p>
                    <button
                        type="button" onClick={() => { setIssued(null); setCopied(false) }}
                        className="text-xs font-medium text-amber-900 underline dark:text-amber-200"
                    >
                        I have saved it &mdash; hide
                    </button>
                </div>
            )}
        </div>
    )
}
