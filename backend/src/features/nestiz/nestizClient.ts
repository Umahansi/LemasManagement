// Typed client for the Nestiz white-label channel-manager API.
//
// Nestiz sits between Lemas and the OTAs (Booking.com, Airbnb, Expedia,
// Agoda, via Channex): Lemas pushes room types, rates and direct bookings up,
// and OTA reservations come back down. See the integration docs at
// https://nestiz.fr/editeurs/docs.
//
// Two rules this module exists to enforce:
//
//  1. NOTHING changes between sandbox and live except the key. A nz_test_ key
//     simulates everything and never reaches a real platform; a nz_live_ key
//     is the same code against the same URLs. So there is no "mode" switch
//     here and there must never be one - `ping()` reports which mode the key
//     turned out to be, and that is the only way the difference is visible.
//
//  2. An update is never silently dropped. The API's own guidance is to retry
//     429/502/503 with the same Idempotency-Key, so the key is minted once per
//     logical operation and reused across every attempt. Callers that must
//     survive a process restart (the outbox) mint their own key, store it, and
//     pass it in - which is why `idempotencyKey` is a caller-supplied option
//     rather than something this module hides.

import { randomUUID } from 'crypto';

export const NESTIZ_BASE_URL = 'https://nestiz.fr/api/v1';

/**
 * An error response from Nestiz, or a transport failure dressed as one.
 *
 * `code` is Nestiz's own machine-readable string ('not_available', 'no_rates',
 * 'idempotency_key_reused'...) and is what callers should branch on - the HTTP
 * status is not reliable on its own, because the API documents the same code
 * under different statuses in different places (platform_refused is 409, 422
 * and 502 depending on the platform).
 */
export class NestizError extends Error {
    constructor(
        readonly status: number,
        readonly code: string,
        message: string,
        readonly details: Record<string, unknown> | undefined,
        readonly requestId: string | undefined
    ) {
        super(message);
        this.name = 'NestizError';
    }

    /** Worth trying again with the same idempotency key. */
    get isRetryable(): boolean {
        if (this.status === 429 || this.status === 502 || this.status === 503) return true;
        // Documented as "retry later with the same key" - a concurrent call
        // with this key is still running.
        return this.code === 'request_in_progress';
    }

    /** The create already happened; `details.id` holds the existing object. */
    get isDuplicate(): boolean {
        return this.status === 409 && typeof this.details?.['id'] === 'string';
    }
}

export type NestizMode = 'test' | 'live';

export type NestizPing = { object: 'ping'; mode: NestizMode; account: string };

export type NestizCurrency = {
    object: 'currency';
    code: string;
    decimals: number;
    rate_bounds: { min: number; max: number };
};

export type NestizPropertyType = 'hotel' | 'guest_house' | 'hostel' | 'resort';

export type NestizPropertyInput = {
    name: string;
    type?: NestizPropertyType;
    external_id?: string;
    city?: string;
    country?: string;
    // Immutable once the property exists - a wrong value means deleting and
    // recreating it, taking its room types with it.
    currency?: string;
    timezone?: string;
    messaging?: boolean;
};

export type NestizProperty = NestizPropertyInput & { id: string; object: 'property' };

export type NestizListingInput = {
    name: string;
    external_id?: string;
    property_id?: string;
    city?: string;
    country?: string;
    // Immutable, like the property's. A room type inherits city/country/
    // currency/timezone from its property, and sending them on a listing that
    // has a property_id is a 422.
    currency?: string;
    timezone?: string;
    kind?: 'room' | 'dorm';
    /** Identical rooms of this type, 1-500. Must track the real Unit count. */
    units?: number;
    max_guests?: number;
    guests_included?: number | null;
    extra_guest_fee?: number;
    fewer_guest_discount?: number;
    linked_listing_ids?: string[];
};

export type NestizListing = NestizListingInput & { id: string; object: 'listing' };

/**
 * One night, or an inclusive `from`..`to` span. A field left out keeps
 * whatever value the night already had; `null` on a stay rule removes it.
 *
 * `rate` is in the LISTING's currency, which for Lemas is always USD - the
 * OTAs are priced in USD and the LKR rates in Unit.pricePerNight are internal
 * and never sent here.
 */
