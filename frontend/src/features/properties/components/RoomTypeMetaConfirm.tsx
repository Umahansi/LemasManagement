import { useEffect } from 'react'
import { AlertTriangle, Loader2, X } from 'lucide-react'

// Confirming a change to the two figures that are not dates.
//
// These two are different in kind from everything else on the rates screen. A
// dated price changes some nights; the base price changes every night that
// does not have one of its own, and max guests changes what the listing itself
// claims to sleep. When a platform is connected, both are live within a
// minute of saving, on a site Lemas cannot then correct by hand.
//
// So the figures are shown as old -> new rather than described, because a
// number you can read next to the one it replaces is the only form in which a
// typo is visible. And clearing the base price gets a heavier warning than
// changing it: changing a price sells the same nights at a different figure,
// clearing it takes nights off sale on every platform at once.

export type MetaChange = {
    /** Which figure, in the words the editor uses for it. */
    field: string
    from: string
    to: string
}

type Props = {
    roomTypeLabel: string
    changes: MetaChange[]
    /** Channels that are selling this room right now, by name. */
    connected: string[]
    /** True when the base price is being removed rather than altered. */
    clearing: boolean
    busy: boolean
    error: string | null
    onCancel: () => void
    onConfirm: () => void
}

export default function RoomTypeMetaConfirm({
    roomTypeLabel, changes, connected, clearing, busy, error, onCancel, onConfirm,
}: Props) {
    useEffect(() => {
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onCancel() }
        document.addEventListener('keydown', esc)
        return () => document.removeEventListener('keydown', esc)
    }, [onCancel, busy])

    const live = connected.length > 0

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-6"
            onClick={() => { if (!busy) onCancel() }}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                role="dialog" aria-modal="true" aria-label="Confirm the change"
                className="mt-16 w-full max-w-md rounded-xl border border-border bg-card shadow-2xl"
            >
                <div className="flex items-start justify-between gap-3 px-6 pt-5">
                    <div>
                        <h2 className="text-lg font-semibold text-foreground">
                            {clearing ? 'Remove the base price?' : 'Send this to the platforms?'}
                        </h2>
                        <p className="text-sm text-muted-foreground">{roomTypeLabel}</p>
                    </div>
                    <button
                        type="button" onClick={onCancel} aria-label="Close" disabled={busy}
                        className="rounded p-1 text-muted-foreground hover:bg-muted disabled:opacity-50"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <dl className="mx-6 mt-4 divide-y divide-border rounded-lg border border-border text-sm">
                    {changes.map((c) => (
                        <div key={c.field} className="flex items-baseline justify-between gap-3 px-3 py-2">
                            <dt className="text-muted-foreground">{c.field}</dt>
                            <dd className="text-right">
                                <span className="text-muted-foreground line-through">{c.from}</span>
                                <span className="mx-1.5 text-muted-foreground">&rarr;</span>
                                <span className="font-semibold text-foreground">{c.to}</span>
                            </dd>
                        </div>
                    ))}
                </dl>

                {clearing && (
                    <p className="mx-6 mt-3 flex items-start gap-2 rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>
                            Nights without their own price will <strong>close on all platforms</strong>.
                            Only the dates that carry a price of their own stay on sale.
                        </span>
                    </p>
                )}

                {live && (
                    <p className="mx-6 mt-3 flex items-start gap-2 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>
                            This room is on sale on{' '}
                            <strong>{connected.join(', ')}</strong>
                            {clearing
                                ? '. The nights close there as soon as the push goes out.'
                                : '. Guests there are quoted the new figure as soon as the push goes out.'}
                        </span>
                    </p>
                )}

                {!live && (
                    <p className="mx-6 mt-3 text-xs text-muted-foreground">
                        No platform is selling this room yet, so nothing changes for guests today.
                        It is stored and goes out with the first activation.
                    </p>
                )}

                {error && <p className="mx-6 mt-3 text-sm text-destructive">{error}</p>}

                <div className="flex justify-end gap-2 px-6 py-4">
                    <button
                        type="button" onClick={onCancel} disabled={busy}
                        className="h-9 rounded-md border border-input px-3 text-sm hover:bg-muted disabled:opacity-50"
                    >
                        Cancel
                    </button>
                    <button
                        type="button" onClick={onConfirm} disabled={busy}
                        className={`inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50 ${
                            clearing ? 'bg-destructive' : 'bg-primary'
                        }`}
                    >
                        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                        {clearing ? 'Remove it' : 'Save and send'}
                    </button>
                </div>
            </div>
        </div>
    )
}
