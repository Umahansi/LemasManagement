// Keeping Nestiz's rate plans in step with what Lemas says each platform
// should be paid.
//
// The shape of the problem: Lemas stores ONE adjustment per (room type,
// platform) and Nestiz needs a rate-plan object to carry it. Those objects
// are expensive to leak - "a plan that feeds a platform cannot be deleted"
// (https://nestiz.fr/editeurs/docs, 2026-12-20) - so a second edit has to
// update the plan we already made rather than create another. Everything
// here exists to make that reuse reliable across retries and across the
// test/live divide.
//
// Nothing in this file pushes a calendar or activates anything. Attaching a
// plan to a platform that is merely `authorized` is inert: verified against
// the sandbox on 2026-12-20, PUT .../rate_plan returned 200 with
// `external_id: null` and nothing reached any platform.

import { NestizError, type NestizClient, type NestizMode, type NestizRatePlan } from './nestizClient';
import { ratePlanName } from './nestizPlatformPricing';
import { isUsableInMode } from './nestizRules';

/** `standard` is the listing's own calendar and always exists. */
export const STANDARD_PLAN = 'standard';

export type ChannelPlanState = {
    ratePlanId?: string | null | undefined;
    ratePlanMode?: string | null | undefined;
};

/**
 * The plan id we may reuse for this platform, if any.
 *
 * Same rule as every other stored Nestiz id: one made under a sandbox key is
 * invisible to a live key, so it counts as not existing rather than being
 * sent and 404ing.
 */
export function reusablePlanId(state: ChannelPlanState | undefined, mode: NestizMode): string | undefined {
    if (!state?.ratePlanId) return undefined;
    if (!isUsableInMode({ nestizMode: state.ratePlanMode }, state.ratePlanId, mode)) return undefined;
    return state.ratePlanId;
}

export type AppliedPlan = {
    ratePlanId: string;
    /** True when a new plan object was made rather than an existing one reused. */
    created: boolean;
    name: string;
    adjustmentUSD: number;
};

/**
 * Points one platform's MAIN rate at a plan carrying the given adjustment.
 *
 * An adjustment of 0 is a real instruction, not an absence: the platform is
 * put back on `standard` rather than left attached to whatever plan it had.
 * That is the difference between "no adjustment" and "unchanged", and
 * getting it wrong would leave a platform quietly paying an old premium
 * after the admin had cleared it.
 */
export async function applyChannelAdjustment(
    client: NestizClient,
    listingId: string,
    channel: string,
    adjustmentUSD: number,
    state: ChannelPlanState | undefined,
    mode: NestizMode
): Promise<AppliedPlan> {
    if (adjustmentUSD === 0) {
        await client.setChannelRatePlan(listingId, channel, STANDARD_PLAN);
        return { ratePlanId: STANDARD_PLAN, created: false, name: 'Standard rate', adjustmentUSD: 0 };
    }

    const name = ratePlanName(channel, adjustmentUSD);
    const reuse = reusablePlanId(state, mode);
    let plan: NestizRatePlan | undefined;
    let created = false;

    if (reuse) {
        try {
            plan = await client.updateRatePlan(listingId, reuse, {
                name,
                adjustment: { type: 'amount', value: adjustmentUSD },
            });
        } catch (error) {
            // The stored plan is gone - deleted in the Nestiz dashboard, or
            // the listing was remade. Fall through and make a new one rather
            // than failing an edit the admin has every right to make.
            if (!(error instanceof NestizError && error.status === 404)) throw error;
        }
    }

    if (!plan) {
        plan = await client.createRatePlan(listingId, {
            name,
            kind: 'derived',
            parent_rate_plan_id: STANDARD_PLAN,
            adjustment: { type: 'amount', value: adjustmentUSD },
        });
        created = true;
    }

    await client.setChannelRatePlan(listingId, channel, plan.id);
    return { ratePlanId: plan.id, created, name, adjustmentUSD };
}

