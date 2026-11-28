import { useState } from 'react'
import type { Channel } from './channels'

// Logo files that failed to load this session - skip retrying them per bar.
const missingLogos = new Set<string>()

/**
 * Channel mark drawn straight on the booking bar - no background square.
 * Uses the channel's official logo file when one has been added under
 * public/channels/, otherwise a bold letter mark in the channel's colours.
 */
function ChannelMark({ channel, size = 16 }: { channel: Channel; size?: number }) {
    const [failed, setFailed] = useState(() => !channel.logo || missingLogos.has(channel.logo))

    if (channel.logo && !failed) {
        return (
            <img
                src={channel.logo}
                alt=""
                aria-hidden
                className="shrink-0 object-contain"
                style={{ height: size, width: 'auto', maxWidth: size * 4 }}
                onError={() => {
                    missingLogos.add(channel.logo!)
                    setFailed(true)
                }}
            />
        )
    }

    return (
        <span
            aria-hidden
            className="inline-flex shrink-0 items-baseline font-black leading-none"
            style={{
                color: channel.markColor,
                fontSize: Math.round(size * 0.95),
                fontFamily: 'Arial, Helvetica, sans-serif',
                letterSpacing: '-0.04em',
            }}
        >
            {channel.mark}
            {channel.accent && <span style={{ color: channel.accent }}>.</span>}
        </span>
    )
}

export default ChannelMark
