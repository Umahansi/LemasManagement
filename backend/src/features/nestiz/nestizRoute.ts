import { Router, type Request, type Response } from 'express';
import mongoose from 'mongoose';
import NestizRoomType from './NestizRoomType';
import Property from '../properties/property';
import { NestizError, nestizClientFromEnv } from './nestizClient';
import {
    NestizSyncError, SEND_FEWER_GUEST_DISCOUNT, enqueueCalendarPush, extendCalendarWindows,
    getNestizStatus, reconcileUnitCounts, syncPropertyToNestiz, validateRateUSD,
} from './nestizSync';
import { runNestizOutbox } from './nestizOutboxWorker';
import { pollNestizBookings } from './nestizPoller';
import { backfillProperty } from './nestizOutbound';
import { effectiveRateUSD, occupancyLadder, validateOverride } from './nestizRateCalendar';
import { planBaseRateWrite } from './nestizRules';
import {
    occupancyGap, optionIdOf, optionMismatch, planOccupancy, preflight, recordChannelState,
    resolveWebhookBase,
} from './nestizChannels';
import { authenticate, requireAdmin } from '../auth/auth';

const router = Router();

/**
 * The external-pinger route is mounted BEFORE the auth middleware, because the
 * pinger has no user session - the shared secret is what protects it, exactly
 * as it does for the existing iCal sync tick. Everything below it is admin-only.
 */
const tickHandler = async (req: Request, res: Response) => {
    const expectedSecret = process.env.ICAL_SYNC_SECRET;
    const provided = req.query.secret ?? req.get('X-Sync-Secret');
    if (!expectedSecret || provided !== expectedSecret) {
        res.status(401).json({ message: 'Invalid sync secret' });
        return;
    }
    try {
        // With no property switched on there is nothing to poll for and
        // nothing to push, so the tick must not reach Nestiz at all. This is
        // what makes deploying the integration a genuine no-op until someone
        // enables a property deliberately.
        if (await Property.countDocuments({ nestizEnabled: true }) === 0) {
            res.json({ skipped: 'no property has nestizEnabled set' });
            return;
        }

        const client = nestizClientFromEnv();
        // Extend first, then drain: a window extended this tick goes out in
        // the same tick rather than waiting for the next one.
        // Inbound first: a booking that arrived while the process was asleep
        // should be in Lemas before anything recalculates availability from it.
        const polled = await pollNestizBookings(client);
        const extended = await extendCalendarWindows();
        const reconciled = await reconcileUnitCounts();
        const outbox = await runNestizOutbox(client);
        res.json({ polled, extended: extended.length, reconciled, outbox });
    } catch (error) {
        res.status(500).json({ message: (error as Error).message });
    }
};

// Both verbs on purpose. The external pinger that already drives
// GET /api/properties/sync-ical can only issue GETs, and needing a POST here
// would mean running a second kind of scheduler for no reason.
router.get('/tick', tickHandler);
router.post('/tick', tickHandler);

router.use(authenticate, requireAdmin);

/** Maps a thrown error onto a status code. */
function fail(error: unknown, res: Response): void {
    if (error instanceof NestizSyncError) {
        // A configuration problem the admin can fix, not a server fault.
        res.status(400).json({ message: error.message });
        return;
    }
    if (error instanceof NestizError) {
        res.status(502).json({
            message: error.message,
            code: error.code,
            ...(error.details ? { details: error.details } : {}),
            ...(error.requestId ? { requestId: error.requestId } : {}),
        });
        return;
    }
    console.error('[nestiz] route failed:', error);
    res.status(500).json({ message: (error as Error)?.message ?? 'Unexpected error' });
}

/**
 * @swagger
 * /api/nestiz/properties/{id}/sync:
 *  post:
 *    summary: Create or update this property and one Nestiz listing per room type. Idempotent - safe to run repeatedly, and the way a half-finished create is repaired.
 */
