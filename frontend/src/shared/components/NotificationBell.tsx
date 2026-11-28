import { useEffect, useRef, useState } from 'react'
import { Bell, BellOff, BellRing, Loader2 } from 'lucide-react'
import { getPushStatus, subscribeToPush, unsubscribeFromPush, type PushStatus } from '../utils/push'

// Set when someone turns notifications off on this device - the only case
// where we don't switch them on automatically.
const OPT_OUT_KEY = 'pushOptOut'
const optedOut = () => localStorage.getItem(OPT_OUT_KEY) === '1'

/**
 * Top-bar bell: push notifications are ON by default on every device.
 * - Permission already granted -> subscribes silently on load.
 * - Never asked -> asks on the first click anywhere (browsers only allow the
 *   prompt after a user gesture).
 * - Clicking the bell turns them off/on for this device.
 */
function NotificationBell() {
    const [status, setStatus] = useState<PushStatus | 'loading'>('loading')
    const [busy, setBusy] = useState(false)
    const [message, setMessage] = useState<string | null>(null)
    const autoTried = useRef(false)

    const refresh = async () => setStatus(await getPushStatus())

    const enable = async (quiet = false) => {
        setBusy(true)
        try {
            await subscribeToPush()
            localStorage.removeItem(OPT_OUT_KEY)
            if (!quiet) flash('Notifications on for this device')
        } catch (err) {
            if (!quiet) flash(err instanceof Error ? err.message : 'Could not turn on notifications')
        } finally {
            setBusy(false)
            refresh()
        }
    }

    const disable = async () => {
        setBusy(true)
        try {
            await unsubscribeFromPush()
            localStorage.setItem(OPT_OUT_KEY, '1')
            flash('Notifications off for this device')
        } catch {
            flash('Could not turn off notifications')
        } finally {
            setBusy(false)
            refresh()
        }
    }

    const flashTimer = useRef<number | undefined>(undefined)
    const flash = (text: string) => {
        setMessage(text)
        window.clearTimeout(flashTimer.current)
        flashTimer.current = window.setTimeout(() => setMessage(null), 3500)
    }

    // On by default.
    useEffect(() => {
        let cancelled = false
        getPushStatus().then((s) => {
            if (cancelled) return
            setStatus(s)
            if (autoTried.current || optedOut()) return
            autoTried.current = true
            if (s === 'available') {
                enable(true)
            } else if (s === 'default') {
                const onFirstClick = () => {
                    window.removeEventListener('pointerdown', onFirstClick)
                    if (!optedOut()) enable(true)
                }
                window.addEventListener('pointerdown', onFirstClick, { once: true })
            }
        })
        return () => {
            cancelled = true
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const on = status === 'subscribed'
    const blocked = status === 'denied'
    const unsupported = status === 'unsupported'
    const title = unsupported
        ? 'Notifications are not supported in this browser'
        : blocked
          ? 'Notifications are blocked - allow them in the browser site settings'
          : on
            ? 'Notifications on - click to turn off'
            : 'Notifications off - click to turn on'

    return (
        <div className="relative">
            <button
                type="button"
                onClick={() => (on ? disable() : enable())}
                disabled={busy || status === 'loading' || unsupported || blocked}
                aria-label={title}
                title={title}
                className="relative rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
            >
                {busy || status === 'loading' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                ) : on ? (
                    <BellRing className="h-4 w-4 text-primary" />
                ) : blocked || unsupported ? (
                    <BellOff className="h-4 w-4" />
                ) : (
                    <Bell className="h-4 w-4" />
                )}
                {on && <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />}
            </button>
            {message && (
                <div className="absolute right-0 top-full z-50 mt-2 whitespace-nowrap rounded-md bg-foreground px-2.5 py-1.5 text-xs font-medium text-background shadow-lg">
                    {message}
                </div>
            )}
        </div>
    )
}

export default NotificationBell