export type NestizCalendarRange = {
    date?: string;
    from?: string;
    to?: string;
    rate?: number;
    closed?: boolean;
    min_stay?: number | null;
    max_stay?: number | null;
    min_stay_through?: number | null;
    closed_to_arrival?: boolean;
    closed_to_departure?: boolean;
};

export type NestizCalendarNight = {
    date: string;
    rate?: number;
    closed?: boolean;
    min_stay?: number | null;
    max_stay?: number | null;
    min_stay_through?: number | null;
    closed_to_arrival?: boolean;
    closed_to_departure?: boolean;
    units?: number;
    booked?: number;
    available?: number;
};

export type NestizList<T> = { object: 'list'; data: T[]; has_more: boolean; next_cursor: string | null };

/** One platform's connection state for a listing. */
export type NestizChannelConnection = {
    object?: string;
    channel: string;
    /** authorizing | verifying | authorized | connected | failed | disconnected */
    status?: string;
    hotel_id?: string;
    option_id?: string;
    /** oauth platforms answer with this for the owner to visit. */
    authorization_url?: string;
    paused?: boolean;
    error?: string;
    last_error?: string;
    listing_id?: string;
};

/** A room or listing the platform offers, for mapping. */
export type NestizChannelOption = {
    object?: string;
    option_id?: string;
    id?: string;
    room_id?: string;
    room_title?: string;
    rate_id?: string;
    rate_title?: string;
    readonly?: boolean;
    /** per_room or per_person - decides how occupancy pricing has to be sent. */
    pricing?: string;
    occupancies?: number[];
    linked_rate_ids?: string[];
    linked_to?: string | null;
    currency?: string;
    title?: string;
};

/**
 * A rate plan on a listing. `standard` always exists and is the calendar
 * itself; everything else is created by us.
 *
 * A `derived` plan is the parent's rate with `adjustment` applied, rounded to
 * the cent, and inherits the parent's restrictions unless `inherit` says
 * otherwise. That is what makes it the right shape for "Booking.com pays $15
 * more a night": one object, no second calendar to keep in step.
 *
 * Verified against the sandbox on 2026-12-20: a derived plan at
 * `{type:'amount', value:15}` over a standard calendar of 280/300 read back
 * as 295/315, with `closed` carried through unchanged.
 */
export type NestizRatePlan = {
    object: 'rate_plan';
    id: string;
    listing_id?: string;
    name: string;
    kind: 'derived' | 'independent';
    parent_rate_plan_id?: string | null;
    adjustment?: { type: 'percent' | 'amount'; value: number } | null;
    inherit?: Record<string, boolean>;
    meal_type?: string;
};

export type NestizRatePlanInput = {
    name: string;
    kind?: 'derived' | 'independent';
    /** `standard` by default, and immutable once the plan exists. */
    parent_rate_plan_id?: string;
    adjustment?: { type: 'percent' | 'amount'; value: number };
    inherit?: Record<string, boolean>;
    meal_type?: string;
};

/** One of the platform's other rates, fed by one of our derived plans. */
export type NestizRateMapping = {
    object?: string;
    option_id: string;
    rate_plan_id: string;
    rate_title?: string;
    room_title?: string;
};

export type NestizPlatformInfo = {
    object?: string;
    channel: string;
    name?: string;
    category?: string;
    main?: boolean;
    /** property_id | oauth | account | listing_content */
    connection?: string;
    credentials?: { key: string; secret?: boolean }[];
    connectivity_provider?: string | null;
};

export type NestizWebhook = {
    object: 'webhook';
    id: string;
    url: string;
    events?: string[];
    enabled?: boolean;
    /** Returned ONCE, at creation. Not retrievable afterwards. */
    secret?: string;
};

export type NestizChecklistStep = { id: string; title: string; done: boolean; how?: string };

export type NestizChecklist = {
    object: 'checklist';
    mode: NestizMode;
    ready_for_live: boolean;
    done: number;
    total: number;
    steps: NestizChecklistStep[];
};

export type NestizPlatform = {
    object: 'platform';
    channel: string;
    name?: string;
    connectivity_provider?: string;
};

export type NestizClientOptions = {
    apiKey: string;
    baseUrl?: string;
    /** Injected in tests; defaults to global fetch. */
    fetchImpl?: typeof fetch;
    /** Total attempts per call, including the first. */
    maxAttempts?: number;
    /** Injected in tests so backoff costs no wall-clock time. */
    sleep?: (ms: number) => Promise<void>;
    logger?: (line: string) => void;
    timeoutMs?: number;
};