router.post('/properties/:id/sync', async (req: Request, res: Response) => {
    try {
        const result = await syncPropertyToNestiz(nestizClientFromEnv(), String(req.params.id));
        res.json(result);
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/room-types/{id}/rate:
 *  put:
 *    summary: Set the explicit USD rate (and optional minimum stay) sent to the OTAs. Never derived from Unit.pricePerNight, which is LKR and internal.
 *    description: Stores the values; it does not send them. The rate reaches Nestiz on the next push-calendar, and maxGuestsOverride on the next sync - it is a listing attribute, not a calendar one. The frontend panel runs both, so the distinction only matters when calling the API directly.
 */
router.put('/room-types/:id/rate', async (req: Request, res: Response) => {
    try {
        const { otaRateUSD, otaMinStay, maxGuestsOverride } = req.body ?? {};
        if (!mongoose.Types.ObjectId.isValid(String(req.params.id))) {
            res.status(404).json({ message: 'Room type not found' });
            return;
        }

        const rate = Number(otaRateUSD);
        // Checked against Nestiz's published bounds now rather than when the
        // calendar push fails: the push is all-or-nothing, so one bad rate
        // would reject a whole year, hours later, from a background job.
        await validateRateUSD(nestizClientFromEnv(), rate);

        const update: Record<string, unknown> = { otaRateUSD: rate };
        const unset: Record<string, string> = {};

        if (otaMinStay === null || otaMinStay === '' || otaMinStay === undefined) {
            unset.otaMinStay = '';
        } else {
            const minStay = Number(otaMinStay);
            if (!Number.isInteger(minStay) || minStay < 1 || minStay > 90) {
                res.status(400).json({ message: 'otaMinStay must be a whole number of nights between 1 and 90' });
                return;
            }
            update.otaMinStay = minStay;
        }

        if (maxGuestsOverride !== undefined) {
            if (maxGuestsOverride === null || maxGuestsOverride === '') {
                unset.maxGuestsOverride = '';
            } else {
                const maxGuests = Number(maxGuestsOverride);
                if (!Number.isInteger(maxGuests) || maxGuests < 1 || maxGuests > 30) {
                    res.status(400).json({ message: 'maxGuestsOverride must be a whole number between 1 and 30' });
                    return;
                }
                update.maxGuestsOverride = maxGuests;
            }
        }

        const roomType = await NestizRoomType.findByIdAndUpdate(
            req.params.id,
            { $set: update, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
            { new: true }
        );
        if (!roomType) {
            res.status(404).json({ message: 'Room type not found' });
            return;
        }
        res.json(roomType);
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/properties/{id}/push-calendar:
 *  post:
 *    summary: Queue a calendar push for every priced room type - flat USD rate, open for sale, today to today+365. Pass full=true to rewrite the whole window instead of only the new nights.
 */
router.post('/properties/:id/push-calendar', async (req: Request, res: Response) => {
    try {
        const full = req.body?.full === true || req.query.full === 'true';
        const plans = await enqueueCalendarPush(String(req.params.id), { full });
        if (plans.length === 0) {
            res.json({ queued: 0, plans: [], message: 'Nothing to push - the window is already covered.' });
            return;
        }
        // Drained immediately so the admin sees the result rather than a
        // promise; the queue is still what guarantees delivery if this fails.
        const outbox = await runNestizOutbox(nestizClientFromEnv());
        res.json({ queued: plans.length, plans, outbox });
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/properties/{id}/status:
 *  get:
 *    summary: Mapping, mode, ids, unit drift, outbox health and Nestiz's own integration checklist.
 */
router.get('/properties/:id/status', async (req: Request, res: Response) => {
    try {
        res.json(await getNestizStatus(nestizClientFromEnv(), String(req.params.id)));
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/properties/{id}/reconcile-units:
 *  post:
 *    summary: Re-count active units per room type and queue a listing update where the count has drifted.
 */
router.post('/properties/:id/reconcile-units', async (req: Request, res: Response) => {
    try {
        const changes = await reconcileUnitCounts(String(req.params.id));
        const outbox = changes.length ? await runNestizOutbox(nestizClientFromEnv()) : undefined;
        res.json({ changes, ...(outbox ? { outbox } : {}) });
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/properties/{id}/backfill:
 *  post:
 *    summary: Send every current and future qualifying booking of this property to Nestiz. Idempotent - a booking that already has a nestizBookingId is skipped, so a second run sends nothing.
 *    description: MUST be run before a platform is activated at go-live. Activating first opens the whole calendar for sale with none of Lemas's existing reservations known to Nestiz, and the first hours would sell rooms that are already occupied. See docs/nestiz-go-live.md.
 */
router.post('/properties/:id/backfill', async (req: Request, res: Response) => {
    try {
        const client = nestizClientFromEnv();
        const mode = (await client.ping()).mode;
        const result = await backfillProperty(String(req.params.id), mode);
        // Drained straight away so the admin sees what Nestiz actually
        // accepted rather than a count of things queued.
        const outbox = result.queued > 0 ? await runNestizOutbox(client) : undefined;
        res.json({ ...result, ...(outbox ? { outbox } : {}) });
    } catch (error) { fail(error, res); }
});

/** Loads a room type, or answers 404. Used by every channel route below. */
async function roomTypeOr404(id: string, res: Response) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
        res.status(404).json({ message: 'Room type not found' });
        return undefined;
    }
    const roomType = await NestizRoomType.findById(id);
    if (!roomType) {
        res.status(404).json({ message: 'Room type not found' });
        return undefined;
    }
    if (!roomType.nestizListingId) {
        res.status(400).json({ message: 'This room type has no Nestiz listing yet - run Send to Nestiz first' });
        return undefined;
    }
    return roomType;
}

/**
 * @swagger
 * /api/nestiz/platforms:
 *  get:
 *    summary: Platforms that can be connected, with how each one authenticates (property_id, oauth, account) and any credentials it asks for.
 */
router.get('/platforms', async (_req: Request, res: Response) => {
    try {
        const platforms = await nestizClientFromEnv().platforms();
        // The long tail is booking engines and bedbanks that are not relevant
        // here; `main` marks the ones an owner would recognise.
        res.json({
            main: (platforms.data ?? []).filter((p) => p.main),
            all: platforms.data ?? [],
        });
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/room-types/{id}/preflight:
 *  get:
 *    summary: The five conditions for activating a platform on this room type - mode, rate, calendar depth, backfill, webhook - and which are missing.
 */
router.get('/room-types/:id/preflight', async (req: Request, res: Response) => {
    try {
        const client = nestizClientFromEnv();
        const mode = (await client.ping()).mode;
        res.json(await preflight(client, String(req.params.id), mode));
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/room-types/{id}/channels:
 *  get:
 *    summary: This room type's platform connections, as Nestiz reports them.
 *  post:
 *    summary: Start connecting a platform. Booking.com/Expedia/Agoda need hotelId (the property's id on that platform); Airbnb needs returnUrl and answers with an authorization_url for the owner to visit.
 */
router.get('/room-types/:id/channels', async (req: Request, res: Response) => {
    try {
        const roomType = await roomTypeOr404(String(req.params.id), res);
        if (!roomType) return;
        res.json(await nestizClientFromEnv().listChannels(roomType.nestizListingId!));
    } catch (error) { fail(error, res); }
});

router.post('/room-types/:id/channels', async (req: Request, res: Response) => {
    try {
        const roomType = await roomTypeOr404(String(req.params.id), res);
        if (!roomType) return;
        const { channel, hotelId, credentials, returnUrl, newAccount, sameAccountAs } = req.body ?? {};
        if (!channel || typeof channel !== 'string') {
            res.status(400).json({ message: 'channel is required' });
            return;
        }

        const client = nestizClientFromEnv();
        const platforms = await client.platforms();
        const platform = (platforms.data ?? []).find((p) => p.channel === channel);
        if (!platform) {
            res.status(400).json({ message: 'Nestiz does not list a platform called "' + channel + '"' });
            return;
        }

        // Each connection style needs different things, and asking for the
        // wrong one produces a 422 that reads like a bug in Lemas.
        const body: Record<string, unknown> = { channel };
        const label = platform.name ?? channel;

        if (platform.connection === 'property_id') {
            if (!hotelId) {
                res.status(400).json({
                    message: label + " needs the property's id on that platform (hotel_id)."
                        + (platform.connectivity_provider
                            ? ' The owner must also have accepted ' + platform.connectivity_provider
                              + ' as the connectivity provider in the ' + label + ' extranet first.'
                            : ''),
                });
                return;
            }
            body.hotel_id = String(hotelId);
            const required = (platform.credentials ?? []).map((c) => c.key);
            if (required.length > 0) {
                const given: Record<string, string> = credentials && typeof credentials === 'object' ? credentials : {};
                const missing = required.filter((k) => !given[k]);
                if (missing.length) {
                    res.status(400).json({ message: label + ' also needs: ' + missing.join(', ') });
                    return;
                }
                body.credentials = given;
            }
        } else if (platform.connection === 'oauth') {
            // The owner approves this on the platform itself, so we need
            // somewhere to send them back to.
            if (!returnUrl) {
                res.status(400).json({ message: label + ' needs a returnUrl to come back to after the owner approves the connection.' });
                return;
            }
            body.return_url = String(returnUrl);
            if (newAccount === true) body.new_account = true;
            if (sameAccountAs) body.same_account_as = String(sameAccountAs);
        } else if (platform.connection === 'account') {
            // Passed straight through and never stored in Lemas - the admin
            // enters them each time.
            const { username, password } = req.body ?? {};
            if (!username || !password) {
                res.status(400).json({ message: label + ' needs the account username and password.' });
                return;
            }
            body.username = String(username);
            body.password = String(password);
        }

        const connection = await client.connectChannel(roomType.nestizListingId!, body as any);
        await recordChannelState(roomType._id, channel, {
            ...(connection.status ? { status: connection.status } : {}),
            ...(hotelId ? { hotelId: String(hotelId) } : {}),
        });
        res.json(connection);
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/room-types/{id}/channels/{channel}/options:
 *  get:
 *    summary: The rooms and rates the platform offers - each with how it prices (per_room or per_person), its occupancies, whether it is read-only, and exactly what Lemas would send if it were chosen.
 */
router.get('/room-types/:id/channels/:channel/options', async (req: Request, res: Response) => {
    try {
        const roomType = await roomTypeOr404(String(req.params.id), res);
        if (!roomType) return;
        const client = nestizClientFromEnv();
        const options = await client.channelOptions(roomType.nestizListingId!, String(req.params.channel));

        const maxGuests = roomType.maxGuestsOverride ?? 2;
        // The price this room type really charges, which may live on its
        // dates rather than on otaRateUSD. Passing `?? 0` here is what made
        // the room list quote "$0 per night" for a room selling at $280.
        const priced = effectiveRateUSD(roomType);

        // What Nestiz actually holds, so a mismatch is visible before
        // Activate is pressed rather than as a 422 afterwards.
        const live = await client.getListing(roomType.nestizListingId!).catch(() => undefined);

        res.json({
            roomType: {
                id: String(roomType._id), label: roomType.unitTypeLabel, maxGuests,
                otaRateUSD: roomType.otaRateUSD ?? null,
                effectiveRateUSD: priced.rate,
                rateSource: priced.source,
                /** False blocks Activate: a listing with no price sells nothing. */
                priced: priced.rate !== null,
                liveMaxGuests: live?.max_guests ?? null,
                liveUnits: live?.units ?? null,
                maxGuestsMatches: live ? live.max_guests === maxGuests : null,
            },
            options: (options.data ?? []).map((option) => ({
                ...option,
                optionId: optionIdOf(option),
                // Computed per option so the admin sees, before choosing, what
                // each mapping would mean for the price guests are quoted.
                plan: planOccupancy(option, maxGuests, priced.rate),
                // Mapping the wrong room is silent and expensive - it sells
                // the wrong beds at the wrong price - so the two things that
                // can be compared are compared here rather than left to the
                // eye of whoever is reading a list of similar names.
                mismatch: optionMismatch(option, roomType.unitTypeLabel, maxGuests),
            })),
        });
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/room-types/{id}/channels/{channel}/activate:
 *  post:
 *    summary: Map the chosen option and go live. Refuses unless every preflight check passes, because activating opens the whole calendar for sale.
 */
router.post('/room-types/:id/channels/:channel/activate', async (req: Request, res: Response) => {
    try {
        const roomType = await roomTypeOr404(String(req.params.id), res);
        if (!roomType) return;
        const channel = String(req.params.channel);
        const { optionId, importCalendar, guestsIncluded, extraGuestFee, force } = req.body ?? {};
        if (!optionId) {
            res.status(400).json({ message: 'optionId is required - choose one of the platform options first' });
            return;
        }

        const client = nestizClientFromEnv();
        const mode = (await client.ping()).mode;

        // The gate. `force` exists so an operator who understands the
        // consequence is not locked out by a check that is wrong about their
        // situation - but it has to be asked for explicitly.
        const checks = await preflight(client, String(roomType._id), mode);
        if (!checks.ready && force !== true) {
            res.status(409).json({
                message: 'Not ready to activate yet - fix these first, or pass force: true if you are certain.',
                preflight: checks,
            });
            return;
        }

        // Re-read the chosen option so the occupancy decision rests on what
        // the platform says now, not on what the browser was shown earlier.
        const options = await client.channelOptions(roomType.nestizListingId!, channel);
        const chosen = (options.data ?? []).find((o) => optionIdOf(o) === String(optionId));
        if (!chosen) {
            res.status(400).json({ message: 'The platform no longer offers option "' + optionId + '" - reload the options and choose again' });
            return;
        }
        if (chosen.readonly) {
            res.status(400).json({ message: 'That option is read-only on the platform and cannot be mapped' });
            return;
        }

        // Belt and braces with the preflight check above: `force` can skip
        // preflight, but nothing should ever activate a listing with no
        // price. The platform would open the whole calendar and sell at
        // whatever it decided zero meant.
        const maxGuests = roomType.maxGuestsOverride ?? 2;
        const priced = effectiveRateUSD(roomType);
        if (priced.rate === null) {
            res.status(400).json({
                message: `${roomType.unitTypeLabel} has no price - set a base price, or a price on some dates, `
                    + `before activating. Nestiz refuses activation without rates (409 no_rates), and a listing `
                    + `priced at nothing sells at nothing.`,
            });
            return;
        }

        const plan = planOccupancy(chosen, maxGuests, priced.rate, {
            ...(Number.isInteger(guestsIncluded) ? { guestsIncluded } : {}),
            ...(Number.isFinite(extraGuestFee) ? { extraGuestFee } : {}),
        });

        // max_guests goes with them, always.
        //
        // The listing is created with whatever max_guests was known at the
        // time - the unit's capacity, or 2 when it has none - and setting
        // maxGuestsOverride afterwards only changes Lemas. Nothing pushed it,
        // so the listing kept the old figure and activation was refused with
        // "guests_included cannot be more than max_guests". Sending both
        // together means the occupancy terms can never reference a maximum
        // the listing does not have.
        //
        // A per-person rate needs its terms on the LISTING before activation
        // anyway, or the platform reads the flat rate as a one-guest price
        // and multiplies it.
        const listingPatch: Record<string, unknown> = { max_guests: maxGuests, ...plan.willSend };
        await client.updateListing(roomType.nestizListingId!, listingPatch as any);

        const connection = await client.activateChannel(roomType.nestizListingId!, channel, {
            option_id: String(optionId),
            ...(importCalendar === true ? { import_calendar: true } : {}),
        });

        await recordChannelState(roomType._id, channel, {
            status: connection.status ?? 'connected',
            optionId: String(optionId),
            ...(chosen.pricing ? { pricing: chosen.pricing } : {}),
            ...(plan.platformMaxOccupancy ? { maxOccupancy: plan.platformMaxOccupancy } : {}),
        });

        res.json({ connection, plan, listingPatch, preflight: checks });
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/room-types/{id}/channels/{channel}/{action}:
 *  post:
 *    summary: pause (the documented first move when a platform shows nothing for sale), resume (resends the whole calendar), resync (after a rejected update), or import-bookings.
 */
router.post('/room-types/:id/channels/:channel/:action', async (req: Request, res: Response) => {
    try {
        const roomType = await roomTypeOr404(String(req.params.id), res);
        if (!roomType) return;
        const channel = String(req.params.channel);
        const action = String(req.params.action);
        const client = nestizClientFromEnv();
        const listingId = roomType.nestizListingId!;

        let result: unknown;
        switch (action) {
            case 'pause': result = await client.pauseChannel(listingId, channel); break;
            case 'resume': result = await client.resumeChannel(listingId, channel); break;
            case 'resync': result = await client.resyncChannel(listingId, channel); break;
            case 'import-bookings': result = await client.importChannelBookings(listingId, channel); break;
            default:
                res.status(404).json({ message: 'Unknown action "' + action + '"' });
                return;
        }

        // Re-read rather than guess: pause and resume both change status, and
        // Nestiz is the authority on it.
        try {
            const fresh = await client.getChannel(listingId, channel);
            await recordChannelState(roomType._id, channel, {
                ...(fresh.status ? { status: fresh.status } : {}),
                ...(fresh.option_id ? { optionId: fresh.option_id } : {}),
            });
        } catch { /* the action worked; a stale status is not worth failing on */ }

        res.json({ action, result });
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/room-types/{id}/channels/{channel}:
 *  delete:
 *    summary: Disconnect the platform and drop its mapping. Prefer pause, which keeps it.
 */
router.delete('/room-types/:id/channels/:channel', async (req: Request, res: Response) => {
    try {
        const roomType = await roomTypeOr404(String(req.params.id), res);
        if (!roomType) return;
        const channel = String(req.params.channel);
        await nestizClientFromEnv().disconnectChannel(roomType.nestizListingId!, channel);
        // Removed entirely rather than marked disconnected: the mapping is
        // gone on their side, and a stale optionId would mislead. Lemas's own
        // iCal import for this channel becomes the authority again.
        await NestizRoomType.updateOne({ _id: roomType._id }, { $pull: { channels: { channel } } });
        res.json({ disconnected: channel });
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/webhook/register:
 *  post:
 *    summary: Register this deployment's webhook with Nestiz using the server's own API key, and return the signing secret ONCE.
 *    description: Exists so a live key never has to be copied onto a laptop or into the repository. The key stays in the server's environment; an authenticated admin sees only the resulting whsec_ secret, once, over HTTPS, and then sets it as NESTIZ_WEBHOOK_SECRET in the host environment.
 */
router.post('/webhook/register', async (req: Request, res: Response) => {
    try {
        const client = nestizClientFromEnv();
        const ping = await client.ping();

        // Defaults to this deployment's own address rather than trusting the
        // caller: a webhook pointed elsewhere would quietly send this
        // property's reservations, with guest details, to a third party.
        const base = resolveWebhookBase({
            provided: typeof req.body?.url === 'string' ? req.body.url : undefined,
            forwardedProto: req.get('x-forwarded-proto'),
            protocol: req.protocol,
            host: req.get('host'),
        });

        if (!base.startsWith('https://')) {
            res.status(400).json({
                message: `The webhook URL must be https. This server worked out "${base}".`
                    + ' If that is right but the scheme is wrong, the proxy is not sending X-Forwarded-Proto'
                    + ' - send the correct https URL as "url" in the request body instead.',
            });
            return;
        }
        const endpoint = `${base.replace(/\/+$/, '')}/api/nestiz/webhook`;

        // Nestiz allows five endpoints per mode, and a stale one collects
        // failed deliveries until it is disabled after 100 of them.
        const existing = await client.listWebhooks();
        const removed: string[] = [];
        if (req.body?.keepOld !== true) {
            for (const hook of existing.data ?? []) {
                await client.deleteWebhook(hook.id);
                removed.push(hook.url);
            }
        }

        const created = await client.createWebhook(endpoint, [
            'booking.created', 'booking.updated', 'booking.cancelled',
            'channel.updated', 'channel.warning', 'channel.rate_error',
            'channel.listing_disconnected', 'booking.unmapped',
        ]);

        // Nestiz returns the secret once and never again. It is handed back
        // here and deliberately NOT logged, NOT written to the database and
        // NOT written to any file - the only place it belongs is the host's
        // environment.
        res.json({
            mode: ping.mode,
            endpoint,
            webhookId: created.id,
            events: created.events,
            removed,
            secret: created.secret ?? null,
            next: created.secret
                ? 'Set NESTIZ_WEBHOOK_SECRET to this value in the host environment and redeploy. It cannot be retrieved again.'
                : 'Nestiz returned no secret - delete this webhook and register again, or signatures can never be verified.',
        });
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/webhook/status:
 *  get:
 *    summary: Which webhooks Nestiz holds for this key, their recent deliveries, and whether this server has a signing secret configured.
 */
router.get('/webhook/status', async (_req: Request, res: Response) => {
    try {
        const client = nestizClientFromEnv();
        const hooks = await client.listWebhooks();
        const detail = [];
        for (const hook of hooks.data ?? []) {
            const deliveries = await client.webhookDeliveries(hook.id).catch(() => undefined);
            detail.push({
                id: hook.id,
                url: hook.url,
                enabled: hook.enabled !== false,
                events: hook.events,
                recentDeliveries: ((deliveries as { data?: unknown[] } | undefined)?.data ?? []).slice(0, 10),
            });
        }
        res.json({
            mode: (await client.ping()).mode,
            // Only whether one is set - never the value.
            secretConfigured: Boolean(process.env.NESTIZ_WEBHOOK_SECRET),
            webhooks: detail,
        });
    } catch (error) { fail(error, res); }
});

/**
 * @swagger
 * /api/nestiz/properties/{id}/enabled:
 *  put:
 *    summary: Switch the channel manager on or off for one property. Turning it off is the rollback - every outbound hook, both scheduled jobs and the tick go quiet immediately.
 *    description: Enabling needs nestizType and nestizCurrency, because Nestiz treats both as immutable once the property exists there - getting either wrong means deleting the property and its room types and starting again.
 */
router.put('/properties/:id/enabled', async (req: Request, res: Response) => {
    try {
        const id = String(req.params.id);
        if (!mongoose.Types.ObjectId.isValid(id)) {
            res.status(404).json({ message: 'Property not found' });
            return;
        }
        const property = await Property.findById(id);
        if (!property) {
            res.status(404).json({ message: 'Property not found' });
            return;
        }

        const enabled = req.body?.enabled === true;

        // Turning it off is always allowed and needs nothing else. It is the
        // rollback, and a rollback that could be refused would be useless.
        if (!enabled) {
            await Property.updateOne({ _id: property._id }, { $set: { nestizEnabled: false } });
            res.json({
                nestizEnabled: false,
                message: `${property.title} is back on the iCal sync. Nothing is pushed to Nestiz and nothing arrives from it.`
                    + (property.nestizPropertyId
                        ? ' Its Nestiz property and listings still exist - pause or disconnect the channels there too if a platform is live.'
                        : ''),
            });
            return;
        }

        const nestizType = typeof req.body?.nestizType === 'string' ? req.body.nestizType : property.nestizType;
        const nestizCurrency = typeof req.body?.nestizCurrency === 'string' ? req.body.nestizCurrency : (property.nestizCurrency ?? 'USD');

        const TYPES = ['hotel', 'guest_house', 'hostel', 'resort'];
        if (!nestizType || !TYPES.includes(nestizType)) {
            res.status(400).json({ message: `Choose what this property is in Nestiz's terms: ${TYPES.join(', ')}. It cannot be changed afterwards.` });
            return;
        }
        // Every OTA is priced in USD; LKR is internal to Lemas and is never
        // sent or converted.
        if (nestizCurrency !== 'USD') {
            res.status(400).json({ message: 'Nestiz properties are created in USD. LKR rates stay inside Lemas and are never sent.' });
            return;
        }

        // Both are immutable in Nestiz, so once the property exists there,
        // changing them here would only make Lemas disagree with Nestiz.
        if (property.nestizPropertyId) {
            if (property.nestizType && property.nestizType !== nestizType) {
                res.status(409).json({
                    message: `${property.title} already exists in Nestiz as "${property.nestizType}", and the type cannot be changed there. `
                        + 'Delete the Nestiz property and its room types first if it really has to change.',
                });
                return;
            }
            if (property.nestizCurrency && property.nestizCurrency !== nestizCurrency) {
                res.status(409).json({ message: `${property.title} already exists in Nestiz in ${property.nestizCurrency}, and the currency cannot be changed there.` });
                return;
            }
        }

        await Property.updateOne({ _id: property._id }, {
            $set: { nestizEnabled: true, nestizType, nestizCurrency },
        });
        res.json({
            nestizEnabled: true, nestizType, nestizCurrency,
            message: `${property.title} is switched on. Next: Send to Nestiz, set the USD rate, push prices, then push existing bookings.`,
        });
    } catch (error) { fail(error, res); }
});

/** USD bounds, from Nestiz itself rather than hardcoded. */
async function usdBounds(client: ReturnType<typeof nestizClientFromEnv>) {
    const currencies = await client.currencies();
    const usd = currencies.data.find((c) => c.code === 'USD');
    return usd?.rate_bounds ?? { min: 3, max: 2000 };
}

/**
 * @swagger
 * /api/nestiz/room-types/{id}/rates:
 *  get:
 *    summary: The base rate, the dated overrides, and the occupancy terms for this room type, with the price ladder a per-guest platform would quote.
 *  put:
 *    summary: Replace the dated rate overrides and occupancy terms, then push the affected nights.
 */
router.get('/room-types/:id/rates', async (req: Request, res: Response) => {
    try {
        const roomType = await roomTypeOr404(String(req.params.id), res);
        if (!roomType) return;
        const maxGuests = roomType.maxGuestsOverride ?? 2;
        const guestsIncluded = roomType.guestsIncluded ?? maxGuests;
        const extraGuestFee = roomType.extraGuestFee ?? 0;
        const fewerGuestDiscount = roomType.fewerGuestDiscount ?? 0;
        res.json({
            roomTypeId: String(roomType._id),
            label: roomType.unitTypeLabel,
            otaRateUSD: roomType.otaRateUSD ?? null,
            otaMinStay: roomType.otaMinStay ?? null,
            maxGuests,
            guestsIncluded,
            extraGuestFee,
            fewerGuestDiscount,
            /** False while the meaning of the field is unconfirmed with Nestiz. */
            fewerGuestDiscountEnabled: SEND_FEWER_GUEST_DISCOUNT,
            rateRanges: (roomType.rateRanges ?? []).map((r: any) => ({
                from: r.from?.toISOString().slice(0, 10),
                to: r.to?.toISOString().slice(0, 10),
                rateUSD: r.rateUSD,
                minStay: r.minStay ?? null,
                closed: r.closed === true,
                label: r.label ?? null,
            })),
            // What a per-guest platform would quote, so the figures can be
            // read before they are sent rather than discovered on the site.
            ladder: occupancyLadder(roomType.otaRateUSD ?? 0, maxGuests, guestsIncluded, extraGuestFee, fewerGuestDiscount),
            // And how each connected platform prices parties, which is not a
            // thing Lemas gets to decide. A platform that sells to bigger
            // parties than this room type admits prices those parties from its
            // own table, and the only sign of it is a figure in that
            // platform's extranet nobody in Lemas chose.
            channels: (roomType.channels ?? []).map((c: any) => ({
                channel: c.channel,
                // 'connected' is the only status that means guests can book.
                // The editor needs it to decide whether changing a price is
                // paperwork or a change to what is on sale right now.
                status: c.status ?? null,
                pricing: c.pricing ?? null,
                maxOccupancy: c.maxOccupancy ?? null,
                gap: occupancyGap(c.maxOccupancy ?? undefined, maxGuests),
            })),
            calendarPushedThrough: roomType.calendarPushedThrough ?? null,
        });
    } catch (error) { fail(error, res); }
});

router.put('/room-types/:id/rates', async (req: Request, res: Response) => {
    try {
        const roomType = await roomTypeOr404(String(req.params.id), res);
        if (!roomType) return;
        const client = nestizClientFromEnv();
        const bounds = await usdBounds(client);

        const incoming = Array.isArray(req.body?.rateRanges) ? req.body.rateRanges : [];
        const ranges: { from: Date; to: Date; rateUSD: number; minStay?: number; closed?: boolean; label?: string }[] = [];
        for (const [i, raw] of incoming.entries()) {
            const problem = validateOverride(raw, bounds);
            if (problem) {
                // Named by position, because the editor shows them as a list
                // and "row 3" is the only way to say which one.
                res.status(400).json({ message: `Rate ${i + 1}: ${problem}` });
                return;
            }
            const minStay = raw.minStay === undefined || raw.minStay === null || raw.minStay === ''
                ? undefined : Number(raw.minStay);
            ranges.push({
                from: new Date(`${String(raw.from).slice(0, 10)}T00:00:00Z`),
                to: new Date(`${String(raw.to).slice(0, 10)}T00:00:00Z`),
                rateUSD: Number(raw.rateUSD),
                ...(minStay === undefined ? {} : { minStay }),
                // Only stored when it is true: an open range is the ordinary
                // case and writing `closed: false` on every one of them would
                // make a flag out of a default.
                ...(raw.closed === true ? { closed: true } : {}),
                ...(raw.label ? { label: String(raw.label).slice(0, 80) } : {}),
            });
        }

        // Max guests is edited here because it is the ceiling every other
        // figure on this screen is bounded by: guests_included cannot exceed
        // it, and the per-guest ladder is as long as it. Reading the new value
        // first means the rest of this handler validates against what the user
        // just chose rather than against the stored one.
        let maxGuests = roomType.maxGuestsOverride ?? 2;
        let maxGuestsChanged = false;
        const set: Record<string, unknown> = {};
        const unset: Record<string, string> = {};

        if (req.body?.maxGuestsOverride === null || req.body?.maxGuestsOverride === '') {
            unset.maxGuestsOverride = '';
            maxGuestsChanged = roomType.maxGuestsOverride != null;
        } else if (req.body?.maxGuestsOverride !== undefined) {
            const n = Number(req.body.maxGuestsOverride);
            if (!Number.isInteger(n) || n < 1 || n > 30) {
                res.status(400).json({ message: 'Max guests must be a whole number between 1 and 30' });
                return;
            }
            set.maxGuestsOverride = n;
            maxGuestsChanged = n !== roomType.maxGuestsOverride;
            maxGuests = n;
        }

        // The base rate is edited on the same screen as the dated ones, so it
        // is saved in the same call. Without this the editor would have to
        // make two requests and could leave the two halves disagreeing if the
        // second one failed.
        //
        // Clearing it takes an explicit `clearBaseRate: true`, and null or ''
        // is IGNORED. Every frontend shipped so far sends `otaRateUSD: null`
        // whenever a room type has no base price, and an open tab or a cached
        // PWA goes on sending it after this deploys: treating null as "clear
        // it" would let a stale grid save wipe a live property's price and
        // close every night that has no dated price of its own. A flag that
        // only the new editor knows how to send cannot be sent by accident.
        const baseRate = planBaseRateWrite(req.body ?? {});
        if (baseRate.action === 'reject') {
            res.status(400).json({ message: baseRate.message });
            return;
        }
        if (baseRate.action === 'clear') unset.otaRateUSD = '';
        if (baseRate.action === 'set') {
            await validateRateUSD(client, baseRate.rate);
            set.otaRateUSD = baseRate.rate;
        }
        if (req.body?.otaMinStay === null || req.body?.otaMinStay === '') {
            unset.otaMinStay = '';
        } else if (req.body?.otaMinStay !== undefined) {
            const ms = Number(req.body.otaMinStay);
            if (!Number.isInteger(ms) || ms < 1 || ms > 90) {
                res.status(400).json({ message: 'The minimum stay must be a whole number of nights between 1 and 90' });
                return;
            }
            set.otaMinStay = ms;
        }

        if (req.body?.guestsIncluded === null || req.body?.guestsIncluded === '') {
            unset.guestsIncluded = '';
        } else if (req.body?.guestsIncluded !== undefined) {
            const n = Number(req.body.guestsIncluded);
            if (!Number.isInteger(n) || n < 1 || n > maxGuests) {
                // Nestiz refuses guests_included above max_guests, and the
                // error it returns names a field rather than the problem.
                res.status(400).json({ message: `Guests included must be a whole number between 1 and ${maxGuests}, this room type's maximum.` });
                return;
            }
            set.guestsIncluded = n;
        }

        if (req.body?.extraGuestFee === null || req.body?.extraGuestFee === '') {
            unset.extraGuestFee = '';
        } else if (req.body?.extraGuestFee !== undefined) {
            const fee = Number(req.body.extraGuestFee);
            if (!Number.isFinite(fee) || fee < 0) {
                res.status(400).json({ message: 'The extra guest fee cannot be negative' });
                return;
            }
            set.extraGuestFee = fee;
        }

        if (req.body?.fewerGuestDiscount === null || req.body?.fewerGuestDiscount === '') {
            unset.fewerGuestDiscount = '';
        } else if (req.body?.fewerGuestDiscount !== undefined) {
            const off = Number(req.body.fewerGuestDiscount);
            if (!Number.isFinite(off) || off < 0) {
                res.status(400).json({ message: 'The smaller-party discount cannot be negative' });
                return;
            }
            // Refused rather than stored-but-unsent: a figure saved here would
            // show in the editor as though parties of two were being charged
            // less, while every platform went on quoting the full rate. See
            // SEND_FEWER_GUEST_DISCOUNT.
            if (off > 0 && !SEND_FEWER_GUEST_DISCOUNT) {
                res.status(400).json({
                    message: 'Smaller-party discounts are on hold until Nestiz confirm whether '
                        + 'the figure is taken off once or once per guest. Leave it empty for now.',
                });
                return;
            }
            set.fewerGuestDiscount = off;
        }

        // A supplement is not a rate, so Nestiz bounds the one and not the
        // other - but what a platform quotes is the two multiplied together,
        // and a mistyped step turns $420 a night into $7,990 with nothing
        // along the way objecting. Checked against the bounds the rates
        // themselves are held to, since a quote outside them is a quote
        // Nestiz would refuse to carry as a rate anywhere.
        const effectiveBase = Number(set.otaRateUSD ?? roomType.otaRateUSD ?? 0);
        const effectiveIncluded = unset.guestsIncluded !== undefined
            ? maxGuests
            : Number(set.guestsIncluded ?? roomType.guestsIncluded ?? maxGuests);
        const effectiveFee = unset.extraGuestFee !== undefined
            ? 0
            : Number(set.extraGuestFee ?? roomType.extraGuestFee ?? 0);
        const effectiveOff = unset.fewerGuestDiscount !== undefined
            ? 0
            : Number(set.fewerGuestDiscount ?? roomType.fewerGuestDiscount ?? 0);
        const ladder = occupancyLadder(effectiveBase, maxGuests, effectiveIncluded, effectiveFee, effectiveOff);
        const top = ladder[ladder.length - 1];
        if (effectiveFee > 0 && top && top.price > bounds.max) {
            res.status(400).json({
                message: `At ${maxGuests} guests that works out as USD ${top.price} a night, above the `
                    + `${bounds.max} Nestiz allows. Lower the charge per extra guest.`,
            });
            return;
        }
        // And the other end. A discount repeated down to one guest runs out
        // of room long before the typist notices: $425 less $50 a head is
        // $-25 for a single guest, which Nestiz refuses as a rate and which
        // no platform should ever be offered.
        const bottom = ladder[0];
        if (effectiveOff > 0 && bottom && bottom.price < bounds.min) {
            res.status(400).json({
                message: `At 1 guest that works out as USD ${bottom.price} a night, below the `
                    + `${bounds.min} Nestiz allows. Lower the discount for smaller parties.`,
            });
            return;
        }

        await NestizRoomType.updateOne({ _id: roomType._id }, {
            $set: { ...set, ...(ranges.length ? { rateRanges: ranges } : {}) },
            $unset: { ...unset, ...(ranges.length ? {} : { rateRanges: '' }) },
        });

        // Changing a rate changes nights already covered, so the rolling
        // window's "already pushed" marker has to go or the new prices would
        // never be sent. Cleared here and a full push queued.
        await NestizRoomType.updateOne({ _id: roomType._id }, { $unset: { calendarPushedThrough: '' } });

        // Occupancy lives on the LISTING, not on the calendar, so a calendar
        // push would store the new figures in Lemas and leave Nestiz on the
        // old ones. That exact gap is what refused the Expedia activation
        // with "guests_included cannot be more than max_guests": the override
        // was set in Lemas months before anything pushed it. Syncing here
        // means saving a figure is the same action as sending it.
        //
        // All four of them, not only max_guests. guests_included,
        // extra_guest_fee and fewer_guest_discount decide what a per-guest
        // platform quotes, and until now they were stored and never sent -
        // so the screen showed one ladder and the platforms sold another.
        const occupancyChanged = maxGuestsChanged
            || ['guestsIncluded', 'extraGuestFee', 'fewerGuestDiscount']
                .some((f) => set[f] !== undefined || unset[f] !== undefined);
        let listingSynced = false;
        if (occupancyChanged) {
            await syncPropertyToNestiz(client, String(roomType.propertyId));
            listingSynced = true;
        }

        const plans = req.body?.push === false
            ? []
            : await enqueueCalendarPush(String(roomType.propertyId), { full: true });
        const outbox = plans.length ? await runNestizOutbox(client) : undefined;

        const fresh = await NestizRoomType.findById(roomType._id);
        res.json({
            otaRateUSD: fresh?.otaRateUSD ?? null,
            otaMinStay: fresh?.otaMinStay ?? null,
            rateRanges: fresh?.rateRanges ?? [],
            maxGuests: fresh?.maxGuestsOverride ?? maxGuests,
            guestsIncluded: fresh?.guestsIncluded ?? maxGuests,
            extraGuestFee: fresh?.extraGuestFee ?? 0,
            listingSynced,
            ladder: occupancyLadder(fresh?.otaRateUSD ?? 0, maxGuests, fresh?.guestsIncluded ?? maxGuests, fresh?.extraGuestFee ?? 0),
            pushed: plans.length,
            ...(outbox ? { outbox } : {}),
        });
    } catch (error) { fail(error, res); }
});

export default router;
