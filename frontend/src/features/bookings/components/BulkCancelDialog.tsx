import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import type { RemovalReason } from '../utils/askRemoval'

export type BulkAnswer = { typed: Extract<RemovalReason, 'platform-cancelled' | 'entry-removed'> | null }

type Row = { _id: string; guestName: string; checkIn: string; source: string; rooms: number; typed: boolean }

type Props = {
    rows: Row[]
    onAnswer: (answer: BulkAnswer | null) => void
}

const SHOW = 8
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

// Confirms cancelling several bookings. Like the single bin button, but asked
// once: bookings staff typed in from a platform need to say whether the guest
// cancelled there too (kept as a record) or the entry was a mistake (it goes).
export default function BulkCancelDialog({ rows, onAnswer }: Props) {
    const typed = rows.filter((r) => r.typed)
    const [reason, setReason] = useState<BulkAnswer['typed']>(null)
    const rooms = rows.reduce((n, r) => n + r.rooms, 0)
    const ready = typed.length === 0 || reason !== null
    // "It" for one booking, "they" for several.
    const one = typed.length === 1

    useEffect(() => {
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onAnswer(null) }
        document.addEventListener('keydown', esc)
        return () => document.removeEventListener('keydown', esc)
    }, [onAnswer])

    const choice = (on: boolean) =>
        `w-full rounded-lg border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
            on ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted'
        }`

    return (
        <div className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-black/45 p-4" onClick={() => onAnswer(null)}>
            <div
                role="dialog" aria-modal="true" aria-label={`Cancel ${rows.length} bookings`}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-2xl"
            >
                <div className="flex items-start justify-between gap-3">
                    <h2 className="text-base font-semibold text-foreground">
                        Cancel {rows.length} booking{rows.length === 1 ? '' : 's'}?
                    </h2>
                    <button type="button" onClick={() => onAnswer(null)} aria-label="Close" className="rounded p-1 text-muted-foreground hover:bg-muted">
                        <X className="h-4 w-4" />
                    </button>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                    {rooms > rows.length ? `${rooms} rooms in all. ` : ''}They leave the calendar, and their nights go back on sale on the connected platforms.
                </p>

                <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto rounded-lg border border-border px-3 py-2 text-sm">
                    {rows.slice(0, SHOW).map((r) => (
                        <li key={r._id} className="flex justify-between gap-3">
                            <span className="truncate text-foreground">{r.guestName}</span>
                            <span className="shrink-0 text-muted-foreground">{day(r.checkIn)} · {r.source}{r.rooms > 1 ? ` · ${r.rooms} rooms` : ''}</span>
                        </li>
                    ))}
                    {rows.length > SHOW && <li className="text-muted-foreground">and {rows.length - SHOW} more</li>}
                </ul>

                {typed.length > 0 && (
                    <div className="mt-4">
                        <p className="text-sm font-medium text-foreground">
                            {one
                                ? `${typed[0]!.guestName}'s booking was typed in from ${typed[0]!.source}. Why is it being removed?`
                                : `${typed.length === rows.length ? 'These were' : `${typed.length} of them were`} typed in from a platform. Why are they being removed?`}
                        </p>
                        <div className="mt-2 space-y-2">
                            <button type="button" onClick={() => setReason('platform-cancelled')} className={choice(reason === 'platform-cancelled')} aria-pressed={reason === 'platform-cancelled'}>
                                <span className="block text-sm font-semibold text-foreground">{one ? `It was cancelled on ${typed[0]!.source}` : 'They were cancelled on the platform'}</span>
                                <span className="block text-xs text-muted-foreground">{one ? 'It stays' : 'They stay'} in Bookings, marked Cancelled.</span>
                            </button>
                            <button type="button" onClick={() => setReason('entry-removed')} className={choice(reason === 'entry-removed')} aria-pressed={reason === 'entry-removed'}>
                                <span className="block text-sm font-semibold text-foreground">{one ? 'It was' : 'They were'} entered by mistake</span>
                                <span className="block text-xs text-muted-foreground">
                                    {one ? 'It disappears' : 'They disappear'} from Bookings. This does not cancel {one ? 'it' : 'them'} on the platform.
                                </span>
                            </button>
                        </div>
                    </div>
                )}

                <div className="mt-5 flex gap-2">
                    <button type="button" onClick={() => onAnswer(null)} className="flex-1 rounded-lg px-4 py-2 text-sm font-medium text-muted-foreground hover:bg-muted">
                        Keep them
                    </button>
                    <button
                        type="button" disabled={!ready}
                        onClick={() => onAnswer({ typed: typed.length ? reason : null })}
                        className="flex-1 rounded-lg bg-destructive px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-40"
                    >
                        Cancel {rows.length} booking{rows.length === 1 ? '' : 's'}
                    </button>
                </div>
            </div>
        </div>
    )
}