type RequestOptions = {
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    path: string;
    query?: Record<string, string | number | undefined>;
    body?: unknown;
    /**
     * Reused across retries of one logical operation. Supply it (and persist
     * it) when the operation must survive a restart; otherwise one is minted
     * per call. Only POSTs are keyed - the API stores idempotent replays for
     * POST only, and PUT /calendar is already idempotent by construction.
     */
    idempotencyKey?: string;
};

const RETRY_BASE_MS = 500;
const MAX_BACKOFF_MS = 30_000;

export class NestizClient {
    private readonly apiKey: string;
    private readonly baseUrl: string;
    private readonly fetchImpl: typeof fetch;
    private readonly maxAttempts: number;
    private readonly sleep: (ms: number) => Promise<void>;
    private readonly log: (line: string) => void;
    private readonly timeoutMs: number;

    constructor(options: NestizClientOptions) {
        if (!options.apiKey) {
            throw new Error('NestizClient needs an API key (NESTIZ_API_KEY)');
        }
        this.apiKey = options.apiKey;
        this.baseUrl = (options.baseUrl ?? NESTIZ_BASE_URL).replace(/\/+$/, '');
        this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
        this.maxAttempts = options.maxAttempts ?? 4;
        this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
        this.log = options.logger ?? ((line) => console.log(line));
        this.timeoutMs = options.timeoutMs ?? 20_000;
    }

    // ---- endpoints -------------------------------------------------------

    /** The only way to tell a sandbox key from a live one. */
    ping(): Promise<NestizPing> {
        return this.request<NestizPing>({ method: 'GET', path: '/ping' });
    }

    platforms(): Promise<NestizList<NestizPlatformInfo>> {
        return this.request({ method: 'GET', path: '/platforms' });
    }

    /** Rate bounds live here - a rate outside them is rejected by the calendar. */
    currencies(): Promise<NestizList<NestizCurrency>> {
        return this.request({ method: 'GET', path: '/currencies' });
    }

    /**
     * Creates a direct booking, which closes those nights on every connected
     * platform at once.
     *
     * Deliberately carries no price: Lemas prices direct bookings in LKR and
     * Nestiz listings are in USD, and there is no exchange rate anywhere in
     * Lemas to convert with. `amount` is optional, so the nights are closed
     * without inventing a figure.
     *
     * A 409 `not_available` means the nights were already sold - the caller
     * must surface that rather than retry.
     */
    createBooking(input: {
        listing_id: string;
        arrival: string;
        departure: string;
        adults?: number;
        children?: number;
        rooms?: number;
        guest_name?: string;
        notes?: string;
        /** Our own booking id. Comes back as ota_reservation_code. */
        reference?: string;
    }, idempotencyKey?: string): Promise<Record<string, any>> {
        return this.request({
            method: 'POST', path: '/bookings', body: input,
            ...(idempotencyKey ? { idempotencyKey } : {}),
        });
    }

    /** Changes only the fields sent. Platform bookings are refused (409 not_direct). */
    patchBooking(id: string, input: Record<string, unknown>): Promise<Record<string, any>> {
        return this.request({ method: 'PATCH', path: `/bookings/${encodeURIComponent(id)}`, body: input });
    }

    /** Releases the nights. Only valid for bookings we created. */
    cancelBooking(id: string, idempotencyKey?: string): Promise<Record<string, any>> {
        return this.request({
            method: 'POST', path: `/bookings/${encodeURIComponent(id)}/cancel`, body: {},
            ...(idempotencyKey ? { idempotencyKey } : {}),
        });
    }

    getBooking(id: string): Promise<Record<string, any>> {
        return this.request({ method: 'GET', path: `/bookings/${encodeURIComponent(id)}` });
    }

    /**
     * Bookings in the order of their last change, so a modification or a
     * cancellation brings a booking back to the front. `cursor` marks the last
     * row read; pass it back exactly as received.
     *
     * Note that next_cursor comes back null on an empty page, despite the docs
     * saying it never does - see advanceCursor in nestizRules.ts.
     */
    listBookings(query: {
        cursor?: string | undefined;
        limit?: number | undefined;
        listing_id?: string | undefined;
        property_id?: string | undefined;
        status?: 'confirmed' | 'cancelled' | undefined;
        updated_since?: string | undefined;
    } = {}): Promise<NestizList<Record<string, unknown>>> {
        return this.request({ method: 'GET', path: '/bookings', query });
    }

