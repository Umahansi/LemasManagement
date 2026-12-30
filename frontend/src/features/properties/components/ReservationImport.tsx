import { useMemo, useState } from 'react'
import { FileUp, Loader2 } from 'lucide-react'
import axios from 'axios'
import {
    commitReservationImport, previewReservationImport, IMPORT_PLATFORMS,
    type ImportAction, type ImportPlatform, type ImportPreview,
} from '../services/reservationImportService'

// Existing reservations from a platform's own list, at go-live.
//
// Upload the platform's reservation list - Booking.com's Reservations page as
// a PDF, or any supported platform's list as CSV - see what each row would
// become, choose, add. Nothing is saved until Add, and adding the same
// file twice adds nothing the second time.

const LABEL: Record<ImportAction, string> = {
    add: 'New',
    'fill-in': 'Fill in',
    exists: 'Already in Lemas',
    cancelled: 'Cancelled',
    'cancelled-on-platform': 'Check',
    past: 'Past',
    'needs-room-type': 'Room type?',
    'no-room': 'No room free',
    unreadable: 'Unreadable',
}

const TONE: Record<ImportAction, string> = {
    add: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
    'fill-in': 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
    exists: 'bg-muted text-muted-foreground',
    cancelled: 'bg-muted text-muted-foreground',
    past: 'bg-muted text-muted-foreground',
    'cancelled-on-platform': 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
    'needs-room-type': 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
    'no-room': 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
    unreadable: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
}

const ADDABLE: ImportAction[] = ['add', 'fill-in']

const fmtDay = (iso: string) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '?')
const messageOf = (err: unknown, fallback: string) =>
    axios.isAxiosError(err) && err.response?.data?.message ? String(err.response.data.message) : fallback

