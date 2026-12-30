import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { setSoldWhole, type NestizRoomTypeStatus } from '../services/nestizService'
import { nestizErrorText } from './useNestizStatus'

// "Sell as one" for a room type whose rooms the platforms sell as a single
// unit - Victoria Hideout's four villa bedrooms are one Deluxe Villa on
// Booking.com. Only offered for a type with more than one room, and only
// changeable while no platform is live on it: switching under a live
// connection would offer the wrong number of rooms until it settled.

export default function SoldWholeToggle({ roomType, onChanged }: {
    roomType: NestizRoomTypeStatus
    onChanged: () => void
}) {
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const rooms = roomType.liveUnitCount
    const on = Boolean(roomType.soldWhole)
    const live = roomType.channels.filter((c) => c.status === 'connected')

    // One room is always sold whole; there is nothing to choose.
    if (rooms < 2 && !on) return null

    const toggle = async () => {
        setBusy(true); setError(null)
        try {
            await setSoldWhole(roomType.id, !on)
            onChanged()
        } catch (err) {
            setError(nestizErrorText(err, 'Could not change it'))
        } finally {
            setBusy(false)
        }
    }

    return (
        <div className="mb-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm">
            <label className={`flex items-start gap-2 ${live.length ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}>
                <input
                    type="checkbox" className="mt-0.5" checked={on}
                    disabled={busy || live.length > 0} onChange={() => { void toggle() }}
                />
                <span>
                    <span className="font-medium text-foreground">
                        Sell the {rooms} {roomType.label} rooms as one on the platforms
                    </span>
                    {busy && <Loader2 className="ml-1.5 inline h-3.5 w-3.5 animate-spin" />}
                    <span className="block text-xs text-muted-foreground">
                        {on
                            ? `The platforms see 1 ${roomType.label}. Any room booked in Lemas closes it there until all ${rooms} are free again, and a platform booking blocks all ${rooms} rooms here. Staff still book the rooms one by one.`
                            : `For rooms the platforms sell together, like the bedrooms of one villa. Leave off when each room is sold on its own.`}
                    </span>
                    {live.length > 0 && (
                        <span className="block text-xs text-amber-700 dark:text-amber-400">
                            Disconnect it from the platforms before changing this.
                        </span>
                    )}
                </span>
            </label>
            {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>}
        </div>
    )
}