    /** Registers a webhook endpoint. The whsec_ secret is returned ONCE. */
    createWebhook(url: string, events?: string[]): Promise<NestizWebhook> {
        return this.request({
            method: 'POST', path: '/webhooks',
            body: { url, ...(events ? { events } : {}) },
        });
    }

    listWebhooks(): Promise<NestizList<NestizWebhook>> {
        return this.request({ method: 'GET', path: '/webhooks' });
    }

    deleteWebhook(id: string): Promise<unknown> {
        return this.request({ method: 'DELETE', path: `/webhooks/${encodeURIComponent(id)}` });
    }

    testWebhook(id: string): Promise<unknown> {
        return this.request({ method: 'POST', path: `/webhooks/${encodeURIComponent(id)}/test` });
    }

    webhookDeliveries(id: string): Promise<NestizList<Record<string, unknown>>> {
        return this.request({ method: 'GET', path: `/webhooks/${encodeURIComponent(id)}/deliveries` });
    }

    // ---- channel connection ---------------------------------------------

    /**
     * Starts connecting a platform. The body shape depends on how that
     * platform authenticates, which GET /platforms reports as `connection`:
     *
     *   property_id    booking, expedia, agoda, trip... - needs hotel_id, the
     *                  property's own id on that platform, plus `credentials`
     *                  for the few that ask for them.
     *   oauth          airbnb - needs return_url, and answers with an
     *                  authorization_url for the owner to visit.
     *   account        vrbo - username and password.
     *   listing_content google.
     *
     * For the Channex-backed platforms the owner must first accept the
     * connectivity provider in that platform's own extranet; its name is in
     * `connectivity_provider`.
     */
    connectChannel(listingId: string, body: {
        channel: string;
        hotel_id?: string;
        credentials?: Record<string, string>;
        return_url?: string;
        new_account?: boolean;
        same_account_as?: string;
        username?: string;
        password?: string;
    }, idempotencyKey?: string): Promise<NestizChannelConnection> {
        return this.request({
            method: 'POST', path: `/listings/${encodeURIComponent(listingId)}/channels`, body,
            ...(idempotencyKey ? { idempotencyKey } : {}),
        });
    }

    listChannels(listingId: string): Promise<NestizList<NestizChannelConnection>> {
        return this.request({ method: 'GET', path: `/listings/${encodeURIComponent(listingId)}/channels` });
    }

    getChannel(listingId: string, channel: string): Promise<NestizChannelConnection> {
        return this.request({ method: 'GET', path: `/listings/${encodeURIComponent(listingId)}/channels/${encodeURIComponent(channel)}` });
    }

    /** The rooms or listings the platform offers for mapping. */
    channelOptions(listingId: string, channel: string): Promise<NestizList<NestizChannelOption>> {
        return this.request({ method: 'GET', path: `/listings/${encodeURIComponent(listingId)}/channels/${encodeURIComponent(channel)}/options` });
    }

    /** Maps the chosen option and goes live. Fails with 409 no_rates if the calendar has no prices. */
    activateChannel(listingId: string, channel: string, body: { option_id: string; import_calendar?: boolean }, idempotencyKey?: string): Promise<NestizChannelConnection> {
        return this.request({
            method: 'POST', path: `/listings/${encodeURIComponent(listingId)}/channels/${encodeURIComponent(channel)}/activate`, body,
            ...(idempotencyKey ? { idempotencyKey } : {}),
        });
    }

    /** Stops pushing without losing the mapping. The documented first move when a platform shows nothing for sale. */
    pauseChannel(listingId: string, channel: string): Promise<NestizChannelConnection> {
        return this.request({ method: 'POST', path: `/listings/${encodeURIComponent(listingId)}/channels/${encodeURIComponent(channel)}/pause`, body: {} });
    }

    /** Resumes, which resends the whole calendar. */
    resumeChannel(listingId: string, channel: string): Promise<NestizChannelConnection> {
        return this.request({ method: 'POST', path: `/listings/${encodeURIComponent(listingId)}/channels/${encodeURIComponent(channel)}/resume`, body: {} });
    }

