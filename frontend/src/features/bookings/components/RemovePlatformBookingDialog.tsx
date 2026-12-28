import { useEffect } from 'react'
import { X } from 'lucide-react'
import type { RemovalReason } from '../utils/askRemoval'

type Props = {
    what: string
    source: string
    rooms: number
    onAnswer: (reason: RemovalReason | null) => void
}

// Asked when staff remove a platform reservation they typed in themselves.
// Lemas isn't told what happened on the platform, so only they know whether
// this is a real cancellation (kept on record) or just a wrong entry.
export default function RemovePlatformBookingDialog({ what, source, rooms, onAnswer }: Props) {
    useEffect(() => {
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onAnswer(null) }
        document.addEventListener('keydown', esc)
        return () => document.removeEventListener('keydown', esc)
    }, [onAnswer])

    const choice = 'w-full rounded-lg border border-border px-4 py-3 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary'

    return (
        <div className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-black/45 p-4" onClick={() => onAnswer(null)}>
            <div
                role="dialog" aria-modal="true" aria-label={`Remove ${what}`}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-2xl"
            >
                <div className="flex items-start justify-between gap-3">
                    <h2 className="text-base font-semibold text-foreground">Why are you removing {what}?</h2>
                    <button type="button" onClick={() => onAnswer(null)} aria-label="Close" className="rounded p-1 text-muted-foreground hover:bg-muted">
                        <X className="h-4 w-4" />
                    </button>
                </div>
                {rooms > 1 && <p className="mt-1 text-sm text-muted-foreground">All {rooms} rooms will be removed.</p>}
                <div className="mt-4 space-y-2">
                    <button type="button" autoFocus onClick={() => onAnswer('platform-cancelled')} className={choice}>
                        <span className="block text-sm font-semibold text-foreground">It was cancelled on {source}</span>
                        <span className="block text-xs text-muted-foreground">Stays in Bookings, marked Cancelled.</span>
                    </button>
                    <button type="button" onClick={() => onAnswer('entry-removed')} className={choice}>
                        <span className="block text-sm font-semibold text-foreground">It was entered by mistake</span>
                        <span className="block text-xs text-muted-foreground">
                            Disappears from Bookings. This does not cancel it on {source}, and the room can go back on sale.
                        </span>
                    </button>
                </div>
                <button type="button" onClick={() => onAnswer(null)} className="mt-4 w-full rounded-lg px-4 py-2 text-sm font-medium text-muted-foreground hover:bg-muted">
                    Keep the booking
                </button>
            </div>
        </div>
    )
}
