import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import axios from 'axios'
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, BedDouble, Check, CheckCircle2, Copy, Info, Loader2, RefreshCw, Unplug } from 'lucide-react'
import { useAuth } from '../../auth/AuthContext'
import ChannelMark from '../components/ChannelMark'
import { channelFor } from '../components/channels'
import {
    getChannelConnections,
    lemasExportLink,
    saveChannelLink,
    syncChannelsNow,
    type ChannelConnectionRow,
    type ChannelKey,
    type ChannelOverview,
} from '../../channels/services/channelService'

const SITE_ORDER: ChannelKey[] = ['booking.com', 'airbnb', 'expedia', 'agoda']

// Where each site keeps its calendar sync settings.
const WHERE: Record<ChannelKey, { get: string; paste: string }> = {
    'booking.com': {
        get: 'Extranet → Rates & availability → Sync calendars → Add calendar connection → copy the export link',
        paste: 'Extranet → Rates & availability → Sync calendars → Add calendar connection → import',
    },
    airbnb: {
        get: 'Calendar → Availability → Connect calendars → Connect another calendar → copy the Airbnb link',
        paste: 'Calendar → Availability → Connect calendars → Connect another calendar → paste',
    },
    expedia: {
        get: 'Partner Central → Connect your calendars with iCal → copy your Expedia Group export link',
        paste: 'Partner Central → Connect your calendars with iCal → Add another calendar',
    },
    agoda: {
        get: 'YCS → Calendar connections with other sites → Copy calendar link',
        paste: 'YCS → Calendar connections with other sites → Connect calendars',
    },
}

const timeAgo = (iso: string | null) => {
    if (!iso) return null
    const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
    if (mins < 1) return 'just now'
    if (mins < 60) return `${mins} min ago`
    const hrs = Math.round(mins / 60)
    if (hrs < 24) return `${hrs} h ago`
    return new Date(iso).toLocaleDateString()
}

function StatusPill({ row }: { row: ChannelConnectionRow }) {
    if (!row.importUrl) {
        return <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">Not connected</span>
    }
    if (row.lastStatus === 'error') {
        return (
            <span title={row.lastError ?? undefined} className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700 ring-1 ring-inset ring-red-600/20 dark:bg-red-500/10 dark:text-red-400">
                <AlertTriangle className="h-3.5 w-3.5" /> Can't read link
            </span>
        )
    }
    if (row.lastStatus === 'ok') {
        return (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" /> Okay
            </span>
        )
    }
    return <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400">Waiting for first sync</span>
}

function ChannelRow({
    propertyId,
    row,
    canEdit,
    onSaved,
}: {
    propertyId: string
    row: ChannelConnectionRow
    canEdit: boolean
    onSaved: (data: ChannelOverview) => void
}) {
    const channel = channelFor(row.channel)
    const [url, setUrl] = useState(row.importUrl)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [copied, setCopied] = useState(false)
    const exportLink = lemasExportLink(propertyId, row.unitId, row.channel)
    const dirty = url.trim() !== row.importUrl

    const save = async (value: string) => {
        setSaving(true)
        setError(null)
        try {
            onSaved(await saveChannelLink({ propertyId, unitId: row.unitId, channel: row.channel, importUrl: value.trim() }))
            setUrl(value.trim())
        } catch (err) {
            setError(axios.isAxiosError(err) && err.response?.data?.message ? err.response.data.message : 'Could not save the link.')
        } finally {
            setSaving(false)
        }
    }

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(exportLink)
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
        } catch {
            setError(`Copy failed - select and copy this link: ${exportLink}`)
        }
    }

    return (
        <div className="grid gap-4 border-t border-border px-5 py-4 first:border-t-0 lg:grid-cols-[200px_minmax(0,1fr)_minmax(0,1fr)]">
            {/* Site */}
            <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: channel.bg }}>
                    <ChannelMark channel={channel} size={18} />
                </span>
                <div className="min-w-0">
                    <p className="font-semibold text-foreground">{channel.label}</p>
                    <div className="mt-1">
                        <StatusPill row={row} />
                    </div>
                    {row.importUrl && row.lastSyncAt && (
                        <p className="mt-1 text-xs text-muted-foreground">
                            Synced {timeAgo(row.lastSyncAt)}
                            {row.lastStatus === 'ok' && row.lastEventCount != null && ` · ${row.lastEventCount} in feed`}
                        </p>
                    )}
                </div>
            </div>

            {/* Import: site -> Lemas */}
            <div className="min-w-0">
                <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <ArrowDownToLine className="h-3.5 w-3.5" /> {channel.label} → Lemas
                </p>
                <div className="flex gap-2">
                    <input
                        type="url"
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        disabled={!canEdit || saving}
                        placeholder={`Paste ${channel.label}'s export link`}
                        aria-label={`${channel.label} calendar link`}
                        className="h-10 min-w-0 flex-1 rounded-md border border-input bg-card px-3 font-mono text-xs text-foreground outline-none focus:ring-2 focus:ring-ring/25 disabled:bg-muted disabled:text-muted-foreground"
                    />
                    {canEdit && dirty && (
                        <button
                            type="button"
                            onClick={() => save(url)}
                            disabled={saving}
                            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
                        >
                            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                            Save
                        </button>
                    )}
                    {canEdit && !dirty && row.importUrl && (
                        <button
                            type="button"
                            onClick={() => {
                                if (window.confirm(`Stop reading ${channel.label}'s calendar for this room? Bookings already synced stay in Lemas.`)) save('')
                            }}
                            disabled={saving}
                            title="Disconnect"
                            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-border px-3 text-sm font-medium text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        >
                            <Unplug className="h-4 w-4" />
                        </button>
                    )}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Get it from: {WHERE[row.channel].get}</p>
                {row.lastStatus === 'error' && row.lastError && row.importUrl && (
                    <p className="mt-1 text-xs text-destructive">Last attempt: {row.lastError}</p>
                )}
                {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
            </div>

            {/* Export: Lemas -> site */}
            <div className="min-w-0">
                <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <ArrowUpFromLine className="h-3.5 w-3.5" /> Lemas → {channel.label}
                </p>
                <div className="flex gap-2">
                    <input
                        readOnly
                        value={exportLink}
                        onFocus={(e) => e.target.select()}
                        aria-label={`Lemas link for ${channel.label}`}
                        className="h-10 min-w-0 flex-1 rounded-md border border-input bg-muted px-3 font-mono text-xs text-muted-foreground outline-none"
                    />
                    <button
                        type="button"
                        onClick={copy}
                        className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground hover:bg-muted"
                    >
                        {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                        {copied ? 'Copied' : 'Copy'}
                    </button>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Paste into: {WHERE[row.channel].paste}</p>
            </div>
        </div>
    )
}