    /** Resends the full calendar after fixing a rejected update. Once a minute. */
    resyncChannel(listingId: string, channel: string): Promise<unknown> {
        return this.request({ method: 'POST', path: `/listings/${encodeURIComponent(listingId)}/channels/${encodeURIComponent(channel)}/resync`, body: {} });
    }

    /** Asks the platform for its future bookings again. Once a minute. */
    importChannelBookings(listingId: string, channel: string): Promise<unknown> {
        return this.request({ method: 'POST', path: `/listings/${encodeURIComponent(listingId)}/channels/${encodeURIComponent(channel)}/import_bookings`, body: {} });
    }

    // ---- rate plans ------------------------------------------------------
    //
    // Nestiz carries a whole rate-plan tree per listing, which this
    // integration did not use until per-platform pricing needed it. Checked
    // against https://nestiz.fr/api/v1/openapi.json on 2026-12-20; the
    // request bodies below are `additionalProperties: false` there, so an
    // extra field is a 422 rather than something quietly ignored.

    /** Every plan of the listing, `standard` first. */
    listRatePlans(listingId: string): Promise<NestizList<NestizRatePlan>> {
        return this.request({ method: 'GET', path: `/listings/${encodeURIComponent(listingId)}/rate_plans` });
    }

    createRatePlan(listingId: string, body: NestizRatePlanInput, idempotencyKey?: string): Promise<NestizRatePlan> {
        return this.request({
            method: 'POST', path: `/listings/${encodeURIComponent(listingId)}/rate_plans`, body,
            ...(idempotencyKey ? { idempotencyKey } : {}),
        });
    }

    /** `parent_rate_plan_id` cannot be changed here - only the rest. */
    updateRatePlan(listingId: string, plan: string, body: Omit<NestizRatePlanInput, 'parent_rate_plan_id' | 'kind'>): Promise<NestizRatePlan> {
        return this.request({
            method: 'PATCH',
            path: `/listings/${encodeURIComponent(listingId)}/rate_plans/${encodeURIComponent(plan)}`,
            body,
        });
    }

    /** Refused while a platform is fed by it, which is the documented behaviour. */
    deleteRatePlan(listingId: string, plan: string): Promise<unknown> {
        return this.request({
            method: 'DELETE',
            path: `/listings/${encodeURIComponent(listingId)}/rate_plans/${encodeURIComponent(plan)}`,
        });
    }

    /**
     * What the platforms mapped to this plan actually receive.
     *
     * The authority for any preview: rather than reimplement Nestiz's
     * arithmetic and hope it agrees, read the figures back from the plan
     * itself. Safe to call before activation - a plan with no platform
     * mapped to it is just arithmetic sitting in Nestiz.
     */
    ratePlanCalendar(listingId: string, plan: string, from?: string, to?: string): Promise<NestizList<NestizCalendarNight>> {
        return this.request({
            method: 'GET',
            path: `/listings/${encodeURIComponent(listingId)}/rate_plans/${encodeURIComponent(plan)}/calendar`,
            query: { from, to },
        });
    }

    /**
     * Which plan feeds this platform's MAIN rate.
     *
     * Verified against the sandbox on 2026-12-20: returns 200 while the
     * channel is merely `authorized` (`external_id: null`), so the price a
     * platform will be given can be chosen before anything goes live. The
     * docs add that switching it after activation "does not cut the listing
     * off: only prices change".
     */
    setChannelRatePlan(listingId: string, channel: string, ratePlanId: string): Promise<NestizChannelConnection> {
        return this.request({
            method: 'PUT',
            path: `/listings/${encodeURIComponent(listingId)}/channels/${encodeURIComponent(channel)}/rate_plan`,
            body: { rate_plan_id: ratePlanId },
        });
    }

    /** The platform's OTHER rates, each fed by one of our derived plans. */
    listRateMappings(listingId: string, channel: string): Promise<NestizList<NestizRateMapping>> {
        return this.request({
            method: 'GET',
            path: `/listings/${encodeURIComponent(listingId)}/channels/${encodeURIComponent(channel)}/rate_mappings`,
        });
    }

    /** 409 when that plan is already mapped on this platform. */
    mapRatePlan(listingId: string, channel: string, optionId: string, ratePlanId: string, idempotencyKey?: string): Promise<NestizRateMapping> {
        return this.request({
            method: 'POST',
            path: `/listings/${encodeURIComponent(listingId)}/channels/${encodeURIComponent(channel)}/rate_mappings`,
            body: { option_id: optionId, rate_plan_id: ratePlanId },
            ...(idempotencyKey ? { idempotencyKey } : {}),
        });
    }

