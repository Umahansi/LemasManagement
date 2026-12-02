import { useCallback, useEffect, useState } from 'react'
import axios from 'axios'
import { CalendarRange, Loader2, Plus, Trash2, Upload } from 'lucide-react'
import {
    getRoomTypeRates, saveRoomTypeRates,
    type RateRange, type RoomTypeRates,
} from '../services/nestizService'

// Rates for one room type: a base price, dated exceptions, and what a
// per-guest platform will quote.
//
// Two things worth knowing while reading this.
//
// Dates are inclusive at both ends - "to" is a night the guest sleeps, not a
// checkout date. A one-night rate has the same date twice. Getting this wrong
// in either direction prices a night nobody meant to.
//
// Per-guest pricing is a ladder that rises by the same step each time, because
// that is all Nestiz carries: one rate per night, a number of guests included,
// and a fee for each one beyond. A platform grid that steps unevenly cannot be
// sent this way, and the ladder below shows exactly what will be, so the
// difference is visible before anything is pushed.

const errorOf = (err: unknown, fallback: string): string => {
    if (!axios.isAxiosError(err)) return fallback
    const d = err.response?.data as { message?: string; code?: string; requestId?: string } | undefined
    if (!d) return fallback
    return [d.message ?? fallback, d.code ? `(${d.code})` : '', d.requestId ? `· ${d.requestId}` : '']
        .filter(Boolean).join(' ')
}

type Draft = { from: string; to: string; rateUSD: string; minStay: string; label: string }

const toDraft = (r: RateRange): Draft => ({
    from: r.from ?? '', to: r.to ?? '',
    rateUSD: r.rateUSD != null ? String(r.rateUSD) : '',
    minStay: r.minStay != null ? String(r.minStay) : '',
    label: r.label ?? '',
})

