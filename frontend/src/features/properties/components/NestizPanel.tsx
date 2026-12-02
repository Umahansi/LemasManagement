import { useCallback, useEffect, useState } from 'react'
import axios from 'axios'
import { AlertTriangle, CheckCircle2, Loader2, Power, RefreshCw, Send, Upload } from 'lucide-react'
import {
    getNestizStatus, NESTIZ_PROPERTY_TYPES, pushCalendar, pushExistingBookings, reconcileUnits,
    setNestizEnabled, setRoomTypeRate, syncPropertyToNestiz, type NestizStatus,
} from '../services/nestizService'
import NestizConnect from './NestizConnect'
import NestizWebhook from './NestizWebhook'

// Admin panel for the Nestiz channel manager, on the property settings page.
//
// Deliberately plain: it reports what Nestiz currently holds and offers the
// three actions that change it. The only state it keeps is the rate boxes
// being edited - everything else is read back from the server after each
// action, because the server is the only thing that knows what Nestiz
// actually accepted.

const errorText = (err: unknown, fallback: string) =>
    axios.isAxiosError(err) && err.response?.data?.message ? String(err.response.data.message) : fallback

type RateDraft = { rate: string; minStay: string; maxGuests: string }

export default function NestizPanel({ propertyId }: { propertyId: string }) {
    const [status, setStatus] = useState<NestizStatus | null>(null)
    const [loading, setLoading] = useState(true)
    const [busy, setBusy] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)
    const [drafts, setDrafts] = useState<Record<string, RateDraft>>({})
    const [nestizType, setNestizType] = useState('guest_house')

    /**
     * Applies a freshly fetched status. Seeds the rate boxes from the server
     * but never clobbers something the user is part-way through typing, since
     * every action re-reads the status afterwards.
     */
    const apply = useCallback((next: NestizStatus) => {
        setStatus(next)
        setDrafts((current) => {
            const seeded = { ...current }
            for (const rt of next.roomTypes) {
                if (seeded[rt.id]) continue
                seeded[rt.id] = {
                    rate: rt.otaRateUSD != null ? String(rt.otaRateUSD) : '',
                    minStay: rt.otaMinStay != null ? String(rt.otaMinStay) : '',
                    maxGuests: rt.maxGuests != null ? String(rt.maxGuests) : '',
                }
            }
            return seeded
        })
        setError(null)
    }, [])

    const load = useCallback(async () => {
        try {
            apply(await getNestizStatus(propertyId))
        } catch (err) {
            setError(errorText(err, 'Could not load the Nestiz status'))
        } finally {
            setLoading(false)
        }
    }, [propertyId, apply])

    // Fetch on mount. The cancelled flag matters because switching property
    // while a request is in flight would otherwise paint the previous
    // property's status over the new one.
    useEffect(() => {
        let cancelled = false
        getNestizStatus(propertyId)
            .then((next) => { if (!cancelled) apply(next) })
            .catch((err: unknown) => { if (!cancelled) setError(errorText(err, 'Could not load the Nestiz status')) })
            .finally(() => { if (!cancelled) setLoading(false) })
        return () => { cancelled = true }
    }, [propertyId, apply])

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

    const onEnable = () => run('enable', async () => {
        const result = await setNestizEnabled(propertyId, { enabled: true, nestizType, nestizCurrency: 'USD' })
        return result.message
    })

    // The rollback. Deliberately a plain button with a confirm rather than
    // anything clever: when someone reaches for this, something is wrong and
    // they need it to stop.
    const onDisable = () => {
        if (!window.confirm(
            'Switch the channel manager off for this property?\n\n'
            + 'Lemas stops pushing to Nestiz and stops receiving from it, and goes back to the iCal sync. '
            + 'Any platform still connected in Nestiz keeps selling, so pause or disconnect it there too.'
        )) return
        void run('disable', async () => (await setNestizEnabled(propertyId, { enabled: false })).message)
    }

    const onSendToNestiz = () => run('sync', async () => {
        const result = await syncPropertyToNestiz(propertyId)
        const created = result.roomTypes.filter((r) => r.created).length
        const recovered = result.roomTypes.filter((r) => r.recovered).length
        return `Sent. ${result.roomTypes.length} room type(s): ${created} created, ${recovered} recovered, `
            + `${result.roomTypes.length - created - recovered} updated.`
    })

    const onPushPrices = () => run('push', async () => {
        // Save any edited rate first, otherwise the push would send the old one.
        for (const rt of status?.roomTypes ?? []) {
            const draft = drafts[rt.id]
            if (!draft?.rate.trim()) continue
            const rate = Number(draft.rate)
            if (!Number.isFinite(rate) || rate <= 0) throw new Error(`"${rt.label}" needs a positive USD rate`)
            await setRoomTypeRate(rt.id, {
                otaRateUSD: rate,
                otaMinStay: draft.minStay.trim() === '' ? null : Number(draft.minStay),
                maxGuestsOverride: draft.maxGuests.trim() === '' ? null : Number(draft.maxGuests),
            })
        }
        const result = await pushCalendar(propertyId)
        if (result.queued === 0) return result.message ?? 'Nothing to push - the calendar is already covered.'
        const nights = result.plans.reduce((total, plan) => total + plan.nights, 0)
        const failed = result.outbox?.failed ?? 0
        return `Pushed ${nights} night(s) across ${result.queued} room type(s).`
            + (failed ? ` ${failed} failed - see the errors below.` : '')
    })

    // Must happen before any platform is activated. Activating first opens
    // the whole calendar for sale with none of Lemas's existing reservations
    // known to Nestiz, and the first hours sell rooms that are already taken.
    const onPushExisting = () => run('backfill', async () => {
        const result = await pushExistingBookings(propertyId)
        const skipped = result.skipped.map((s) => `${s.count}x ${s.reason}`).join('; ')
        return `Considered ${result.considered}: sent ${result.queued}, already known ${result.alreadySent}.`
            + (skipped ? ` Skipped: ${skipped}` : '')
    })

    const onReconcile = () => run('units', async () => {
        const { changes } = await reconcileUnits(propertyId)
        if (changes.length === 0) return 'Room counts already match.'
        return changes.map((c) => `${c.label}: ${c.from} -> ${c.to}`).join(', ')
    })

    if (loading) {
        return (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading Nestiz status...
            </div>
        )
    }

    if (!status?.nestizEnabled) {
        return (
            <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                    Not connected to Nestiz. This property keeps using the iCal calendar sync.
                    Switch it on to manage availability through the channel manager instead.
                </p>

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

                <div className="flex flex-wrap items-end gap-2">
                    <label className="text-xs text-muted-foreground">
                        What is this property, in Nestiz's terms?
                        <select
                            value={nestizType}
                            onChange={(e) => setNestizType(e.target.value)}
                            className="mt-0.5 block h-8 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                        >
                            {NESTIZ_PROPERTY_TYPES.map((t) => (
                                <option key={t.value} value={t.value}>{t.label}</option>
                            ))}
                        </select>
                    </label>
                    <button
                        type="button" onClick={onEnable} disabled={busy !== null}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                    >
                        {busy === 'enable' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Power className="h-3.5 w-3.5" />}
                        Switch on
                    </button>
                </div>

                {/* Both are immutable in Nestiz once the property exists there,
                    so the choice above is worth getting right the first time. */}
                <p className="text-xs text-muted-foreground">
                    The property will be created in Nestiz in <strong>USD</strong> &mdash; every OTA is priced in
                    USD, and the LKR rates stay inside Lemas. Neither the type nor the currency can be
                    changed in Nestiz afterwards.
                </p>
            </div>
        )
    }

    const modeIsLive = status.currentMode === 'live'

    return (
        <div className="space-y-4">
            {/* Mode is the single most important thing on this panel: the same
                buttons either poke a sandbox or change what real guests can book. */}
            <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold uppercase tracking-wide ${
                    modeIsLive
                        ? 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300'
                        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                }`}>
                    {status.currentMode ?? 'unknown'} mode
                </span>
                {modeIsLive && <span className="text-xs text-red-600 dark:text-red-400">Changes here reach real platforms.</span>}
                {status.nestizPropertyId && (
                    <span className="text-xs text-muted-foreground">
                        property <code className="rounded bg-muted px-1">{status.nestizPropertyId}</code>
                    </span>
                )}
            </div>

            {/* Stored ids came from a different key, so nothing stored can be
                addressed and a sync will recreate it all. */}
            {status.nestizPropertyId && !status.modeMatches && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                        The saved ids were created in <strong>{status.storedMode}</strong> mode but the key
                        is now <strong>{status.currentMode}</strong>. Send to Nestiz to recreate everything
                        under the current mode.
                    </span>
                </div>
            )}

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

            <div className="overflow-x-auto">
                <table className="w-full min-w-[34rem] text-sm">
                    <thead>
                        <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                            <th className="py-2 pr-3 font-semibold">Room type</th>
                            <th className="py-2 pr-3 font-semibold">Rooms</th>
                            <th className="py-2 pr-3 font-semibold">USD / night</th>
                            <th className="py-2 pr-3 font-semibold">Min stay</th>
                            <th className="py-2 pr-3 font-semibold">Max guests</th>
                            <th className="py-2 font-semibold">Calendar</th>
                        </tr>
                    </thead>
                    <tbody>
                        {status.roomTypes.length === 0 && (
                            <tr><td colSpan={6} className="py-3 text-muted-foreground">
                                No room types mapped yet - use Send to Nestiz.
                            </td></tr>
                        )}
                        {status.roomTypes.map((rt) => {
                            const draft = drafts[rt.id] ?? { rate: '', minStay: '', maxGuests: '' }
                            const patch = (field: keyof RateDraft, value: string) =>
                                setDrafts((d) => ({ ...d, [rt.id]: { ...draft, [field]: value } }))
                            return (
                                <tr key={rt.id} className="border-b border-border/60 last:border-0">
                                    <td className="py-2 pr-3">
                                        <div className="font-medium text-foreground">{rt.label}</div>
                                        {rt.nestizListingId && (
                                            <code className="text-[11px] text-muted-foreground">{rt.nestizListingId}</code>
                                        )}
                                    </td>
                                    <td className="py-2 pr-3">
                                        {/* Drift matters: a room Nestiz does not know about can never
                                            be sold, and one it still counts can be oversold. */}
                                        {rt.unitsDrifted ? (
                                            <span className="text-amber-600 dark:text-amber-400">
                                                {rt.units} &rarr; {rt.liveUnitCount}
                                            </span>
                                        ) : (
                                            <span>{rt.liveUnitCount}</span>
                                        )}
                                    </td>
                                    <td className="py-2 pr-3">
                                        <input
                                            value={draft.rate}
                                            onChange={(e) => patch('rate', e.target.value)}
                                            inputMode="decimal" placeholder="400"
                                            className="h-8 w-20 rounded-md border border-input bg-card px-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring/20"
                                        />
                                    </td>
                                    <td className="py-2 pr-3">
                                        <input
                                            value={draft.minStay}
                                            onChange={(e) => patch('minStay', e.target.value)}
                                            inputMode="numeric" placeholder="-"
                                            className="h-8 w-16 rounded-md border border-input bg-card px-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring/20"
                                        />
                                    </td>
                                    <td className="py-2 pr-3">
                                        <input
                                            value={draft.maxGuests}
                                            onChange={(e) => patch('maxGuests', e.target.value)}
                                            inputMode="numeric" placeholder="auto"
                                            className="h-8 w-16 rounded-md border border-input bg-card px-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring/20"
                                        />
                                    </td>
                                    <td className="py-2 text-xs text-muted-foreground">
                                        {rt.calendarPushedThrough
                                            ? <>covered to {String(rt.calendarPushedThrough).slice(0, 10)}</>
                                            : rt.ready ? 'not pushed yet' : <span className="text-amber-600 dark:text-amber-400">needs a rate</span>}
                                    </td>
                                </tr>
                            )
                        })}
                    </tbody>
                </table>
            </div>

            {/* Account-wide rather than per property, but this is where the
                admin already is at go-live, and without it nothing arrives
                except on the 5-minute poll. */}
            <NestizWebhook />

            {/* One connect block per room type: a platform is mapped to a
                listing, and a listing is one room type. */}
            {status.roomTypes.filter((rt) => rt.nestizListingId).map((rt) => (
                <NestizConnect
                    key={rt.id} roomTypeId={rt.id} roomTypeLabel={rt.label}
                    onChanged={() => { void load() }}
                />
            ))}

            <div className="flex flex-wrap gap-2">
                <button
                    type="button" onClick={onSendToNestiz} disabled={busy !== null}
                    className="inline-flex items-center gap-1.5 rounded-md border border-input bg-card px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
                >
                    {busy === 'sync' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    Send to Nestiz
                </button>
                <button
                    type="button" onClick={onPushPrices} disabled={busy !== null}
                    className="inline-flex items-center gap-1.5 rounded-md border border-input bg-card px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
                >
                    {busy === 'push' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    Push prices
                </button>
                <button
                    type="button" onClick={onPushExisting} disabled={busy !== null}
                    title="Send every current and future booking Nestiz does not already know about. Run this before activating a platform."
                    className="inline-flex items-center gap-1.5 rounded-md border border-input bg-card px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
                >
                    {busy === 'backfill' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    Push existing bookings
                </button>
                <button
                    type="button" onClick={onDisable} disabled={busy !== null}
                    title="Stop using the channel manager for this property and go back to the iCal sync"
                    className="inline-flex items-center gap-1.5 rounded-md border border-input bg-card px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-muted disabled:opacity-50 dark:text-red-400"
                >
                    {busy === 'disable' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}
                    Switch off
                </button>
                <button
                    type="button" onClick={onReconcile} disabled={busy !== null}
                    className="inline-flex items-center gap-1.5 rounded-md border border-input bg-card px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
                >
                    {busy === 'units' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                    Re-check room counts
                </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
                <span>
                    Queue: {status.outbox.pending} pending
                    {status.outbox.failed > 0 && (
                        <span className="text-red-600 dark:text-red-400"> · {status.outbox.failed} failed</span>
                    )}
                </span>
                {status.checklist && (
                    <span className="inline-flex items-center gap-1">
                        {status.checklist.readyForLive
                            ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                            : <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />}
                        Nestiz checklist {status.checklist.done}/{status.checklist.total}
                    </span>
                )}
            </div>

            {status.outbox.lastError && (
                <p className="text-xs text-red-600 dark:text-red-400">Last queue error: {status.outbox.lastError}</p>
            )}
            {status.checklist && status.checklist.outstanding.length > 0 && (
                <details className="text-xs text-muted-foreground">
                    <summary className="cursor-pointer">Outstanding checklist steps</summary>
                    <ul className="mt-1 list-disc pl-5">
                        {status.checklist.outstanding.map((step) => <li key={step}>{step}</li>)}
                    </ul>
                </details>
            )}
        </div>
    )
}