    /**
     * Named in the prose docs but absent from the OpenAPI paths, so it is
     * typed as unknown and callers must cope with a 404.
     */
    unmapRatePlan(listingId: string, channel: string, plan: string): Promise<unknown> {
        return this.request({
            method: 'DELETE',
            path: `/listings/${encodeURIComponent(listingId)}/channels/${encodeURIComponent(channel)}/rate_mappings/${encodeURIComponent(plan)}`,
        });
    }

    /** Removes the connection and its mapping. */
    disconnectChannel(listingId: string, channel: string): Promise<unknown> {
        return this.request({ method: 'DELETE', path: `/listings/${encodeURIComponent(listingId)}/channels/${encodeURIComponent(channel)}` });
    }

    /** Integration readiness, as Nestiz scores it. Shown on the status endpoint. */
    checklist(): Promise<NestizChecklist> {
        return this.request({ method: 'GET', path: '/checklist' });
    }

    /**
     * Finding what we already created, by our own id. The safer half of
     * duplicate recovery: a 409 is documented to carry the existing id for
     * listings but not for properties, so a lookup is what makes the recovery
     * path work for both.
     */
    listProperties(query: {
        external_id?: string | undefined;
        limit?: number | undefined;
        cursor?: string | undefined;
    } = {}): Promise<NestizList<NestizProperty>> {
        return this.request({ method: 'GET', path: '/properties', query });
    }

    createProperty(input: NestizPropertyInput, idempotencyKey?: string): Promise<NestizProperty> {
        return this.request({
            method: 'POST', path: '/properties', body: input,
            ...(idempotencyKey ? { idempotencyKey } : {}),
        });
    }

    getProperty(id: string): Promise<NestizProperty> {
        return this.request({ method: 'GET', path: `/properties/${encodeURIComponent(id)}` });
    }

    updateProperty(id: string, input: Partial<NestizPropertyInput>): Promise<NestizProperty> {
        return this.request({ method: 'PATCH', path: `/properties/${encodeURIComponent(id)}`, body: input });
    }

    createListing(input: NestizListingInput, idempotencyKey?: string): Promise<NestizListing> {
        return this.request({
            method: 'POST', path: '/listings', body: input,
            ...(idempotencyKey ? { idempotencyKey } : {}),
        });
    }

    getListing(id: string): Promise<NestizListing> {
        return this.request({ method: 'GET', path: `/listings/${encodeURIComponent(id)}` });
    }

    updateListing(id: string, input: Partial<NestizListingInput>): Promise<NestizListing> {
        return this.request({ method: 'PATCH', path: `/listings/${encodeURIComponent(id)}`, body: input });
    }

    // Query values are allowed to be explicitly undefined, not merely absent:
    // callers pass a cursor straight through from the previous page, and the
    // first page genuinely has none. buildUrl drops them.
    listListings(query: {
        property_id?: string | undefined;
        external_id?: string | undefined;
        limit?: number | undefined;
        cursor?: string | undefined;
    } = {}): Promise<NestizList<NestizListing>> {
        return this.request({ method: 'GET', path: '/listings', query });
    }

    /**
     * All-or-nothing: one bad value saves none of them, and the 422's
     * `details.index` says which range was at fault. Up to 730 nights and 500
     * ranges per call.
     */
    putCalendar(listingId: string, ranges: NestizCalendarRange[]): Promise<{ object: string }> {
        return this.request({
            method: 'PUT',
            path: `/listings/${encodeURIComponent(listingId)}/calendar`,
            body: { ranges },
        });
    }

    getCalendar(listingId: string, from?: string, to?: string): Promise<NestizList<NestizCalendarNight>> {
        return this.request({
            method: 'GET',
            path: `/listings/${encodeURIComponent(listingId)}/calendar`,
            query: { from, to },
        });
    }

    // ---- transport -------------------------------------------------------

