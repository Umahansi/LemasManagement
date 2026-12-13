import type { NestizRoomTypeStatus } from '../services/nestizService'

/** Where each connected platform stands, in a glance's worth of space. */
export default function NestizChannelChips({ roomType }: { roomType: NestizRoomTypeStatus }) {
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
