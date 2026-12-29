import { Router, type Request, type Response } from 'express'
import mongoose from 'mongoose'
import { authenticate, requireAdmin, requireStaff } from '../auth/auth'
import Property from '../properties/property'
import Unit from '../properties/Unit'
import ChannelConnection, { CHANNEL_LABELS, CHANNELS, type ChannelKey } from './ChannelConnection'
import { runAllCalendarSyncs } from './channelSync'
import { auditCalendarLink } from '../audit/propertyAudit'

const router = Router()
router.use(authenticate, requireStaff)

type Row = {
    unitId: string | null
    channel: ChannelKey
    importUrl: string
    lastSyncAt: Date | null
    lastStatus: 'ok' | 'error' | null
    lastError: string | null
    lastEventCount: number | null
}

async function connectionsFor(propertyId: string) {
    const property = await Property.findById(propertyId).lean<{ _id: unknown; title: string; icalUrl?: string }>()
    if (!property) return null
    const units = await Unit.find({ propertyId }).sort({ name: 1 }).lean<{ _id: unknown; name: string; type?: string; status: string; icalUrl?: string }[]>()
    const docs = await ChannelConnection.find({ propertyId }).lean<
        { unitId?: unknown; channel: ChannelKey; importUrl?: string; lastSyncAt?: Date; lastStatus?: 'ok' | 'error'; lastError?: string; lastEventCount?: number }[]
    >()

    // One row per room (or one for the whole property when it has no rooms) per site.
    const scopes: (string | null)[] = units.length ? units.map((u) => String(u._id)) : [null]
    const rows: Row[] = []
    for (const unitId of scopes) {
        for (const channel of CHANNELS) {
            const doc = docs.find((d) => (d.unitId ? String(d.unitId) : null) === unitId && d.channel === channel)
            // Booking.com's link stays where the existing sync reads it.
            const importUrl =
                channel === 'booking.com'
                    ? (unitId ? units.find((u) => String(u._id) === unitId)?.icalUrl : property.icalUrl) ?? ''
                    : doc?.importUrl ?? ''
            rows.push({
                unitId,
                channel,
                importUrl,
                lastSyncAt: doc?.lastSyncAt ?? null,
                lastStatus: doc?.lastStatus ?? null,
                lastError: doc?.lastError ?? null,
                lastEventCount: doc?.lastEventCount ?? null,
            })
        }
    }
    return {
        property: { _id: String(property._id), title: property.title },
        units: units.map((u) => ({ _id: String(u._id), name: u.name, type: u.type ?? null, status: u.status })),
        connections: rows,
    }
}

/**
 * @swagger
 * /api/channels:
 *  get:
 *    summary: Calendar connections (Booking.com, Airbnb, Expedia, Agoda) for each room of a property, with last sync status.
 *    parameters:
 *      - in: query
 *        name: propertyId
 *        required: true
 *        schema:
 *          type: string
 */
router.get('/', async (req: Request, res: Response) => {
    const propertyId = String(req.query.propertyId ?? '')
    if (!mongoose.isValidObjectId(propertyId)) {
        res.status(400).json({ message: 'propertyId is required' })
        return
    }
    try {
        const data = await connectionsFor(propertyId)
        if (!data) {
            res.status(404).json({ message: 'Property not found' })
            return
        }
        res.json(data)
    } catch (error) {
        res.status(500).json({ message: 'Error loading calendar connections' })
    }
})

/**
 * @swagger
 * /api/channels:
 *  put:
 *    summary: Save (or clear, with an empty importUrl) one site's iCal link for a room or the whole property. Admin only.
 */
router.put('/', requireAdmin, async (req: Request, res: Response) => {
    const { propertyId, unitId, channel } = req.body as { propertyId?: string; unitId?: string | null; channel?: string }
    const importUrl = String((req.body as { importUrl?: string }).importUrl ?? '').trim()

    if (!propertyId || !mongoose.isValidObjectId(propertyId) || !CHANNELS.includes(channel as ChannelKey)) {
        res.status(400).json({ message: 'propertyId and a valid channel are required' })
        return
    }
    if (unitId && !mongoose.isValidObjectId(unitId)) {
        res.status(400).json({ message: 'Invalid unitId' })
        return
    }
    if (importUrl && !/^https:\/\/[^\s]+$/i.test(importUrl)) {
        res.status(400).json({ message: 'Paste the full calendar link - it should start with https://' })
        return
    }

    try {
        if (unitId) {
            const unit = await Unit.findOne({ _id: unitId, propertyId })
            if (!unit) {
                res.status(404).json({ message: 'Room not found for this property' })
                return
            }
            if (channel === 'booking.com') {
                const was = unit.get('icalUrl')
                unit.set('icalUrl', importUrl || undefined)
                await unit.save()
                auditCalendarLink(req, propertyId, 'Booking.com', String(unit.name ?? ''), was, importUrl)
            }
        } else if (channel === 'booking.com') {
            const property = await Property.findById(propertyId)
            if (!property) {
                res.status(404).json({ message: 'Property not found' })
                return
            }
            const was = property.get('icalUrl')
            property.set('icalUrl', importUrl || undefined)
            await property.save()
            auditCalendarLink(req, propertyId, 'Booking.com', null, was, importUrl)
        }

        if (channel !== 'booking.com') {
            const site = channel as ChannelKey
            const previous = await ChannelConnection.findOne({ propertyId, unitId: unitId || null, channel: site }).select('importUrl').lean<{ importUrl?: string } | null>()
            const room = unitId ? await Unit.findById(unitId).select('name').lean<{ name?: string } | null>() : null
            auditCalendarLink(req, propertyId, CHANNEL_LABELS[site] ?? site, room?.name ?? null, previous?.importUrl, importUrl)
            await ChannelConnection.updateOne(
                { propertyId, unitId: unitId || null, channel: site },
                importUrl
                    ? { $set: { importUrl } }
                    : { $unset: { importUrl: 1, lastStatus: 1, lastError: 1, lastEventCount: 1, lastSyncAt: 1 } },
                { upsert: Boolean(importUrl) }
            )
        }

        res.json(await connectionsFor(propertyId))
    } catch (error) {
        res.status(500).json({ message: 'Error saving calendar link' })
    }
})

/**
 * @swagger
 * /api/channels/sync:
 *  post:
 *    summary: Run the calendar sync now (all sites, all properties) and return this property's updated statuses.
 */
router.post('/sync', async (req: Request, res: Response) => {
    const propertyId = String((req.body as { propertyId?: string }).propertyId ?? '')
    if (!mongoose.isValidObjectId(propertyId)) {
        res.status(400).json({ message: 'propertyId is required' })
        return
    }
    try {
        await runAllCalendarSyncs()
        res.json(await connectionsFor(propertyId))
    } catch (error) {
        res.status(500).json({ message: 'Error running the sync' })
    }
})

export default router