    /**
     * One logical call: builds the request, retries the retryable failures,
     * and turns everything else into a NestizError.
     *
     * The idempotency key is minted BEFORE the loop so every attempt carries
     * the same one. That is what makes a retry safe: a POST that actually
     * succeeded before the connection dropped replays the stored response
     * instead of creating a second booking.
     */
    private async request<T>(options: RequestOptions): Promise<T> {
        const url = this.buildUrl(options.path, options.query);
        const headers: Record<string, string> = {
            Authorization: `Bearer ${this.apiKey}`,
            Accept: 'application/json',
        };
        if (options.body !== undefined) headers['Content-Type'] = 'application/json';
        if (options.method === 'POST') {
            headers['Idempotency-Key'] = options.idempotencyKey ?? randomUUID();
        }

        let lastError: NestizError | undefined;
        for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
            try {
                return await this.attempt<T>(url, options, headers);
            } catch (error) {
                if (!(error instanceof NestizError) || !error.isRetryable) throw error;
                lastError = error;
                if (attempt === this.maxAttempts) break;
                const waitMs = this.backoffMs(attempt, error);
                this.log(`[nestiz] ${options.method} ${options.path} -> ${error.status} ${error.code}; retry ${attempt + 1}/${this.maxAttempts} in ${waitMs}ms`);
                await this.sleep(waitMs);
            }
        }
        throw lastError;
    }

    private async attempt<T>(url: string, options: RequestOptions, headers: Record<string, string>): Promise<T> {
        let response: Response;
        try {
            response = await this.fetchImpl(url, {
                method: options.method,
                headers,
                ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
                signal: AbortSignal.timeout(this.timeoutMs),
            });
        } catch (cause) {
            // A transport failure is indistinguishable from a 503 from here,
            // and must be retried the same way - the request may well have
            // been received, which is exactly what the idempotency key covers.
            throw new NestizError(503, 'unavailable', `Could not reach Nestiz: ${(cause as Error)?.message ?? cause}`, undefined, undefined);
        }

        // Logged for every response, success or not: it is the only handle
        // Nestiz support can act on.
        const requestId = response.headers.get('Nestiz-Request-Id') ?? undefined;
        const replayed = response.headers.get('Idempotent-Replayed') === 'true';
        this.log(`[nestiz] ${options.method} ${options.path} -> ${response.status}`
            + ` request_id=${requestId ?? '-'}${replayed ? ' (idempotent replay)' : ''}`);

        const text = await response.text();
        let payload: any;
        try {
            payload = text ? JSON.parse(text) : undefined;
        } catch {
            payload = undefined;
        }

        if (!response.ok) {
            const error = payload?.error ?? {};
            throw new NestizError(
                response.status,
                typeof error.code === 'string' ? error.code : `http_${response.status}`,
                typeof error.message === 'string' ? error.message : `Nestiz returned ${response.status}`,
                typeof error.details === 'object' && error.details !== null ? error.details : undefined,
                requestId ?? (typeof payload?.request_id === 'string' ? payload.request_id : undefined)
            );
        }

        return payload as T;
    }

    private buildUrl(path: string, query?: Record<string, string | number | undefined>): string {
        const url = new URL(`${this.baseUrl}${path}`);
        for (const [key, value] of Object.entries(query ?? {})) {
            if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
        }
        return url.toString();
    }

    /**
     * Exponential backoff with full jitter, except on 429 where Nestiz tells
     * us exactly how long to wait. The jitter matters because the outbox can
     * drain several queued pushes at once: without it they would all retry on
     * the same beat and keep tripping the 120-calls-per-minute limit together.
     */
    private backoffMs(attempt: number, error: NestizError): number {
        const retryAfter = Number(error.details?.['retry_after']);
        if (error.status === 429 && Number.isFinite(retryAfter) && retryAfter > 0) {
            return Math.min(retryAfter * 1000, MAX_BACKOFF_MS);
        }
        const ceiling = Math.min(RETRY_BASE_MS * 2 ** (attempt - 1), MAX_BACKOFF_MS);
        return Math.round(ceiling / 2 + Math.random() * (ceiling / 2));
    }
}

/**
 * The client built from the environment. Throws if the key is missing rather
 * than returning a client that fails on first use.
 */
export function nestizClientFromEnv(overrides: Partial<NestizClientOptions> = {}): NestizClient {
    const apiKey = process.env.NESTIZ_API_KEY;
    if (!apiKey) {
        throw new Error('NESTIZ_API_KEY is not set - add it to backend/.env (see .env.example)');
    }
    return new NestizClient({ apiKey, ...overrides });
}