function SyncCalendarsPage() {
    const { id } = useParams()
    const { isAdmin } = useAuth()
    const [data, setData] = useState<ChannelOverview | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [syncing, setSyncing] = useState(false)
    const [loadedFor, setLoadedFor] = useState(id)
    if (loadedFor !== id) {
        setLoadedFor(id)
        setData(null)
    }

    useEffect(() => {
        if (!id) return
        let cancelled = false
        getChannelConnections(id)
            .then((d) => !cancelled && setData(d))
            .catch(() => !cancelled && setError('Could not load calendar connections.'))
        return () => {
            cancelled = true
        }
    }, [id])

    const runSync = async () => {
        if (!id) return
        setSyncing(true)
        setError(null)
        try {
            setData(await syncChannelsNow(id))
        } catch {
            setError('Sync failed - please try again.')
        } finally {
            setSyncing(false)
        }
    }

    const canEdit = isAdmin()
    const scopes: { unitId: string | null; title: string; subtitle?: string }[] = data
        ? data.units.length
            ? data.units.map((u) => ({ unitId: u._id, title: u.name, subtitle: [u.type, u.status !== 'Active' ? 'Inactive' : null].filter(Boolean).join(' · ') }))
            : [{ unitId: null, title: data.property.title, subtitle: 'Whole property' }]
        : []
    const connected = data?.connections.filter((c) => c.importUrl).length ?? 0
    const failing = data?.connections.filter((c) => c.importUrl && c.lastStatus === 'error').length ?? 0

    return (
        <div className="flex h-full flex-col bg-card text-foreground">
            <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border px-4 py-4 sm:px-6">
                <div className="min-w-0">
                    <p className="text-sm font-medium">
                        {connected} {connected === 1 ? 'calendar' : 'calendars'} connected
                        {failing > 0 && <span className="ml-2 font-semibold text-destructive">· {failing} need attention</span>}
                    </p>
                    <p className="text-xs text-muted-foreground">Lemas checks every connected calendar every 15 minutes.</p>
                </div>
                <button
                    type="button"
                    onClick={runSync}
                    disabled={syncing || !data}
                    className="ml-auto inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 disabled:opacity-60"
                >
                    <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
                    {syncing ? 'Syncing…' : 'Sync now'}
                </button>
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-6">
                <div className="flex gap-3 rounded-xl border border-gold/30 bg-gold-soft px-4 py-3 text-sm text-foreground">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
                    <div className="space-y-1">
                        <p>
                            <span className="font-semibold">Lemas is the hub.</span> For each site, paste its export link into{' '}
                            <span className="font-medium">{'Site → Lemas'}</span> so its reservations come in, and paste the{' '}
                            <span className="font-medium">{'Lemas → Site'}</span> link into that site so dates booked anywhere else are closed there.
                        </p>
                        <p className="hidden text-muted-foreground sm:block">
                            Calendar links only share dates - sites don't send guest names or prices this way, so those are added on the booking. Sites
                            refresh imported calendars every 1-3 hours. While switching over you can keep the existing site-to-site links; Lemas won't
                            create the same stay twice.
                        </p>
                    </div>
                </div>

                {error && <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
                {!canEdit && data && (
                    <p className="text-sm text-muted-foreground">Only admins can add or change calendar links. You can copy the Lemas links and run a sync.</p>
                )}

                {!data && !error && (
                    <div className="space-y-3" aria-busy="true">
                        {Array.from({ length: 3 }).map((_, i) => (
                            <div key={i} className="h-28 animate-pulse rounded-xl bg-muted" />
                        ))}
                    </div>
                )}

                {data &&
                    id &&
                    scopes.map((scope) => (
                        <section key={scope.unitId ?? 'property'} className="overflow-hidden rounded-xl border border-border">
                            <header className="flex items-center gap-2 border-b border-border bg-secondary px-5 py-3">
                                <BedDouble className="h-4 w-4 text-secondary-foreground" />
                                <h2 className="font-semibold text-secondary-foreground">{scope.title}</h2>
                                {scope.subtitle && <span className="text-xs text-muted-foreground">{scope.subtitle}</span>}
                            </header>
                            {SITE_ORDER.map((ch) => {
                                const row = data.connections.find((c) => c.unitId === scope.unitId && c.channel === ch)
                                return row ? (
                                    <ChannelRow
                                        key={`${scope.unitId}-${ch}-${row.importUrl}`}
                                        propertyId={id}
                                        row={row}
                                        canEdit={canEdit}
                                        onSaved={setData}
                                    />
                                ) : null
                            })}
                        </section>
                    ))}
            </div>
        </div>
    )
}

export default SyncCalendarsPage
