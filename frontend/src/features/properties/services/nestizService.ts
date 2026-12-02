import apiClient from '../../../shared/services/apiClient'

// Admin-only endpoints for the Nestiz channel manager. All of them are gated
// per property on Property.nestizEnabled - a property with the toggle off is
// untouched by any of this and keeps using the iCal sync.

export type NestizChannelState = {
    channel: string
    status?: string
    hotelId?: string
    optionId?: string
    lastError?: string
}

export type NestizRoomTypeStatus = {
    id: string
    label: string
    slug: string
    nestizListingId?: string
    storedMode?: string
    modeMatches: boolean
    units?: number
    /** Active Units of this type right now - differs from `units` when someone added or removed a room. */
    liveUnitCount: number
    unitsDrifted: boolean
    maxGuests?: number
    otaRateUSD?: number
    otaMinStay?: number
    /** Has both a listing and a price, so it can actually be sold. */
    ready: boolean
    calendarPushedThrough?: string
    lastCalendarPushAt?: string
    channels: NestizChannelState[]
}

export type NestizStatus = {
    propertyId: string
    title: string
    nestizEnabled: boolean
    nestizType?: string
    nestizCurrency?: string
    nestizPropertyId?: string
    storedMode?: string
    currentMode?: 'test' | 'live'
    /** False when the stored ids came from a different key than the one in use. */
    modeMatches: boolean
    roomTypes: NestizRoomTypeStatus[]
    outbox: { pending: number; failed: number; lastError?: string }
    checklist?: { done: number; total: number; readyForLive: boolean; outstanding: string[] }
}

export type SyncResult = {
    nestizPropertyId: string
    mode: string
    propertyCreated: boolean
    propertyRecovered: boolean
    roomTypes: { unitTypeLabel: string; nestizListingId: string; units: number; maxGuests: number; created: boolean; recovered: boolean }[]
}

export type PushCalendarResult = {
    queued: number
    message?: string
    plans: { unitTypeLabel: string; from: string; to: string; nights: number; rate: number }[]
    outbox?: { succeeded: number; retrying: number; failed: number; errors: string[] }
}

export const getNestizStatus = (propertyId: string) =>
    apiClient.get<NestizStatus>(`/nestiz/properties/${propertyId}/status`).then((r) => r.data)

export const syncPropertyToNestiz = (propertyId: string) =>
    apiClient.post<SyncResult>(`/nestiz/properties/${propertyId}/sync`).then((r) => r.data)

/**
 * The rate is stored here but sent by the calendar push; maxGuestsOverride is
 * a listing attribute and reaches Nestiz on the next sync. The panel runs both
 * after saving, so the order is invisible to the user.
 */
export const setRoomTypeRate = (
    roomTypeId: string,
    body: { otaRateUSD: number; otaMinStay?: number | null; maxGuestsOverride?: number | null }
) => apiClient.put(`/nestiz/room-types/${roomTypeId}/rate`, body).then((r) => r.data)

export const pushCalendar = (propertyId: string, full = false) =>
    apiClient.post<PushCalendarResult>(`/nestiz/properties/${propertyId}/push-calendar`, { full }).then((r) => r.data)

export const reconcileUnits = (propertyId: string) =>
    apiClient.post<{ changes: { label: string; from: number; to: number }[] }>(
        `/nestiz/properties/${propertyId}/reconcile-units`
    ).then((r) => r.data)
