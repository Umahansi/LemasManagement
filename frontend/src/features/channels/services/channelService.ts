import apiClient from '../../../shared/services/apiClient'

export type ChannelKey = 'booking.com' | 'airbnb' | 'expedia' | 'agoda'

export type ChannelConnectionRow = {
    unitId: string | null
    channel: ChannelKey
    importUrl: string
    lastSyncAt: string | null
    lastStatus: 'ok' | 'error' | null
    lastError: string | null
    lastEventCount: number | null
}

export type ChannelOverview = {
    property: { _id: string; title: string }
    units: { _id: string; name: string; type: string | null; status: string }[]
    connections: ChannelConnectionRow[]
}

export const getChannelConnections = async (propertyId: string): Promise<ChannelOverview> =>
    (await apiClient.get('/channels', { params: { propertyId } })).data

export const saveChannelLink = async (input: {
    propertyId: string
    unitId: string | null
    channel: ChannelKey
    importUrl: string
}): Promise<ChannelOverview> => (await apiClient.put('/channels', input)).data

export const syncChannelsNow = async (propertyId: string): Promise<ChannelOverview> =>
    (await apiClient.post('/channels/sync', { propertyId })).data

/**
 * The link to paste into a site's "import calendar" setting. A plain path
 * ending in .ics with no "?" - Agoda's form rejects links with a query string.
 */
export const lemasExportLink = (propertyId: string, unitId: string | null, channel: ChannelKey) => {
    const site = channel === 'booking.com' ? 'booking' : channel
    return `${import.meta.env.VITE_API_URL}/properties/${propertyId}/ical/${site}/${unitId ?? 'all'}.ics`
}