/**
 * A plan that carries its OWN dated prices and its own minimum stay.
 *
 * For an offer whose shape no single adjustment can express - Booking's
 * "Stay 4 Pay 3" is +13 against one period and -33 against the next, and
 * carries a 4-night minimum. A derived plan cannot do it: Nestiz refuses
 * `rate` on one ("Only the plan's own values are accepted: `rate` on an
 * independent plan"). An independent plan can.
 *
 * `inherit.closed` is forced TRUE and that is the whole reason this helper
 * exists rather than a bare createRatePlan call. An independent plan owns its
 * restrictions by default, and a plan that owns `closed` starts every night
 * OPEN - including the nights Lemas has deliberately closed and every night
 * that has no price at all. Verified against the sandbox on 2026-12-20: with
 * the default inherit, nights closed on the standard calendar read back
 * `closed: false` on the independent plan; after PATCHing
 * `inherit.closed = true` the same nights read `closed: true`.
 */
export async function createIndependentPlan(
    client: NestizClient,
    listingId: string,
    name: string,
    options: { ownMinStay?: boolean } = {}
): Promise<NestizRatePlan> {
    return client.createRatePlan(listingId, {
        name,
        kind: 'independent',
        inherit: {
            // Never negotiable. See above.
            closed: true,
            closed_to_arrival: true,
            closed_to_departure: true,
            // A minimum stay of its own is the usual reason for one of these.
            min_stay: options.ownMinStay === true ? false : true,
            min_stay_through: true,
            max_stay: true,
        },
    });
}

/**
 * Whether an independent plan is safe to sell: does it inherit closures?
 *
 * Read back from Nestiz rather than assumed, because the cost of being wrong
 * is a platform selling nights Lemas has closed.
 */
export function inheritsClosures(plan: Pick<NestizRatePlan, 'kind' | 'inherit'>): boolean {
    if (plan.kind !== 'independent') return true;
    return plan.inherit?.closed === true;
}

export type AppliedExtraRate = AppliedPlan & {
    /** False when the plan exists but the platform rate could not be mapped yet. */
    mapped: boolean;
};

/**
 * A derived plan for one of the platform's OTHER rates, and the mapping that
 * feeds it.
 *
 * Two steps that can each be a retry: the plan may already exist from a
 * previous save, and the mapping may already be in place - Nestiz answers
 * 409 for a plan already mapped on the same platform, which is success as
 * far as we are concerned, not failure.
 */
export async function applyExtraRatePlan(
    client: NestizClient,
    listingId: string,
    channel: string,
    optionId: string,
    adjustmentUSD: number,
    state: ChannelPlanState | undefined,
    mode: NestizMode,
    label?: string
): Promise<AppliedExtraRate> {
    const name = ratePlanName(channel, adjustmentUSD, label ?? optionId);
    const reuse = reusablePlanId(state, mode);
    let plan: NestizRatePlan | undefined;
    let created = false;

    if (reuse) {
        try {
            plan = await client.updateRatePlan(listingId, reuse, {
                name,
                adjustment: { type: 'amount', value: adjustmentUSD },
            });
        } catch (error) {
            if (!(error instanceof NestizError && error.status === 404)) throw error;
        }
    }
    if (!plan) {
        plan = await client.createRatePlan(listingId, {
            name,
            kind: 'derived',
            parent_rate_plan_id: STANDARD_PLAN,
            adjustment: { type: 'amount', value: adjustmentUSD },
        });
        created = true;
    }

    let mapped = false;
    try {
        await client.mapRatePlan(listingId, channel, optionId, plan.id);
        mapped = true;
    } catch (error) {
        // Already mapped is the same end state, so it counts as mapped.
        if (error instanceof NestizError && error.status === 409) mapped = true;
        // Anything else - most often "not activated yet" - leaves the plan
        // in place to be mapped later rather than losing the admin's figure.
        else if (!(error instanceof NestizError)) throw error;
    }

    return { ratePlanId: plan.id, created, name, adjustmentUSD, mapped };
}
