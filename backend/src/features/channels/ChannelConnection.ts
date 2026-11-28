import mongoose from "mongoose";

// OTAs that Lemas reads directly via each site's own iCal export link.
// Booking.com is listed too, but its import URL keeps living where the
// existing sync reads it (Unit.icalUrl / Property.icalUrl) - its document
// here only records sync status for the Sync calendars page.
export const CHANNELS = ['booking.com', 'airbnb', 'expedia', 'agoda'] as const;
export type ChannelKey = (typeof CHANNELS)[number];

export const CHANNEL_LABELS: Record<ChannelKey, string> = {
    'booking.com': 'Booking.com',
    airbnb: 'Airbnb',
    expedia: 'Expedia',
    agoda: 'Agoda',
};

const channelConnection = new mongoose.Schema({
    propertyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    // The room this link belongs to. Unset = the whole property (properties
    // without rooms, or a property-wide listing on that site).
    unitId: { type: mongoose.Schema.Types.ObjectId, default: null },
    channel: { type: String, enum: CHANNELS, required: true },
    importUrl: { type: String },
    lastSyncAt: { type: Date },
    lastStatus: { type: String, enum: ['ok', 'error'], default: undefined },
    lastError: { type: String },
    // Reservations seen in the feed on the last successful sync.
    lastEventCount: { type: Number },
}, { timestamps: true });

channelConnection.index({ propertyId: 1, unitId: 1, channel: 1 }, { unique: true });

const ChannelConnection = mongoose.model("ChannelConnection", channelConnection);

export default ChannelConnection;

/**
 * Records the outcome of one feed sync for the Sync calendars page. Never
 * throws - a status write failing must not interrupt the sync itself.
 */
export async function recordChannelStatus(
    propertyId: mongoose.Types.ObjectId | string,
    unitId: mongoose.Types.ObjectId | string | null,
    channel: ChannelKey,
    result: { ok: true; eventCount: number } | { ok: false; error: string }
): Promise<void> {
    try {
        await ChannelConnection.updateOne(
            { propertyId, unitId: unitId ?? null, channel },
            {
                $set: {
                    lastSyncAt: new Date(),
                    lastStatus: result.ok ? 'ok' : 'error',
                    lastError: result.ok ? undefined : result.error.slice(0, 300),
                    ...(result.ok ? { lastEventCount: result.eventCount } : {}),
                },
            },
            { upsert: true }
        );
    } catch (err) {
        console.error('[channels] could not record sync status', err);
    }
}
