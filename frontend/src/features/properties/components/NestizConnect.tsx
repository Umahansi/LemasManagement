import { useCallback, useEffect, useState } from 'react'
import axios from 'axios'
import {
    AlertTriangle, CheckCircle2, Circle, Link2, Loader2, Pause, Play, Plug, RefreshCw, Unplug,
} from 'lucide-react'
import {
    activateChannel, addRateMapping, beginPriceSwitch, channelAction, connectChannel, disconnectChannel,
    finishPriceSwitch, getChannelOptions, getChannelPreview, getHeldRooms, getLiveChannels, getPlatforms,
    getPreflight, getRateMappings, saveHeldRooms, setChannelAdjustment,
    type ChannelOption, type ChannelOptionsResponse, type ChannelPreview, type HeldConflict, type HeldNight,
    type LiveChannel, type NestizPlatform, type Preflight, type RateMapping,
} from '../services/nestizService'

// Connecting one room type's listing to a platform.
//
// Activation is the step that matters: the moment a platform goes live it
// starts selling from whatever Nestiz holds. So the preflight list is shown
// before the button, and the button stays disabled until every line passes -
// not as a formality, but because activating with an empty calendar sells
// nothing and activating before the existing bookings are pushed sells rooms
// that are already occupied.

/** What the Nestiz routes return on failure - see `fail` in nestizRoute.ts. */
type NestizErrorBody = {
    message?: string
    code?: string
    details?: unknown
    requestId?: string
}

const errorOf = (err: unknown, fallback: string): string => {
    if (!axios.isAxiosError(err)) return fallback
    const data: NestizErrorBody | undefined = err.response?.data
    if (!data) return fallback
    // Nestiz's own code and request id are worth surfacing verbatim: the code
    // is what to act on, and the request id is what their support asks for.
    const parts = [data.message ?? fallback]
    if (data.code) parts.push(`(${data.code})`)
    if (data.details) parts.push(JSON.stringify(data.details))
    if (data.requestId) parts.push(`· Nestiz-Request-Id ${data.requestId}`)
    return parts.join(' ')
}

const STATUS_STYLE: Record<string, string> = {
    connected: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
    authorized: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
    authorizing: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
    verifying: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
    failed: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
    disconnected: 'bg-muted text-muted-foreground',
}

