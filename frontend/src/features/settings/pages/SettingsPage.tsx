import { useEffect, useState } from 'react';
import { Bell, BellOff, BellRing } from 'lucide-react';
import { getPushStatus, subscribeToPush, unsubscribeFromPush, type PushStatus } from '../../../shared/utils/push';

function SettingsPage() {
    const [status, setStatus] = useState<PushStatus | 'loading'>('loading');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        getPushStatus().then(setStatus);
    }, []);

    const handleEnable = async () => {
        setBusy(true);
        setError(null);
        try {
            await subscribeToPush();
            setStatus(await getPushStatus());
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not enable notifications. Please try again.');
        } finally {
            setBusy(false);
        }
    };

    const handleDisable = async () => {
        setBusy(true);
        setError(null);
        try {
            await unsubscribeFromPush();
            setStatus(await getPushStatus());
        } catch (err) {
            setError('Could not disable notifications. Please try again.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="bg-card text-foreground p-4 h-full flex flex-col space-y-4">
            <div>
                <h1 className="text-xl font-semibold text-foreground">Settings</h1>
                <p className="text-sm text-muted-foreground">Manage your notification preferences for this device.</p>
            </div>

            <div className="border border-border bg-muted p-4 rounded-lg space-y-3 max-w-lg">
                <div className="flex items-start gap-3">
                    <div className="rounded-lg bg-card border border-border p-2">
                        {status === 'subscribed' ? (
                            <BellRing className="h-5 w-5 text-primary" />
                        ) : status === 'unsupported' || status === 'denied' ? (
                            <BellOff className="h-5 w-5 text-muted-foreground" />
                        ) : (
                            <Bell className="h-5 w-5 text-muted-foreground" />
                        )}
                    </div>
                    <div className="flex-1 space-y-1">
                        <p className="text-sm font-medium text-foreground">Push notifications</p>
                        <p className="text-sm text-muted-foreground">
                            {status === 'loading' && 'Checking notification status...'}
                            {status === 'subscribed' && 'Enabled on this device. You will be notified about new bookings.'}
                            {status === 'available' && 'Permission granted, but not enabled on this device yet.'}
                            {status === 'default' && 'Get notified in this browser when a new booking comes in.'}
                            {status === 'denied' && 'Notifications are blocked for this site in your browser settings. Update your browser permissions to enable them.'}
                            {status === 'unsupported' && "This browser doesn't support push notifications. On iOS, add this site to your home screen first (Safari 16.4+)."}
                        </p>
                    </div>
                </div>

                {error && (
                    <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                        {error}
                    </p>
                )}

                {(status === 'default' || status === 'available') && (
                    <button
                        type="button"
                        onClick={handleEnable}
                        disabled={busy}
                        className="flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 disabled:opacity-50"
                    >
                        {busy ? 'Enabling...' : 'Enable notifications'}
                    </button>
                )}

                {status === 'subscribed' && (
                    <button
                        type="button"
                        onClick={handleDisable}
                        disabled={busy}
                        className="flex h-10 items-center gap-1.5 rounded-lg border border-input bg-card px-4 text-sm font-semibold text-foreground shadow-sm hover:bg-muted disabled:opacity-50"
                    >
                        {busy ? 'Disabling...' : 'Disable notifications'}
                    </button>
                )}
            </div>
        </div>
    );
}

export default SettingsPage;
