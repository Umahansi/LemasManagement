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

// ---- channel connection ---------------------------------------------------

export type NestizPlatform = {
    channel: string
    name?: string
    category?: string
    main?: boolean
    /** property_id needs a hotel id; oauth sends the owner to the platform; account needs a username and password. */
    connection?: string
    credentials?: { key: string; secret?: boolean }[]
    /** The provider the owner must accept in that platform's extranet first. */
    connectivity_provider?: string | null
}

export type PreflightCheck = { id: string; label: string; ok: boolean; detail?: string }
export type Preflight = { roomTypeId: string; roomTypeLabel: string; ready: boolean; checks: PreflightCheck[] }

export type OccupancyPlan = {
    pricing: string
    /** Exactly what Lemas will send to Nestiz for this mapping. */
    willSend: Record<string, unknown>
    explanation: string
    occupancies?: number[]
}

export type ChannelOption = {
    optionId?: string
    room_id?: string
    room_title?: string
    rate_id?: string
    rate_title?: string
    title?: string
    readonly?: boolean
    pricing?: string
    occupancies?: number[]
    linked_rate_ids?: string[]
    linked_to?: string | null
    currency?: string
    plan: OccupancyPlan
    /** Set when the platform's room name or occupancy disagrees with the Lemas room type. */
    mismatch?: string | null
}

export type ChannelOptionsResponse = {
    roomType: {
        id: string
        label: string
        maxGuests: number
        /** The base price, which may be null when the room type is priced only by date. */
        otaRateUSD: number | null
        /** What it really charges: the base price, or the lowest dated one. */
        effectiveRateUSD: number | null
        rateSource: 'base' | 'dated' | null
        /** False blocks Activate - a listing with no price sells nothing. */
        priced: boolean
        liveMaxGuests?: number | null
        liveUnits?: number | null
        maxGuestsMatches?: boolean | null
    }
    options: ChannelOption[]
}

export type LiveChannel = {
    channel: string
    status?: string
    paused?: boolean
    hotel_id?: string
    external_id?: string
    external_title?: string
    error?: string | null
    authorization_url?: string
}

export const getPlatforms = () =>
    apiClient.get<{ main: NestizPlatform[]; all: NestizPlatform[] }>('/nestiz/platforms').then((r) => r.data)

export const getPreflight = (roomTypeId: string) =>
    apiClient.get<Preflight>(`/nestiz/room-types/${roomTypeId}/preflight`).then((r) => r.data)

export const getLiveChannels = (roomTypeId: string) =>
    apiClient.get<{ data: LiveChannel[] }>(`/nestiz/room-types/${roomTypeId}/channels`).then((r) => r.data)

export const connectChannel = (
    roomTypeId: string,
    body: { channel: string; hotelId?: string; credentials?: Record<string, string>; returnUrl?: string }
) => apiClient.post<LiveChannel>(`/nestiz/room-types/${roomTypeId}/channels`, body).then((r) => r.data)

export const getChannelOptions = (roomTypeId: string, channel: string) =>
    apiClient.get<ChannelOptionsResponse>(`/nestiz/room-types/${roomTypeId}/channels/${channel}/options`).then((r) => r.data)

export const activateChannel = (
    roomTypeId: string,
    channel: string,
    body: { optionId: string; importCalendar?: boolean; guestsIncluded?: number; extraGuestFee?: number; force?: boolean }
) => apiClient.post(`/nestiz/room-types/${roomTypeId}/channels/${channel}/activate`, body).then((r) => r.data)

export const channelAction = (roomTypeId: string, channel: string, action: 'pause' | 'resume' | 'resync' | 'import-bookings') =>
    apiClient.post(`/nestiz/room-types/${roomTypeId}/channels/${channel}/${action}`).then((r) => r.data)

export const disconnectChannel = (roomTypeId: string, channel: string) =>
    apiClient.delete(`/nestiz/room-types/${roomTypeId}/channels/${channel}`).then((r) => r.data)

export const pushExistingBookings = (propertyId: string) =>
    apiClient.post<{ considered: number; queued: number; alreadySent: number; skipped: { reason: string; count: number }[] }>(
        `/nestiz/properties/${propertyId}/backfill`
    ).then((r) => r.data)

