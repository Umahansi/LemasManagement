import type { CSSProperties } from 'react'
import ChannelMark from './ChannelMark'
import { channelFor } from './channels'
import { isPending, type StayBooking } from './stayOverview'

type Props = {
    booking: StayBooking
    style: CSSProperties
    // The stay carries on before/after the visible range - drawn with a flat edge.
    continuesLeft?: boolean
    continuesRight?: boolean
    // Shown before the guest name, e.g. the room in the month view.
    prefix?: string
    compact?: boolean
    // Phone-sized cells: tighter padding, smaller text and mark.
    dense?: boolean
    onClick: (booking: StayBooking, rect: DOMRect) => void
}

function BookingBar({ booking, style, continuesLeft, continuesRight, prefix, compact, dense, onClick }: Props) {
    const channel = channelFor(booking.source)
    const pending = isPending(booking)
    const width = typeof style.width === 'number' ? style.width : Infinity
    const showMark = width >= (dense ? 26 : 34)
    const radius = continuesLeft && continuesRight ? '' : continuesLeft ? 'rounded-r-md' : continuesRight ? 'rounded-l-md' : 'rounded-md'

    return (
        <button
            type="button"
            data-booking
            onClick={(e) => {
                e.stopPropagation()
                onClick(booking, e.currentTarget.getBoundingClientRect())
            }}
            title={`${booking.guestName} · ${channel.label}${pending ? ' · Pending' : ''}`}
            className={`absolute z-10 flex items-center overflow-hidden text-left font-semibold shadow-sm ${dense ? 'gap-1 px-1 text-[10px]' : 'gap-1.5 px-1.5 text-xs'} transition-[filter] hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${radius} ${
                pending ? 'outline-2 -outline-offset-2 outline-dashed outline-amber-400' : ''
            }`}
            style={{ background: channel.bg, color: channel.fg, opacity: pending ? 0.85 : 1, ...style }}
        >
            {showMark && <ChannelMark channel={channel} size={dense ? 11 : compact ? 14 : 16} />}
            <span className="truncate">
                {prefix && <span className="font-medium opacity-80">{prefix} · </span>}
                {booking.guestName}
            </span>
        </button>
    )
}

export default BookingBar
