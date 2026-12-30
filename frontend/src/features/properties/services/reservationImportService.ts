import apiClient from '../../../shared/services/apiClient'

// Bringing a platform's existing reservations into Lemas from its own list
// (Booking.com's Reservations page saved as a PDF). Admin only.

export type ImportAction =
    | 'add' | 'fill-in' | 'exists' | 'cancelled' | 'cancelled-on-platform'
    | 'past' | 'needs-room-type' | 'no-room' | 'unreadable'

export type ParsedReservation = {
    guestName: string
    adults: number | null
    children: number | null
    checkIn: string
    checkOut: string
    rooms: number
    roomName: string
    bookedOn: string | null
    status: 'ok' | 'cancelled' | 'no-show' | 'other'
    statusText: string
    price: number | null
    commission: number | null
    currency: string | null
    bookingNumber: string
}

export type PreviewRow = ParsedReservation & {
    action: ImportAction
    message: string
    unitType: string | null
    rooms_planned: string[]
    matchedBookingId?: string
}

export type ImportPreview = {
    rows: PreviewRow[]
    roomNames: { name: string; unitType: string | null; remembered: boolean }[]
    unitTypes: { unitType: string; rooms: number; soldWhole: boolean }[]
    counts: Partial<Record<ImportAction, number>>
    parsed: ParsedReservation[]
    pages: number
    problems: string[]
}

export const previewReservationImport = (propertyId: string, file: File, overrides: Record<string, string>) => {
    const form = new FormData()
    form.append('file', file)
    form.append('propertyId', propertyId)
    form.append('source', 'booking.com')
    form.append('overrides', JSON.stringify(overrides))
    return apiClient.post<ImportPreview>('/reservation-import/preview', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
    }).then((r) => r.data)
}

export const commitReservationImport = (body: {
    propertyId: string
    rows: ParsedReservation[]
    overrides: Record<string, string>
    selected: string[]
}) => apiClient.post<{ added: number; filledIn: number; bookingIds: string[]; skipped: { bookingNumber: string; reason: string }[] }>(
    '/reservation-import/commit', { ...body, source: 'booking.com' },
).then((r) => r.data)