export default function NestizConnect({
    roomTypeId, roomTypeLabel, onChanged,
}: { roomTypeId: string; roomTypeLabel: string; onChanged?: () => void }) {
    const [platforms, setPlatforms] = useState<NestizPlatform[]>([])
    const [live, setLive] = useState<LiveChannel[]>([])
    const [preflight, setPreflight] = useState<Preflight | null>(null)
    const [channel, setChannel] = useState('booking')
    const [hotelId, setHotelId] = useState('')
    const [creds, setCreds] = useState<Record<string, string>>({})
    const [options, setOptions] = useState<ChannelOption[] | null>(null)
    /** What the server said about this room type when the options were read. */
    const [optionsFor, setOptionsFor] = useState<ChannelOptionsResponse['roomType'] | null>(null)
    const [chosen, setChosen] = useState<string>('')
    const [busy, setBusy] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
    const [loading, setLoading] = useState(true)

    // ---- per-platform pricing: adjustment, preview, extra rates ----------
    const [pricingOpenFor, setPricingOpenFor] = useState<string | null>(null)
    const [preview, setPreview] = useState<ChannelPreview | null>(null)
    const [adjustInput, setAdjustInput] = useState('')
    const [mappings, setMappings] = useState<{ mapped: RateMapping[]; options: ChannelOption[] } | null>(null)
    const [mapOptionId, setMapOptionId] = useState('')
    const [mapAdjust, setMapAdjust] = useState('')

    // ---- rooms held back, on top of real bookings - affects every platform
    // on this listing at once, not one channel, so it is its own panel.
    const [heldOpen, setHeldOpen] = useState(false)
    const [heldUnits, setHeldUnits] = useState(0)
    const [heldRanges, setHeldRanges] = useState<{ from: string; to: string; held: number }[]>([])
    const [heldNights, setHeldNights] = useState<HeldNight[] | null>(null)
    const [heldConflicts, setHeldConflicts] = useState<HeldConflict[]>([])
    const [heldFrom, setHeldFrom] = useState('')
    const [heldTo, setHeldTo] = useState('')
    const [heldCount, setHeldCount] = useState('')

    const refresh = useCallback(async () => {
        try {
            const [p, l, f] = await Promise.all([
                getPlatforms().catch(() => ({ main: [] as NestizPlatform[], all: [] as NestizPlatform[] })),
                getLiveChannels(roomTypeId).catch(() => ({ data: [] as LiveChannel[] })),
                getPreflight(roomTypeId).catch(() => null),
            ])
            setPlatforms(p.main)
            setLive(l.data ?? [])
            setPreflight(f)
        } finally {
            setLoading(false)
        }
    }, [roomTypeId])

    useEffect(() => {
        let cancelled = false
        void (async () => { await refresh(); if (cancelled) return })()
        return () => { cancelled = true }
    }, [refresh])

    const run = async (key: string, work: () => Promise<string>) => {
        setBusy(key); setError(null); setNotice(null)
        try {
            setNotice(await work())
            await refresh()
            onChanged?.()
        } catch (err) {
            setError(errorOf(err, 'That did not work'))
        } finally {
            setBusy(null)
        }
    }

    const platform = platforms.find((p) => p.channel === channel)
    const connected = live.find((c) => c.channel === channel)

    const onConnect = () => run('connect', async () => {
        const result = await connectChannel(roomTypeId, {
            channel,
            ...(hotelId.trim() ? { hotelId: hotelId.trim() } : {}),
            ...(Object.keys(creds).length ? { credentials: creds } : {}),
            // Where the platform sends the owner back to after they approve.
            ...(platform?.connection === 'oauth' ? { returnUrl: window.location.href } : {}),
        })
        if (result.authorization_url) {
            // oauth platforms need the owner to approve on their own site.
            window.open(result.authorization_url, '_blank', 'noopener')
            return `Opened ${platform?.name ?? channel} to approve the connection. Come back here once it is done, then load the rooms.`
        }
        return `${platform?.name ?? channel} is ${result.status ?? 'connected'}. Now choose which room it maps to.`
    })

    const onLoadOptions = () => run('options', async () => {
        const result = await getChannelOptions(roomTypeId, channel)
        setOptions(result.options)
        setOptionsFor(result.roomType)
        // Deliberately nothing preselected. Picking the first row for them
        // is how "Deluxe Twin" got chosen for "Deluxe Family room": the
        // mapping decides which beds are sold, and a default is an answer
        // nobody gave.
        setChosen('')
        return `${result.options.length} room/rate combination(s) offered. Choose the one that matches ${roomTypeLabel}.`
    })

    const onActivate = () => run('activate', async () => {
        const option = options?.find((o) => o.optionId === chosen)
        await activateChannel(roomTypeId, channel, { optionId: chosen })
        setOptions(null)
        return `Live on ${platform?.name ?? channel}`
            + (option && Object.keys(option.plan.willSend).length
                ? ` with ${JSON.stringify(option.plan.willSend)} sent for occupancy pricing.`
                : '.')
    })

    const loadPricing = async (ch: string) => {
        const [p, m] = await Promise.all([
            getChannelPreview(roomTypeId, ch).catch(() => null),
            getRateMappings(roomTypeId, ch).catch(() => null),
        ])
        setPreview(p); setMappings(m)
        setAdjustInput(String(p?.plans.find((pl) => pl.key === 'main')?.adjustmentUSD ?? 0))
    }

    const onTogglePricing = (ch: string) => {
        if (pricingOpenFor === ch) { setPricingOpenFor(null); return }
        setPricingOpenFor(ch); setPreview(null); setMappings(null)
        void loadPricing(ch)
    }

    const onSaveAdjustment = (ch: string) => run('adjust', async () => {
        const value = Number(adjustInput)
        if (!Number.isFinite(value)) throw new Error('Enter a number')
        const result = await setChannelAdjustment(roomTypeId, ch, value)
        await loadPricing(ch)
        return `${ch}: ${result.note ?? 'adjustment saved'}`
    })

    const onImportBookings = (ch: string) => run('import-bookings', async () => {
        const { result } = await channelAction(roomTypeId, ch, 'import-bookings') as { result?: Record<string, unknown> }
        // Nestiz's own count, surfaced rather than discarded: 0 means the
        // platform itself reports nothing to send, which is a different
        // problem from "Nestiz has them but Lemas never received them".
        return `${ch}: ${JSON.stringify(result ?? {})} - bookings arrive by webhook over the next few minutes, one by one.`
    })

    const onAddMapping = (ch: string) => run('map', async () => {
        if (!mapOptionId) throw new Error('Choose a rate to map')
        await addRateMapping(roomTypeId, ch, { optionId: mapOptionId, adjustmentUSD: Number(mapAdjust || 0) })
        setMapOptionId(''); setMapAdjust('')
        await loadPricing(ch)
        return `${ch}: extra rate mapped.`
    })

    const onBeginSwitch = (ch: string) => run('switch-begin', async () => {
        await beginPriceSwitch(roomTypeId, ch)
        await loadPricing(ch)
        return `${ch}: paused and snapshotted. Change the Lemas prices, then finish the switch.`
    })

    const onFinishSwitch = (ch: string, abandon: boolean) => run('switch-finish', async () => {
        const result = await finishPriceSwitch(roomTypeId, ch, { abandon })
        await loadPricing(ch)
        return `${ch}: ${result.message ?? (result.safe ? 'resumed, unchanged' : 'still paused')}`
    })

    const loadHeld = async () => {
        const result = await getHeldRooms(roomTypeId)
        setHeldUnits(result.units)
        setHeldRanges(result.heldRanges)
        setHeldNights(result.nights)
        setHeldConflicts(result.conflicts)
    }

    const onToggleHeld = () => {
        if (heldOpen) { setHeldOpen(false); return }
        setHeldOpen(true); setHeldNights(null)
        void loadHeld()
    }

    const onAddHeld = () => run('held', async () => {
        if (!heldFrom || !heldTo) throw new Error('Choose both dates')
        const held = Number(heldCount)
        if (!Number.isInteger(held) || held < 0) throw new Error('Rooms held must be a whole number, 0 or more')
        const next = [...heldRanges, { from: heldFrom, to: heldTo, held }]
        const result = await saveHeldRooms(roomTypeId, next)
        setHeldFrom(''); setHeldTo(''); setHeldCount('')
        await loadHeld()
        const problems = result.errors.length ? ` (${result.errors.join('; ')})` : ''
        return `Held ${held} room(s) ${heldFrom} to ${heldTo}: ${result.created} created, `
            + `${result.cancelled} released on Nestiz${problems}`
    })

    const onClearHeld = (range: { from: string; to: string; held: number }) => run('held', async () => {
        const next = heldRanges.filter((r) => !(r.from === range.from && r.to === range.to && r.held === range.held))
        const result = await saveHeldRooms(roomTypeId, next)
        await loadHeld()
        return `Hold on ${range.from}-${range.to} removed: ${result.cancelled} released on Nestiz`
    })

    if (loading) {
        return <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading platforms...
        </div>
    }

    const selectedOption = options?.find((o) => o.optionId === chosen)

    return (
        <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
            <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                <Plug className="h-4 w-4" /> Connect a platform &mdash; {roomTypeLabel}
                <button type="button" onClick={onToggleHeld}
                    className={`ml-auto rounded border border-input px-1.5 py-0.5 text-xs font-normal hover:bg-muted ${heldOpen ? 'bg-accent/40' : ''}`}>
                    Rooms held
                </button>
            </div>

            {heldOpen && (
                <div className="space-y-2 rounded-md border border-border bg-card p-2 text-[11px]">
                    <p className="text-muted-foreground">
                        Rooms deliberately withheld from sale, on top of real bookings - affects every connected
                        platform on this listing. {heldUnits} room(s) total.
                    </p>
                    {!heldNights ? <p className="text-muted-foreground">Loading…</p> : (
                        <>
                            {heldRanges.length === 0
                                ? <p className="text-muted-foreground">Nothing held right now.</p>
                                : heldRanges.map((r, i) => (
                                    <div key={i} className="flex items-center gap-2">
                                        <span>{r.from} to {r.to}: {r.held} held</span>
                                        <button type="button" disabled={busy !== null} onClick={() => onClearHeld(r)}
                                            className="rounded border border-input px-1.5 py-0.5 hover:bg-muted disabled:opacity-50">
                                            Clear
                                        </button>
                                    </div>
                                ))}

                            {heldConflicts.length > 0 && (
                                <div className="rounded border border-amber-400 bg-amber-50 p-1.5 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
                                    <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
                                    A real Lemas booking overlaps a hold - likely the same room counted twice:
                                    {heldConflicts.map((c, i) => (
                                        <div key={i}>{c.checkIn} to {c.checkOut} overlaps the {c.held}-held range {c.from}-{c.to}</div>
                                    ))}
                                </div>
                            )}

                            <div className="flex items-center gap-1.5 border-t border-border/40 pt-1.5">
                                <input type="date" value={heldFrom} onChange={(e) => setHeldFrom(e.target.value)}
                                    className="h-6 rounded border border-input bg-card px-1 text-foreground" />
                                <span>to</span>
                                <input type="date" value={heldTo} onChange={(e) => setHeldTo(e.target.value)}
                                    className="h-6 rounded border border-input bg-card px-1 text-foreground" />
                                <input value={heldCount} onChange={(e) => setHeldCount(e.target.value)} placeholder="rooms"
                                    className="h-6 w-14 rounded border border-input bg-card px-1 text-foreground" />
                                <button type="button" disabled={busy !== null} onClick={onAddHeld}
                                    className="rounded border border-input px-1.5 py-0.5 hover:bg-muted disabled:opacity-50">
                                    {busy === 'held' ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Hold'}
                                </button>
                            </div>
                        </>
                    )}
                </div>
            )}

            {error && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                    {error}
                </div>
            )}
            {notice && (
                <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                    {notice}
                </div>
            )}

            {/* What is already connected, with the controls for it. */}
            {live.length > 0 && (
                <div className="space-y-1.5">
                    {live.map((c) => (
                        <div key={c.channel} className="space-y-1.5 rounded-md border border-border/60 p-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium text-foreground">{c.channel}</span>
                                <span className={`rounded-full px-1.5 py-0.5 font-semibold uppercase ${STATUS_STYLE[String(c.status)] ?? 'bg-muted text-muted-foreground'}`}>
                                    {c.status}{c.paused ? ' · paused' : ''}
                                </span>
                                {c.external_title && <span className="text-muted-foreground">{c.external_title}</span>}
                                {c.error && <span className="text-red-600 dark:text-red-400">{c.error}</span>}
                                <span className="ml-auto flex gap-1">
                                    <button type="button" title="Per-platform price, extra rates and the safe price switch"
                                        disabled={busy !== null}
                                        onClick={() => onTogglePricing(c.channel)}
                                        className={`rounded border border-input px-1.5 py-0.5 hover:bg-muted disabled:opacity-50 ${pricingOpenFor === c.channel ? 'bg-accent/40' : ''}`}>
                                        Pricing
                                    </button>
                                    {/* Pause is the documented first move when a
                                        platform suddenly shows nothing for sale. */}
                                    <button type="button" title="Pause pushing to this platform, keeping the mapping"
                                        disabled={busy !== null}
                                        onClick={() => run('pause', async () => { await channelAction(roomTypeId, c.channel, 'pause'); return `${c.channel} paused.` })}
                                        className="rounded border border-input px-1.5 py-0.5 hover:bg-muted disabled:opacity-50">
                                        <Pause className="h-3 w-3" />
                                    </button>
                                    <button type="button" title="Resume, which resends the whole calendar"
                                        disabled={busy !== null}
                                        onClick={() => run('resume', async () => { await channelAction(roomTypeId, c.channel, 'resume'); return `${c.channel} resumed - the full calendar is being resent.` })}
                                        className="rounded border border-input px-1.5 py-0.5 hover:bg-muted disabled:opacity-50">
                                        <Play className="h-3 w-3" />
                                    </button>
                                    <button type="button" title="Resend the full calendar after fixing a rejected update"
                                        disabled={busy !== null}
                                        onClick={() => run('resync', async () => { await channelAction(roomTypeId, c.channel, 'resync'); return `${c.channel} resync started.` })}
                                        className="rounded border border-input px-1.5 py-0.5 hover:bg-muted disabled:opacity-50">
                                        <RefreshCw className="h-3 w-3" />
                                    </button>
                                    <button type="button" title="Disconnect and drop the mapping - prefer Pause"
                                        disabled={busy !== null}
                                        onClick={() => run('disconnect', async () => { await disconnectChannel(roomTypeId, c.channel); return `${c.channel} disconnected. Lemas's own iCal import for it is the authority again.` })}
                                        className="rounded border border-input px-1.5 py-0.5 text-red-600 hover:bg-muted disabled:opacity-50 dark:text-red-400">
                                        <Unplug className="h-3 w-3" />
                                    </button>
                                </span>
                            </div>

                            {pricingOpenFor === c.channel && (
                                <div className="space-y-2 rounded-md border border-border bg-card p-2 text-[11px]">
                                    {!preview ? (
                                        <p className="text-muted-foreground">Loading…</p>
                                    ) : (
                                        <>
                                            <p className="text-muted-foreground">
                                                {preview.pricing === 'per_person' ? 'Priced per guest' : preview.pricing === 'per_room' ? 'Priced per room' : 'Pricing model unknown'}
                                                {' '}({preview.pricingSource}) &middot; window {preview.window.from} to {preview.window.to}
                                                {preview.switchOpen && <span className="ml-1 font-semibold text-amber-600 dark:text-amber-400">· price switch open</span>}
                                            </p>

                                            {/* Item 1: fixed USD adjustment per night. */}
                                            <div className="flex items-center gap-1.5">
                                                <span className="text-muted-foreground">Adjustment (USD/night, main rate)</span>
                                                <input value={adjustInput} onChange={(e) => setAdjustInput(e.target.value)}
                                                    className="h-6 w-16 rounded border border-input bg-card px-1 text-foreground" />
                                                <button type="button" disabled={busy !== null} onClick={() => onSaveAdjustment(c.channel)}
                                                    className="rounded border border-input px-1.5 py-0.5 hover:bg-muted disabled:opacity-50">
                                                    {busy === 'adjust' ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Save'}
                                                </button>
                                                <button type="button" disabled={busy !== null} onClick={() => onImportBookings(c.channel)}
                                                    className="ml-auto rounded border border-input px-1.5 py-0.5 hover:bg-muted disabled:opacity-50">
                                                    {busy === 'import-bookings' ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Import existing bookings'}
                                                </button>
                                            </div>

                                            {/* Item 4: preview, per night / per guest / per plan. Nothing here is sent. */}
                                            {preview.plans.map((plan) => (
                                                <div key={plan.key} className="space-y-0.5">
                                                    <p className="font-medium text-foreground">{plan.label} (+{plan.adjustmentUSD})</p>
                                                    <div className="max-h-40 overflow-auto rounded border border-border/60">
                                                        <table className="w-full">
                                                            <tbody>
                                                                {plan.nights.slice(0, 14).map((n) => (
                                                                    <tr key={n.from} className="border-t border-border/40 first:border-t-0">
                                                                        <td className="px-1.5 py-0.5 text-muted-foreground">{n.from}{n.from !== n.to ? `–${n.to}` : ''}</td>
                                                                        <td className="px-1.5 py-0.5">
                                                                            {n.closed ? <span className="text-red-600 dark:text-red-400">closed</span>
                                                                                : n.rate === undefined ? <span className="text-muted-foreground">no price</span>
                                                                                : n.perGuest.length === 0 ? `US$ ${n.rate}`
                                                                                : n.perGuest.map((g) => (
                                                                                    <span key={g.guests} className={`mr-2 ${g.basis !== 'exact' ? 'text-amber-600 dark:text-amber-400' : ''}`}
                                                                                        title={g.basis !== 'exact' ? 'Not confirmed against the platform' : undefined}>
                                                                                        {g.guests}g: {g.price}
                                                                                    </span>
                                                                                ))}
                                                                        </td>
                                                                    </tr>
                                                                ))}
                                                            </tbody>
                                                        </table>
                                                    </div>
                                                </div>
                                            ))}

                                            {/* Item 3: linked rates - what is mapped, and mapping one more. */}
                                            {mappings && (
                                                <div className="space-y-1">
                                                    <p className="font-medium text-foreground">Linked rates</p>
                                                    {mappings.mapped.length === 0
                                                        ? <p className="text-muted-foreground">None mapped besides the main rate.</p>
                                                        : mappings.mapped.map((m) => (
                                                            <p key={m.optionId} className="text-muted-foreground">{m.label ?? m.optionId} &middot; +{m.adjustmentUSD ?? 0}</p>
                                                        ))}
                                                    <div className="flex items-center gap-1.5">
                                                        <select value={mapOptionId} onChange={(e) => setMapOptionId(e.target.value)}
                                                            className="h-6 rounded border border-input bg-card px-1 text-foreground">
                                                            <option value="">Choose a rate to map…</option>
                                                            {mappings.options.map((o) => (
                                                                <option key={o.optionId} value={o.optionId}>{o.rate_title ?? o.title ?? o.optionId}</option>
                                                            ))}
                                                        </select>
                                                        <input value={mapAdjust} onChange={(e) => setMapAdjust(e.target.value)} placeholder="+/- USD"
                                                            className="h-6 w-16 rounded border border-input bg-card px-1 text-foreground" />
                                                        <button type="button" disabled={busy !== null} onClick={() => onAddMapping(c.channel)}
                                                            className="rounded border border-input px-1.5 py-0.5 hover:bg-muted disabled:opacity-50">
                                                            Map
                                                        </button>
                                                    </div>
                                                </div>
                                            )}

                                            {/* Item 5: the safe switch - pause, re-price, preview, resume. */}
                                            <div className="flex items-center gap-1.5 border-t border-border/40 pt-1.5">
                                                <span className="text-muted-foreground">Safe price switch:</span>
                                                {!preview.switchOpen ? (
                                                    <button type="button" disabled={busy !== null} onClick={() => onBeginSwitch(c.channel)}
                                                        className="rounded border border-input px-1.5 py-0.5 hover:bg-muted disabled:opacity-50">
                                                        Begin (pauses &amp; snapshots today's prices)
                                                    </button>
                                                ) : (
                                                    <>
                                                        <button type="button" disabled={busy !== null} onClick={() => onFinishSwitch(c.channel, false)}
                                                            className="rounded border border-input px-1.5 py-0.5 hover:bg-muted disabled:opacity-50">
                                                            Finish (resumes only if unchanged)
                                                        </button>
                                                        <button type="button" disabled={busy !== null} onClick={() => onFinishSwitch(c.channel, true)}
                                                            className="rounded border border-input px-1.5 py-0.5 text-amber-700 hover:bg-muted disabled:opacity-50 dark:text-amber-400">
                                                            Finish anyway (prices intentionally changed)
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        </>
                                    )}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {/* Preflight. Shown before the button, because it is the reason the
                button is disabled. */}
            {preflight && (
                <div className="space-y-1">
                    {preflight.checks.map((c) => (
                        <div key={c.id} className="flex items-start gap-1.5 text-xs">
                            {c.ok
                                ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                : <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />}
                            <span className={c.ok ? 'text-muted-foreground' : 'text-foreground'}>
                                {c.label}
                                {c.detail && <span className="text-muted-foreground"> &mdash; {c.detail}</span>}
                            </span>
                        </div>
                    ))}
                </div>
            )}

            <div className="flex flex-wrap items-end gap-2">
                <label className="text-xs text-muted-foreground">
                    Platform
                    <select
                        value={channel}
                        onChange={(e) => { setChannel(e.target.value); setOptions(null); setCreds({}) }}
                        className="mt-0.5 block h-8 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                    >
                        {platforms.map((p) => <option key={p.channel} value={p.channel}>{p.name ?? p.channel}</option>)}
                    </select>
                </label>

                {platform?.connection === 'property_id' && (
                    <label className="text-xs text-muted-foreground">
                        {platform.name} property id
                        <input
                            value={hotelId} onChange={(e) => setHotelId(e.target.value)}
                            placeholder="1747354"
                            className="mt-0.5 block h-8 w-32 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                        />
                    </label>
                )}

                {(platform?.credentials ?? []).map((c) => (
                    <label key={c.key} className="text-xs text-muted-foreground">
                        {c.key}
                        <input
                            type={c.secret ? 'password' : 'text'}
                            value={creds[c.key] ?? ''}
                            onChange={(e) => setCreds((d) => ({ ...d, [c.key]: e.target.value }))}
                            className="mt-0.5 block h-8 w-36 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                        />
                    </label>
                ))}

                <button type="button" onClick={onConnect} disabled={busy !== null}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-card px-3 text-sm font-medium hover:bg-muted disabled:opacity-50">
                    {busy === 'connect' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
                    {connected ? 'Reconnect' : 'Connect'}
                </button>
                <button type="button" onClick={onLoadOptions} disabled={busy !== null}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-card px-3 text-sm font-medium hover:bg-muted disabled:opacity-50">
                    {busy === 'options' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    Load rooms
                </button>
            </div>

            {platform?.connectivity_provider && (
                <p className="text-xs text-muted-foreground">
                    The owner must first accept <strong>{platform.connectivity_provider}</strong> as the
                    connectivity provider in the {platform.name} extranet. Doing that alone hands availability
                    control over &mdash; so finish this mapping, or {platform.name} will show nothing for sale.
                </p>
            )}

            {/* The option list. Each row shows how the platform prices and
                what Lemas would send, because a per-person rate quietly
                multiplies a flat price otherwise. */}
            {options && (
                <div className="space-y-1.5">
                    {options.length === 0 && (
                        <p className="text-xs text-muted-foreground">The platform offered no rooms. Check the property id and that the provider was accepted.</p>
                    )}

                    {/* What Lemas would actually send. Read off the room
                        type's real price, which may live on its dates. */}
                    {optionsFor && (
                        <p className={`rounded-md border px-2 py-1.5 text-xs ${
                            optionsFor.priced
                                ? 'border-border text-muted-foreground'
                                : 'border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300'
                        }`}>
                            {optionsFor.priced ? (
                                <>
                                    <span className="font-medium text-foreground">{optionsFor.label}</span>
                                    {' '}&middot;{' '}
                                    {optionsFor.rateSource === 'dated'
                                        ? <>from US$ {optionsFor.effectiveRateUSD} per night (dated prices only, no base price)</>
                                        : <>US$ {optionsFor.effectiveRateUSD} per night</>}
                                    {' '}&middot; sleeps {optionsFor.maxGuests}
                                </>
                            ) : (
                                <>
                                    <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
                                    {optionsFor.label} has no price yet, so there is nothing to sell. Set a base
                                    price, or a price on some dates, on Rates &amp; availability first.
                                </>
                            )}
                        </p>
                    )}

                    {chosen === '' && options.length > 0 && (
                        <p className="text-xs text-muted-foreground">
                            Choose the room that matches <span className="font-medium text-foreground">{roomTypeLabel}</span>.
                            Nothing is picked for you &mdash; this decides which beds get sold.
                        </p>
                    )}
                    {options.map((o) => (
                        <label key={o.optionId}
                            className={`flex cursor-pointer gap-2 rounded-md border p-2 text-xs ${
                                chosen === o.optionId ? 'border-primary bg-accent/40' : 'border-border'
                            } ${o.readonly ? 'opacity-60' : ''}`}>
                            <input type="radio" name={`opt-${roomTypeId}`} value={o.optionId} checked={chosen === o.optionId}
                                disabled={o.readonly} onChange={() => setChosen(o.optionId ?? '')} className="mt-0.5" />
                            <span className="min-w-0">
                                <span className="font-medium text-foreground">
                                    {o.room_title ?? o.title ?? o.optionId}
                                    {o.rate_title && <span className="text-muted-foreground"> &middot; {o.rate_title}</span>}
                                </span>
                                <span className="mt-0.5 block text-muted-foreground">
                                    {o.pricing === 'per_person' ? 'priced per guest' : 'priced per room'}
                                    {o.occupancies?.length ? ` · occupancies ${o.occupancies.join(', ')}` : ''}
                                    {o.currency ? ` · ${o.currency}` : ''}
                                    {o.readonly ? ' · read-only on the platform' : ''}
                                    {o.linked_rate_ids?.length ? ` · ${o.linked_rate_ids.length} linked rate(s)` : ''}
                                </span>
                                {o.mismatch && (
                                    <span className="mt-1 flex items-start gap-1 rounded bg-amber-50 px-1.5 py-1 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
                                        <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                                        {o.mismatch}
                                    </span>
                                )}
                                <span className="mt-0.5 block text-muted-foreground">{o.plan.explanation}</span>
                                {Object.keys(o.plan.willSend).length > 0 && (
                                    <code className="mt-0.5 block rounded bg-muted px-1 py-0.5 text-[11px]">
                                        will send: {JSON.stringify(o.plan.willSend)}
                                    </code>
                                )}
                            </span>
                        </label>
                    ))}

                    <div className="flex items-center gap-2">
                        <button type="button" onClick={onActivate}
                            disabled={busy !== null || !chosen || !(preflight?.ready ?? false)
                                || !(optionsFor?.priced ?? true)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50">
                            {busy === 'activate' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                            Activate
                        </button>
                        {!(preflight?.ready ?? false) && (
                            <span className="inline-flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                Fix the checks above first &mdash; activating opens the whole calendar for sale.
                            </span>
                        )}
                        {selectedOption?.pricing === 'per_person' && (
                            <span className="text-xs text-muted-foreground">
                                Per-guest rate: the occupancy terms above are sent to the listing before going live.
                            </span>
                        )}
                    </div>
                </div>
            )}
        </div>
    )
}