export default function ReservationImport({ propertyId }: { propertyId: string }) {
    const [platform, setPlatform] = useState<ImportPlatform>('booking.com')
    const [file, setFile] = useState<File | null>(null)
    const platformLabel = IMPORT_PLATFORMS.find((p) => p.value === platform)?.label ?? platform
    const [preview, setPreview] = useState<ImportPreview | null>(null)
    const [overrides, setOverrides] = useState<Record<string, string>>({})
    /** Booking numbers left unticked; everything addable is ticked by default. */
    const [unticked, setUnticked] = useState<Set<string>>(new Set())
    const [busy, setBusy] = useState<'preview' | 'add' | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [done, setDone] = useState<string | null>(null)

    const load = async (f: File, o: Record<string, string>) => {
        setBusy('preview'); setError(null)
        try {
            setPreview(await previewReservationImport(propertyId, platform, f, o))
        } catch (err) {
            setPreview(null)
            setError(messageOf(err, 'Could not read that file'))
        } finally {
            setBusy(null)
        }
    }

    const selected = useMemo(
        () => (preview?.rows ?? []).filter((r) => ADDABLE.includes(r.action) && !unticked.has(r.bookingNumber)).map((r) => r.bookingNumber),
        [preview, unticked],
    )

    const onFile = (f: File | null) => {
        setFile(f); setPreview(null); setDone(null); setUnticked(new Set())
        if (f) void load(f, overrides)
    }

    // Room names are remembered per platform, so a new platform starts clean.
    const choosePlatform = (p: ImportPlatform) => {
        setPlatform(p); setFile(null); setPreview(null); setOverrides({}); setUnticked(new Set()); setDone(null); setError(null)
    }

    const chooseType = (name: string, unitType: string) => {
        const next = { ...overrides, [name]: unitType }
        setOverrides(next)
        if (file) void load(file, next)
    }

    const add = async () => {
        if (!preview || !file || selected.length === 0) return
        setBusy('add'); setError(null)
        try {
            const result = await commitReservationImport({ propertyId, source: platform, rows: preview.parsed, overrides, selected })
            const parts = []
            if (result.added) parts.push(`Added ${result.added} reservation${result.added === 1 ? '' : 's'}`)
            if (result.filledIn) parts.push(`filled in ${result.filledIn}`)
            if (result.skipped.length) parts.push(`${result.skipped.length} skipped - the calendar changed since the preview`)
            setDone(parts.join(', ') || 'Nothing was added')
            setUnticked(new Set())
            await load(file, overrides)
        } catch (err) {
            setError(messageOf(err, 'Could not add them'))
        } finally {
            setBusy(null)
        }
    }

    const toggle = (n: string) => setUnticked((prev) => {
        const next = new Set(prev)
        if (next.has(n)) next.delete(n); else next.add(n)
        return next
    })

    return (
        <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">
                For reservations made before this property was connected. Only what is in the file is read, and
                the file is not kept.
            </p>

            <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    From
                    <select
                        value={platform} disabled={busy !== null}
                        onChange={(e) => choosePlatform(e.target.value as ImportPlatform)}
                        className="rounded-md border border-input bg-card px-2 py-1.5 text-sm text-foreground"
                    >
                        {IMPORT_PLATFORMS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                    </select>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-input bg-card px-3 py-1.5 font-medium text-foreground hover:bg-muted">
                    {busy === 'preview' ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
                    {file ? 'Choose another file' : platform === 'booking.com' ? 'Upload PDF or CSV' : 'Upload CSV'}
                    <input
                        type="file" className="hidden"
                        accept={platform === 'booking.com' ? 'application/pdf,.pdf,text/csv,.csv' : 'text/csv,.csv'}
                        onChange={(e) => { onFile(e.target.files?.[0] ?? null); e.target.value = '' }}
                    />
                </label>
                {file && <span className="text-xs text-muted-foreground">{file.name}</span>}
            </div>

            <p className="text-xs text-muted-foreground">
                {platform === 'booking.com' ? (
                    <>
                        In the extranet open <strong>Reservations</strong> and set the dates. Then either
                        <strong> Download</strong> the list as CSV, or set <strong>Show</strong> to the most per page and
                        save the page as a PDF (Print &rarr; Save as PDF).
                    </>
                ) : (
                    <>
                        Export the bookings list from the {platformLabel} extranet
                        as CSV. If it downloads as Excel, open it and use Save As &rarr; CSV. It needs the booking number,
                        check-in and check-out; guest, room type, status and price are read when they are there.
                    </>
                )}
            </p>

            {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
            {done && <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">{done}.</p>}

            {preview && (
                <>
                    {preview.problems.length > 0 && (
                        <ul className="list-disc pl-5 text-amber-700 dark:text-amber-400">
                            {preview.problems.map((p) => <li key={p}>{p}</li>)}
                        </ul>
                    )}

                    {preview.roomNames.length > 0 && (
                        <div className="rounded-lg border border-border p-3">
                            <p className="mb-2 text-xs font-medium text-muted-foreground">{platformLabel}&rsquo;s room names, and the Lemas room type each one is</p>
                            <div className="space-y-1.5">
                                {preview.roomNames.map((rn) => (
                                    <label key={rn.name} className="flex flex-wrap items-center gap-2">
                                        <span className="min-w-48 text-foreground">{rn.name}</span>
                                        <span className="text-muted-foreground">&rarr;</span>
                                        <select
                                            value={rn.unitType ?? ''} onChange={(e) => chooseType(rn.name, e.target.value)}
                                            disabled={busy !== null}
                                            className={`h-8 rounded-md border bg-card px-2 text-foreground ${rn.unitType ? 'border-input' : 'border-amber-400'}`}
                                        >
                                            <option value="" disabled>Choose a room type</option>
                                            {preview.unitTypes.map((t) => (
                                                <option key={t.unitType} value={t.unitType}>
                                                    {t.unitType} ({t.rooms} room{t.rooms === 1 ? '' : 's'}{t.soldWhole ? ', sold whole' : ''})
                                                </option>
                                            ))}
                                        </select>
                                        {rn.remembered && <span className="text-xs text-muted-foreground">remembered</span>}
                                    </label>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* A stacked list rather than a seven-column table: the card is
                        narrow when the property isn't switched on yet. */}
                    <ul className="divide-y divide-border rounded-lg border border-border">
                        {preview.rows.map((r) => {
                            const addable = ADDABLE.includes(r.action)
                            const people = r.adults || r.children
                                ? `${r.adults ?? 0} adult${r.adults === 1 ? '' : 's'}${r.children ? `, ${r.children} child${r.children === 1 ? '' : 'ren'}` : ''}`
                                : null
                            const room = r.rooms_planned.length
                                ? r.rooms_planned.join(', ')
                                : `${r.rooms > 1 ? `${r.rooms} × ` : ''}${r.unitType ?? r.roomName}`
                            const money = (n: number) => `${r.currency === 'USD' || !r.currency ? 'US$' : `${r.currency} `}${n.toFixed(2)}`
                            // The sale, commission included - the commission is shown so that is plain.
                            const price = r.price !== null
                                ? `${money(r.price)}${r.commission ? ` (incl. ${money(r.commission)} commission)` : ''}`
                                : null
                            return (
                                <li key={r.bookingNumber} className={`flex gap-3 px-3 py-2.5 text-xs ${addable ? '' : 'text-muted-foreground'}`}>
                                    <input
                                        type="checkbox" className="mt-0.5"
                                        disabled={!addable || busy !== null}
                                        checked={addable && !unticked.has(r.bookingNumber)}
                                        onChange={() => toggle(r.bookingNumber)}
                                        aria-label={`Add ${r.guestName}`}
                                    />
                                    <div className="min-w-0 flex-1 space-y-0.5">
                                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                                            <span>
                                                <span className={`text-sm ${addable ? 'font-medium text-foreground' : ''}`}>{r.guestName}</span>
                                                {people && <span className="ml-1.5 text-muted-foreground">{people}</span>}
                                            </span>
                                            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONE[r.action]}`}>{LABEL[r.action]}</span>
                                        </div>
                                        <div className="text-muted-foreground">
                                            <span className="text-foreground">{fmtDay(r.checkIn)} &ndash; {fmtDay(r.checkOut)}</span>
                                            {' · '}{room}
                                            {price && <>{' · '}<span className="tabular-nums">{price}</span></>}
                                            {' · '}<span className="font-mono">{r.bookingNumber}</span>
                                        </div>
                                        {r.message && r.message.toLowerCase() !== LABEL[r.action].toLowerCase() && (
                                            <div className="text-muted-foreground">{r.message}</div>
                                        )}
                                    </div>
                                </li>
                            )
                        })}
                    </ul>

                    <div className="flex flex-wrap items-center gap-3">
                        <button
                            type="button" onClick={() => { void add() }}
                            disabled={busy !== null || selected.length === 0}
                            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                        >
                            {busy === 'add' && <Loader2 className="h-4 w-4 animate-spin" />}
                            Add {selected.length} reservation{selected.length === 1 ? '' : 's'}
                        </button>
                        <span className="text-xs text-muted-foreground">
                            {preview.rows.length} read{file && /\.pdf$/i.test(file.name) ? ` from ${preview.pages} page${preview.pages === 1 ? '' : 's'}` : ''}.
                            New ones go in a free room of the type chosen; on a connected property the other platforms close those nights too.
                        </span>
                    </div>
                </>
            )}
        </div>
    )
}
