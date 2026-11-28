// Booking channels: brand colour + short mark, used by the calendar views and
// legends so the channel is recognisable at a glance. Colours are hex so they
// match each brand exactly (Tailwind's palette doesn't have them).

export type Channel = {
    key: string
    label: string
    // Bar background and text colour.
    bg: string
    fg: string
    // Letter mark drawn straight on the bar (no background square).
    markColor: string
    mark: string
    // Official logo, if the file has been added under public/channels/.
    // Falls back to the letter mark when the file is missing.
    logo?: string
    // Optional accent dot after the mark (Booking.com's light-blue dot).
    accent?: string
}

export const CHANNELS: Channel[] = [
    { key: 'manual', label: 'Direct', bg: '#0f766e', fg: '#ffffff', markColor: '#ffffff', mark: 'D' },
    { key: 'booking.com', label: 'Booking.com', bg: '#003580', fg: '#ffffff', markColor: '#ffffff', mark: 'B', accent: '#5bc8f5', logo: '/channels/booking.svg' },
    { key: 'airbnb', label: 'Airbnb', bg: '#ff5a5f', fg: '#ffffff', markColor: '#ffffff', mark: 'a', logo: '/channels/airbnb.svg' },
    { key: 'expedia', label: 'Expedia', bg: '#191e3b', fg: '#ffffff', markColor: '#fddb32', mark: 'e', logo: '/channels/expedia.svg' },
    { key: 'agoda', label: 'Agoda', bg: '#5542f6', fg: '#ffffff', markColor: '#ffffff', mark: 'a', accent: '#ff4d5e', logo: '/channels/agoda.svg' },
]

const BY_KEY = new Map(CHANNELS.map((c) => [c.key, c]))
const ALIASES: Record<string, string> = {
    direct: 'manual',
    'walk-in': 'manual',
    booking: 'booking.com',
    bookingcom: 'booking.com',
    'expedia.com': 'expedia',
    'agoda.com': 'agoda',
}

export function channelFor(source?: string): Channel {
    const key = (source ?? 'manual').trim().toLowerCase()
    return BY_KEY.get(key) ?? BY_KEY.get(ALIASES[key] ?? '') ?? CHANNELS[0]
}