export default function NestizRates({ roomTypeId }: { roomTypeId: string }) {
    const [data, setData] = useState<RoomTypeRates | null>(null)
    const [rows, setRows] = useState<Draft[]>([])
    const [included, setIncluded] = useState('')
    const [extraFee, setExtraFee] = useState('')
    const [loading, setLoading] = useState(true)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [notice, setNotice] = useState<string | null>(null)

    const apply = useCallback((d: RoomTypeRates) => {
        setData(d)
        setRows(d.rateRanges.map(toDraft))
        setIncluded(String(d.guestsIncluded))
        setExtraFee(String(d.extraGuestFee))
        setError(null)
    }, [])

    useEffect(() => {
        let cancelled = false
        getRoomTypeRates(roomTypeId)
            .then((d) => { if (!cancelled) apply(d) })
            .catch((err: unknown) => { if (!cancelled) setError(errorOf(err, 'Could not load the rates')) })
            .finally(() => { if (!cancelled) setLoading(false) })
        return () => { cancelled = true }
    }, [roomTypeId, apply])

    const patch = (i: number, field: keyof Draft, value: string) =>
        setRows((rs) => rs.map((r, n) => (n === i ? { ...r, [field]: value } : r)))

    const addRow = () => setRows((rs) => [...rs, { from: '', to: '', rateUSD: '', minStay: '', label: '' }])
    const removeRow = (i: number) => setRows((rs) => rs.filter((_, n) => n !== i))

    const save = async () => {
        setBusy(true); setError(null); setNotice(null)
        try {
            const payload: RateRange[] = rows
                .filter((r) => r.from && r.to && r.rateUSD)
                .map((r) => ({
                    from: r.from, to: r.to, rateUSD: Number(r.rateUSD),
                    minStay: r.minStay === '' ? null : Number(r.minStay),
                    label: r.label || null,
                }))
            const result = await saveRoomTypeRates(roomTypeId, {
                rateRanges: payload,
                guestsIncluded: included === '' ? null : Number(included),
                extraGuestFee: extraFee === '' ? null : Number(extraFee),
            })
            setNotice(`Saved. ${result.pushed} room type(s) pushed`
                + (result.outbox ? `, ${result.outbox.succeeded} sent${result.outbox.failed ? `, ${result.outbox.failed} failed` : ''}.` : '.'))
            apply(await getRoomTypeRates(roomTypeId))
        } catch (err) {
            setError(errorOf(err, 'Could not save the rates'))
        } finally {
            setBusy(false)
        }
    }

    if (loading) {
        return <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading rates...
        </div>
    }
    if (!data) {
        return <p className="text-sm text-red-600 dark:text-red-400">{error ?? 'Could not load the rates'}</p>
    }

    const base = data.otaRateUSD
    const livePreview = (() => {
        const inc = Number(included) || data.maxGuests
        const fee = Number(extraFee) || 0
        return Array.from({ length: data.maxGuests }, (_, i) => {
            const guests = i + 1
            return { guests, price: Math.round(((base ?? 0) + Math.max(0, guests - inc) * fee) * 100) / 100 }
        })
    })()

    return (
        <div className="space-y-4">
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

            <p className="text-sm text-muted-foreground">
                Base rate <strong className="text-foreground">{base != null ? `USD ${base}` : 'not set'}</strong> per night
                {data.calendarPushedThrough && <> &middot; calendar covered to {String(data.calendarPushedThrough).slice(0, 10)}</>}
                . Set the base on the Channel manager page; the dates below are exceptions to it.
            </p>

            {/* ---- dated exceptions ---- */}
            <div>
                <div className="mb-1.5 flex items-center gap-2">
                    <CalendarRange className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm font-medium text-foreground">Rates for selected dates</span>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[40rem] text-sm">
                        <thead>
                            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                                <th className="py-2 pr-3 font-semibold">First night</th>
                                <th className="py-2 pr-3 font-semibold">Last night</th>
                                <th className="py-2 pr-3 font-semibold">USD / night</th>
                                <th className="py-2 pr-3 font-semibold">Min stay</th>
                                <th className="py-2 pr-3 font-semibold">Note</th>
                                <th className="py-2 font-semibold" />
                            </tr>
                        </thead>
                        <tbody>
                            {rows.length === 0 && (
                                <tr><td colSpan={6} className="py-3 text-muted-foreground">
                                    No exceptions &mdash; every night is sold at the base rate.
                                </td></tr>
                            )}
                            {rows.map((r, i) => (
                                <tr key={i} className="border-b border-border/60 last:border-0">
                                    <td className="py-1.5 pr-3">
                                        <input type="date" value={r.from} onChange={(e) => patch(i, 'from', e.target.value)}
                                            className="h-8 rounded-md border border-input bg-card px-2 text-sm text-foreground" />
                                    </td>
                                    <td className="py-1.5 pr-3">
                                        <input type="date" value={r.to} onChange={(e) => patch(i, 'to', e.target.value)}
                                            className="h-8 rounded-md border border-input bg-card px-2 text-sm text-foreground" />
                                    </td>
                                    <td className="py-1.5 pr-3">
                                        <input value={r.rateUSD} onChange={(e) => patch(i, 'rateUSD', e.target.value)}
                                            inputMode="decimal" placeholder="650"
                                            className="h-8 w-24 rounded-md border border-input bg-card px-2 text-sm text-foreground" />
                                    </td>
                                    <td className="py-1.5 pr-3">
                                        <input value={r.minStay} onChange={(e) => patch(i, 'minStay', e.target.value)}
                                            inputMode="numeric" placeholder="-"
                                            className="h-8 w-16 rounded-md border border-input bg-card px-2 text-sm text-foreground" />
                                    </td>
                                    <td className="py-1.5 pr-3">
                                        <input value={r.label} onChange={(e) => patch(i, 'label', e.target.value)}
                                            placeholder="Christmas"
                                            className="h-8 w-full min-w-[8rem] rounded-md border border-input bg-card px-2 text-sm text-foreground" />
                                    </td>
                                    <td className="py-1.5">
                                        <button type="button" onClick={() => removeRow(i)} aria-label="Remove"
                                            className="rounded p-1 text-red-600 hover:bg-muted dark:text-red-400">
                                            <Trash2 className="h-4 w-4" />
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <button type="button" onClick={addRow}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-input bg-card px-3 py-1.5 text-sm font-medium hover:bg-muted">
                    <Plus className="h-4 w-4" /> Add dates
                </button>
                {/* Both ends count, which is not how a booking's checkout date
                    behaves - worth saying rather than letting someone lose a night. */}
                <p className="mt-1.5 text-xs text-muted-foreground">
                    Both dates are nights the guest stays. For a single night, put the same date in both.
                    Where two rows overlap, the lower one wins.
                </p>
            </div>

            {/* ---- per-guest pricing ---- */}
            <div>
                <div className="mb-1.5 text-sm font-medium text-foreground">Price per guest</div>
                <div className="flex flex-wrap items-end gap-3">
                    <label className="text-xs text-muted-foreground">
                        Guests included in the rate
                        <input value={included} onChange={(e) => setIncluded(e.target.value)}
                            inputMode="numeric" placeholder={String(data.maxGuests)}
                            className="mt-0.5 block h-8 w-24 rounded-md border border-input bg-card px-2 text-sm text-foreground" />
                    </label>
                    <label className="text-xs text-muted-foreground">
                        USD per extra guest
                        <input value={extraFee} onChange={(e) => setExtraFee(e.target.value)}
                            inputMode="decimal" placeholder="0"
                            className="mt-0.5 block h-8 w-24 rounded-md border border-input bg-card px-2 text-sm text-foreground" />
                    </label>
                    <span className="text-xs text-muted-foreground">max {data.maxGuests} guests</span>
                </div>

                <div className="mt-2 overflow-x-auto">
                    <table className="text-xs">
                        <tbody>
                            <tr>
                                <td className="pr-3 py-1 text-muted-foreground">Guests</td>
                                {livePreview.map((p) => <td key={p.guests} className="px-2 py-1 text-center text-muted-foreground">{p.guests}</td>)}
                            </tr>
                            <tr>
                                <td className="pr-3 py-1 text-muted-foreground">USD</td>
                                {livePreview.map((p) => (
                                    <td key={p.guests} className="px-2 py-1 text-center font-medium tabular-nums text-foreground">{p.price}</td>
                                ))}
                            </tr>
                        </tbody>
                    </table>
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">
                    This is what a platform priced per guest will quote. The steps are always equal, because
                    the channel manager carries one rate plus a fee per extra guest &mdash; a platform grid
                    that rises unevenly has to stay in that platform&rsquo;s own extranet.
                </p>
            </div>

            <button type="button" onClick={save} disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                Save and push
            </button>
            <p className="text-xs text-muted-foreground">
                Saving sends the affected nights straight to every connected platform.
            </p>
        </div>
    )
}