// ---- per-platform pricing (adjustment, extra rates, preview) -------------

export type GuestPriceRow = { guests: number; price: number; basis: 'exact' | 'derived' | 'flat' }
export type PreviewNight = {
    from: string; to: string; closed: boolean
    standardRate?: number; rate?: number; perGuest: GuestPriceRow[]
}
export type PlanPreview = { key: string; label: string; adjustmentUSD: number; pricing: string; nights: PreviewNight[] }
export type ChannelPreview = {
    roomTypeId: string; label: string; channel: string; status: string | null; live: boolean
    pricing: string | null; pricingSource: 'stored' | 'live' | 'unknown'
    occupancy: { maxGuests: number; guestsIncluded: number; extraGuestFee: number; fewerGuestDiscount: number }
    guestCounts: number[]; plans: PlanPreview[]
    window: { from: string; to: string; days: number }
    switchOpen: boolean
}

export const getChannelPreview = (roomTypeId: string, channel: string, days = 120) =>
    apiClient.get<ChannelPreview>(`/nestiz/room-types/${roomTypeId}/channels/${channel}/preview`, { params: { days } })
        .then((r) => r.data)

export const setChannelAdjustment = (roomTypeId: string, channel: string, adjustmentUSD: number) =>
    apiClient.put(`/nestiz/room-types/${roomTypeId}/channels/${channel}/adjustment`, { adjustmentUSD }).then((r) => r.data)

export type RateMapping = { optionId: string; ratePlanId: string; label?: string; adjustmentUSD?: number }

export const getRateMappings = (roomTypeId: string, channel: string) =>
    apiClient.get<{ mapped: RateMapping[]; options: ChannelOption[] }>(
        `/nestiz/room-types/${roomTypeId}/channels/${channel}/rate-mappings`
    ).then((r) => r.data)

export const addRateMapping = (roomTypeId: string, channel: string, body: { optionId: string; adjustmentUSD: number; label?: string }) =>
    apiClient.post(`/nestiz/room-types/${roomTypeId}/channels/${channel}/rate-mappings`, body).then((r) => r.data)

export const beginPriceSwitch = (roomTypeId: string, channel: string, days = 120) =>
    apiClient.post(`/nestiz/room-types/${roomTypeId}/channels/${channel}/switch/begin`, { days }).then((r) => r.data)

export const finishPriceSwitch = (roomTypeId: string, channel: string, opts: { days?: number; abandon?: boolean } = {}) =>
    apiClient.post(`/nestiz/room-types/${roomTypeId}/channels/${channel}/switch/finish`, opts).then((r) => r.data)

// ---- closed nights, for the booking calendar --------------------------

export type ClosedNightRange = { from: string; to: string }
export type ClosedNightsByType = { unitTypeSlug: string; label: string; closed: ClosedNightRange[] }

export const getClosedNights = (propertyId: string, days = 120) =>
    apiClient.get<{ window: { from: string; to: string; days: number }; roomTypes: ClosedNightsByType[] }>(
        `/nestiz/properties/${propertyId}/closed-nights`, { params: { days } }
    ).then((r) => r.data)

// ---- rooms held back from sale, on top of real bookings -----------------

export type HeldRange = { from: string; to: string; held: number }
export type HeldNight = { from: string; to: string; held: number; available: number }
export type HeldConflict = { from: string; to: string; held: number; bookingId: string; checkIn: string; checkOut: string }

export const getHeldRooms = (roomTypeId: string, days = 120) =>
    apiClient.get<{
        roomTypeId: string; label: string; units: number; heldRanges: HeldRange[]
        window: { from: string; to: string; days: number }; nights: HeldNight[]; conflicts: HeldConflict[]
    }>(`/nestiz/room-types/${roomTypeId}/held`, { params: { days } }).then((r) => r.data)

export const saveHeldRooms = (roomTypeId: string, heldRanges: HeldRange[]) =>
    apiClient.put<{ saved: number; created: number; cancelled: number; unchanged: number; errors: string[] }>(
        `/nestiz/room-types/${roomTypeId}/held`, { heldRanges }
    ).then((r) => r.data)

