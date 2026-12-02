import { useCallback, useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import {
    AlertTriangle, CheckCircle2, ChevronDown, Loader2, Plug, Power, RefreshCw, Send, Upload,
} from 'lucide-react'
import type { PropertyDetailContext } from '../components/PropertyDetailLayout'
import NestizRateCalendar from '../components/NestizRateCalendar'
import NestizConnect from '../components/NestizConnect'
import NestizWebhook from '../components/NestizWebhook'
import {
    getNestizStatus, NESTIZ_PROPERTY_TYPES, pushCalendar, pushExistingBookings, reconcileUnits,
    setNestizEnabled, syncPropertyToNestiz,
    type NestizStatus, type NestizRoomTypeStatus,
} from '../services/nestizService'
import { useAuth } from '../../auth/AuthContext'
import axios from 'axios'

// The channel manager, on its own page.
//
// Rebuilt around what someone actually comes here to do: look at prices on a
// calendar and change them. Everything else - connecting a platform, the
// webhook, the one-off repair buttons - is real work but rare work, so it sits
// folded away under the calendar instead of competing with it. Nothing was
// removed; the page just stopped shouting all of it at once.
//
// Only one thing is loud on purpose: whether the key in use is the test key or
// the live one. The same buttons either poke a sandbox or change what real
// guests can book.

const errorText = (err: unknown, fallback: string) =>
    axios.isAxiosError(err) && err.response?.data?.message ? String(err.response.data.message) : fallback

function Section({ title, hint, children, defaultOpen = false }: {
    title: string
    hint?: string
    children: React.ReactNode
    defaultOpen?: boolean
}) {
    return (
        <details open={defaultOpen} className="group rounded-xl border border-border bg-card">
            <summary className="flex cursor-pointer list-none items-center gap-2 p-4">
                <ChevronDown className="h-4 w-4 shrink-0 -rotate-90 text-muted-foreground transition-transform group-open:rotate-0" />
                <span className="text-sm font-bold uppercase tracking-wide text-foreground">{title}</span>
                {hint && <span className="truncate text-xs font-normal text-muted-foreground">{hint}</span>}
            </summary>
            <div className="space-y-4 border-t border-border p-4">{children}</div>
        </details>
    )
}

/** Where each connected platform stands, in a glance's worth of space. */
function ChannelChips({ roomType }: { roomType: NestizRoomTypeStatus }) {
    if (roomType.channels.length === 0) {
        return <span className="text-xs text-muted-foreground">No platform connected yet</span>
    }
    return (
        <span className="flex flex-wrap gap-1.5">
            {roomType.channels.map((c) => {
                const live = c.status === 'connected'
                return (
                    <span
                        key={c.channel}
                        title={c.lastError ?? c.status ?? ''}
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            live
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                : c.status === 'failed'
                                    ? 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300'
                                    : 'bg-muted text-muted-foreground'
                        }`}
                    >
                        {c.channel}{live ? '' : ` · ${c.status ?? 'not active'}`}
                    </span>
                )
            })}
        </span>
    )
}

export default function ChannelManagerPage() {
    const { property } = useOutletContext<PropertyDetailContext>()
    const { isAdmin } = useAuth()
    const [status, setStatus] = useState<NestizStatus | null>(null)
    const [loading, setLoading] = useState(true)
    const [busy, setBusy] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
    const [nestizType, setNestizType] = useState('guest_house')

    const propertyId = property?._id

    const load = useCallback(async () => {
        if (!propertyId) return
        try {
            setStatus(await getNestizStatus(propertyId))
            setError(null)
        } catch (err) {
            setError(errorText(err, 'Could not load the channel manager status'))
        }
    }, [propertyId])

    // The cancelled flag matters: switching property while a request is in
    // flight would otherwise paint the previous property's status over the new
    // one.
    useEffect(() => {
        if (!propertyId) return
        let cancelled = false
        getNestizStatus(propertyId)
            .then((s) => { if (!cancelled) { setStatus(s); setError(null) } })
            .catch((err: unknown) => { if (!cancelled) setError(errorText(err, 'Could not load the channel manager status')) })
            .finally(() => { if (!cancelled) setLoading(false) })
        return () => { cancelled = true }
    }, [propertyId])

    const run = async (key: string, work: () => Promise<string>) => {
        setBusy(key); setError(null); setNotice(null)
        try {
            setNotice(await work())
            await load()
        } catch (err) {
            setError(errorText(err, 'That did not work'))
        } finally {
            setBusy(null)
        }
    }

    if (!property) return <div className="p-6 text-sm text-muted-foreground">Property not found.</div>
    if (!isAdmin()) {
        return <div className="p-6 text-sm text-muted-foreground">The channel manager is admin-only.</div>
    }
    if (loading) {
        return (
            <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading the channel manager...
            </div>
        )
    }

    const banners = (
        <>
            {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                    {error}
                </div>
            )}
            {notice && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                    {notice}
                </div>
            )}
        </>
    )

    // ---- off ----------------------------------------------------------------
    if (!status?.nestizEnabled) {
        return (
            <div className="h-full overflow-y-auto bg-card">
                <div className="mx-auto max-w-2xl space-y-4 p-4 sm:p-6">
                    {banners}
                    <section className="rounded-xl border border-border bg-card p-5">
                        <div className="flex items-center gap-2">
                            <Plug className="h-4 w-4 text-muted-foreground" />
                            <h2 className="text-sm font-bold uppercase tracking-wide text-foreground">Channel manager</h2>
                        </div>
                        <p className="mt-2 text-sm text-muted-foreground">
                            Not connected. {property.title} keeps using the iCal calendar sync. Switch on to
                            sell through Booking.com, Airbnb, Expedia and Agoda from here instead.
                        </p>

                        <div className="mt-4 flex flex-wrap items-end gap-2">
                            <label className="text-xs text-muted-foreground">
                                What kind of property is this?
                                <select
                                    value={nestizType} onChange={(e) => setNestizType(e.target.value)}
                                    className="mt-0.5 block h-9 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                                >
                                    {NESTIZ_PROPERTY_TYPES.map((t) => (
                                        <option key={t.value} value={t.value}>{t.label}</option>
                                    ))}
                                </select>
                            </label>
                            <button
                                type="button" disabled={busy !== null}
                                onClick={() => run('enable', async () =>
                                    (await setNestizEnabled(property._id, { enabled: true, nestizType, nestizCurrency: 'USD' })).message)}
                                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                            >
                                {busy === 'enable' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}
                                Switch on
                            </button>
                        </div>

                        {/* Both are fixed in Nestiz once the property exists there,
                            so the choice above is worth getting right first time. */}
                        <p className="mt-3 text-xs text-muted-foreground">
                            Created in <strong>USD</strong> &mdash; every platform is priced in USD and the LKR
                            rates stay inside Lemas. Neither the kind nor the currency can be changed afterwards.
                        </p>
                    </section>
                </div>
            </div>
        )
    }

    // ---- on -----------------------------------------------------------------
    const modeIsLive = status.currentMode === 'live'
    const priceable = status.roomTypes.filter((rt) => rt.nestizListingId)
    const connectable = priceable

    return (
        <div className="h-full overflow-y-auto bg-card">
            <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6">
                {/* One line for the whole state of the integration. */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold uppercase tracking-wide ${
                        modeIsLive
                            ? 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300'
                            : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                    }`}>
                        {status.currentMode ?? 'unknown'} mode
                    </span>
                    {modeIsLive && (
                        <span className="text-xs text-red-600 dark:text-red-400">Changes here reach real platforms.</span>
                    )}
                    <span className="text-xs text-muted-foreground">
                        Queue: {status.outbox.pending} pending
                        {status.outbox.failed > 0 && (
                            <span className="text-red-600 dark:text-red-400"> &middot; {status.outbox.failed} failed</span>
                        )}
                    </span>
                    {status.checklist && (
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                            {status.checklist.readyForLive
                                ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                : <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />}
                            Nestiz checklist {status.checklist.done}/{status.checklist.total}
                        </span>
                    )}
                </div>

                {banners}

                {/* Stored ids came from a different key, so nothing stored can be
                    addressed and a sync will recreate it all. */}
                {status.nestizPropertyId && !status.modeMatches && (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>
                            The saved ids were created in <strong>{status.storedMode}</strong> mode but the key
                            is now <strong>{status.currentMode}</strong>. Use <strong>Send to Nestiz</strong> under
                            Maintenance to recreate everything under the current mode.
                        </span>
                    </div>
                )}

                {status.outbox.lastError && (
                    <p className="text-xs text-red-600 dark:text-red-400">Last queue error: {status.outbox.lastError}</p>
                )}

                {/* ---- the calendar, one per room type: a rate belongs to a
                    listing, and a listing is one room type ---- */}
                {priceable.length === 0 ? (
                    <section className="rounded-xl border border-border bg-card p-5">
                        <p className="text-sm text-muted-foreground">
                            No room type exists in Nestiz yet. Use <strong>Send to Nestiz</strong> under
                            Maintenance below, then come back to set the prices.
                        </p>
                    </section>
                ) : priceable.map((rt) => (
                    <section key={rt.id} className="rounded-xl border border-border bg-card p-4 sm:p-5">
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <h2 className="text-sm font-bold uppercase tracking-wide text-foreground">{rt.label}</h2>
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                    {/* Drift matters: a room Nestiz does not know about can
                                        never be sold, and one it still counts can be oversold. */}
                                    {rt.unitsDrifted ? (
                                        <span className="text-amber-600 dark:text-amber-400">
                                            {rt.units} rooms in Nestiz, {rt.liveUnitCount} in Lemas &mdash; re-check the room counts
                                        </span>
                                    ) : (
                                        <>{rt.liveUnitCount} room{rt.liveUnitCount === 1 ? '' : 's'}</>
                                    )}
                                </p>
                            </div>
                            <ChannelChips roomType={rt} />
                        </div>
                        <NestizRateCalendar roomTypeId={rt.id} onSaved={() => { void load() }} />
                    </section>
                ))}

                {/* ---- the rare work ---- */}
                <Section
                    title="Platforms"
                    hint={connectable.length === 0 ? undefined : 'Connect, pause, resync or disconnect'}
                >
                    {connectable.length === 0
                        ? <p className="text-sm text-muted-foreground">Nothing to connect until a room type exists in Nestiz.</p>
                        : connectable.map((rt) => (
                            <NestizConnect
                                key={rt.id} roomTypeId={rt.id} roomTypeLabel={rt.label}
                                onChanged={() => { void load() }}
                            />
                        ))}
                </Section>

                <Section title="Maintenance" hint="Re-send, repair, switch off">
                    <div className="flex flex-wrap gap-2">
                        <button
                            type="button" disabled={busy !== null}
                            title="Create or update the property and its room types in Nestiz, including the guest limits"
                            onClick={() => run('sync', async () => {
                                const result = await syncPropertyToNestiz(property._id)
                                const created = result.roomTypes.filter((r) => r.created).length
                                const recovered = result.roomTypes.filter((r) => r.recovered).length
                                return `Sent. ${result.roomTypes.length} room type(s): ${created} created, `
                                    + `${recovered} recovered, ${result.roomTypes.length - created - recovered} updated.`
                            })}
                            className="inline-flex items-center gap-1.5 rounded-md border border-input bg-card px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
                        >
                            {busy === 'sync' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                            Send to Nestiz
                        </button>
                        <button
                            type="button" disabled={busy !== null}
                            title="Send the nights the rolling window has not covered yet. Saving a price already does this."
                            onClick={() => run('push', async () => {
                                const result = await pushCalendar(property._id)
                                if (result.queued === 0) return result.message ?? 'Nothing to send - the calendar is already covered.'
                                const nights = result.plans.reduce((total, plan) => total + plan.nights, 0)
                                const failed = result.outbox?.failed ?? 0
                                return `Sent ${nights} night(s) across ${result.queued} room type(s).`
                                    + (failed ? ` ${failed} failed - see the queue error above.` : '')
                            })}
                            className="inline-flex items-center gap-1.5 rounded-md border border-input bg-card px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
                        >
                            {busy === 'push' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                            Re-send the calendar
                        </button>
                        {/* Must happen before any platform is activated. Activating
                            first opens the whole calendar for sale with none of
                            Lemas's existing reservations known to Nestiz, and the
                            first hours sell rooms that are already taken. */}
                        <button
                            type="button" disabled={busy !== null}
                            title="Send every current and future booking Nestiz does not already know about. Run this before activating a platform."
                            onClick={() => run('backfill', async () => {
                                const result = await pushExistingBookings(property._id)
                                const skipped = result.skipped.map((s) => `${s.count}x ${s.reason}`).join('; ')
                                return `Considered ${result.considered}: sent ${result.queued}, already known ${result.alreadySent}.`
                                    + (skipped ? ` Skipped: ${skipped}` : '')
                            })}
                            className="inline-flex items-center gap-1.5 rounded-md border border-input bg-card px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
                        >
                            {busy === 'backfill' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                            Send existing bookings
                        </button>
                        <button
                            type="button" disabled={busy !== null}
                            onClick={() => run('units', async () => {
                                const { changes } = await reconcileUnits(property._id)
                                if (changes.length === 0) return 'Room counts already match.'
                                return changes.map((c) => `${c.label}: ${c.from} -> ${c.to}`).join(', ')
                            })}
                            className="inline-flex items-center gap-1.5 rounded-md border border-input bg-card px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
                        >
                            {busy === 'units' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                            Re-check room counts
                        </button>
                        {/* The rollback. Deliberately a plain button with a confirm
                            rather than anything clever: when someone reaches for
                            this, something is wrong and they need it to stop. */}
                        <button
                            type="button" disabled={busy !== null}
                            onClick={() => {
                                if (!window.confirm(
                                    'Switch the channel manager off for this property?\n\n'
                                    + 'Lemas stops pushing to Nestiz and stops receiving from it, and goes back to the iCal sync. '
                                    + 'Any platform still connected in Nestiz keeps selling, so pause or disconnect it there too.'
                                )) return
                                void run('disable', async () =>
                                    (await setNestizEnabled(property._id, { enabled: false })).message)
                            }}
                            className="inline-flex items-center gap-1.5 rounded-md border border-input bg-card px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-muted disabled:opacity-50 dark:text-red-400"
                        >
                            {busy === 'disable' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}
                            Switch off
                        </button>
                    </div>

                    {status.nestizPropertyId && (
                        <p className="text-xs text-muted-foreground">
                            Nestiz property <code className="rounded bg-muted px-1">{status.nestizPropertyId}</code>
                            {priceable.map((rt) => (
                                <span key={rt.id}> &middot; {rt.label} <code className="rounded bg-muted px-1">{rt.nestizListingId}</code></span>
                            ))}
                        </p>
                    )}

                    {status.checklist && status.checklist.outstanding.length > 0 && (
                        <div className="text-xs text-muted-foreground">
                            <p className="font-medium">Outstanding checklist steps</p>
                            <ul className="mt-1 list-disc pl-5">
                                {status.checklist.outstanding.map((step) => <li key={step}>{step}</li>)}
                            </ul>
                        </div>
                    )}
                </Section>

                {/* Account-wide rather than per property, but this is where the
                    admin already is at go-live, and without it nothing arrives
                    except on the five-minute poll. */}
                <Section title="Webhook" hint="How bookings reach Lemas straight away">
                    <NestizWebhook />
                </Section>
            </div>
        </div>
    )
}