/** Nestiz's own property types. Immutable once the property exists there. */
export const NESTIZ_PROPERTY_TYPES = [
    { value: 'guest_house', label: 'Guest house' },
    { value: 'hotel', label: 'Hotel' },
    { value: 'resort', label: 'Resort' },
    { value: 'hostel', label: 'Hostel' },
] as const

export const setNestizEnabled = (
    propertyId: string,
    body: { enabled: boolean; nestizType?: string; nestizCurrency?: string }
) => apiClient.put<{ nestizEnabled: boolean; message: string }>(
    `/nestiz/properties/${propertyId}/enabled`, body
).then((r) => r.data)

export type WebhookRegistration = {
    mode: string
    endpoint: string
    webhookId: string
    events?: string[]
    removed: string[]
    /** Returned ONCE by Nestiz. Never stored anywhere by Lemas. */
    secret: string | null
    next: string
}

export type WebhookStatus = {
    mode: string
    /** Whether the server has a signing secret - never the value. */
    secretConfigured: boolean
    webhooks: {
        id: string
        url: string
        enabled: boolean
        events?: string[]
        recentDeliveries: { created_at?: string; event_type?: string; status?: string; http_status?: number; error?: string }[]
    }[]
}

export const getWebhookStatus = () =>
    apiClient.get<WebhookStatus>('/nestiz/webhook/status').then((r) => r.data)

export const registerWebhook = () =>
    apiClient.post<WebhookRegistration>('/nestiz/webhook/register', {}).then((r) => r.data)

// ---- rates ----------------------------------------------------------------

export type RateRange = {
    from: string
    to: string
    rateUSD: number
    minStay?: number | null
    /** Shut for these nights. The price still travels with it, so reopening
     *  restores what they were closed at rather than the standard rate. */
    closed?: boolean | null
    label?: string | null
}

export type RoomTypeRates = {
    roomTypeId: string
    label: string
    otaRateUSD: number | null
    otaMinStay: number | null
    maxGuests: number
    /** Guests covered by the base rate; above this, extraGuestFee applies. */
    guestsIncluded: number
    extraGuestFee: number
    /** Taken off per guest BELOW guestsIncluded. One figure, so the ladder steps evenly. */
    fewerGuestDiscount: number
    /** False while the meaning of fewer_guest_discount is unconfirmed with Nestiz. */
    fewerGuestDiscountEnabled: boolean
    rateRanges: RateRange[]
    /** What a per-guest platform would quote, so it can be read before sending. */
    ladder: { guests: number; price: number }[]
    /** How each connected platform prices parties - which is not Lemas's decision to make. */
    channels: {
        channel: string
        /** Nestiz's own lifecycle. Only 'connected' means guests can book it. */
        status: string | null
        /** per_room or per_person, as the platform's own option reports it. */
        pricing: string | null
        /** The biggest party the platform itself prices. Often not the same as maxGuests. */
        maxOccupancy: number | null
        /** Set when the platform reaches past maxGuests, so some parties are priced by it, not by us. */
        gap: string | null
    }[]
    calendarPushedThrough: string | null
}

export const getRoomTypeRates = (roomTypeId: string) =>
    apiClient.get<RoomTypeRates>(`/nestiz/room-types/${roomTypeId}/rates`).then((r) => r.data)

export const saveRoomTypeRates = (
    roomTypeId: string,
    body: {
        rateRanges: RateRange[]
        /** The standard rate. Saved in the same call as the dated ones so the two halves cannot disagree. */
        otaRateUSD?: number | null
        /** The only way to remove a base price: null and '' are ignored by the server. */
        clearBaseRate?: boolean
        otaMinStay?: number | null
        /** A listing attribute, not a calendar one: changing it re-syncs the listing. */
        maxGuestsOverride?: number | null
        guestsIncluded?: number | null
        extraGuestFee?: number | null
        fewerGuestDiscount?: number | null
        push?: boolean
    }
) => apiClient.put<{
    otaRateUSD: number | null
    otaMinStay: number | null
    rateRanges: RateRange[]
    guestsIncluded: number
    extraGuestFee: number
    ladder: { guests: number; price: number }[]
    maxGuests: number
    /** True when max guests changed, so the listing itself was re-sent. */
    listingSynced: boolean
    pushed: number
    outbox?: { succeeded: number; failed: number }
}>(`/nestiz/room-types/${roomTypeId}/rates`, body).then((r) => r.data)
