import apiClient from '../../../shared/services/apiClient'

export type AuditCategory = 'booking' | 'rates' | 'channel' | 'property'

export type AuditEntry = {
    _id: string
    propertyId: string
    category: AuditCategory
    action: string
    summary: string
    actor: {
        kind: 'user' | 'system'
        id?: string
        name?: string
        email?: string
        role?: string
        source?: string
    }
    target?: { type?: string; id?: string; label?: string }
    changes?: { field: string; from: string | null; to: string | null }[]
    createdAt: string
}

export type AuditFilters = {
    category?: AuditCategory | ''
    actor?: string
    from?: string
    to?: string
    q?: string
}

export type AuditPage = { entries: AuditEntry[]; nextBefore: string | null }

export const getAuditLog = (propertyId: string, filters: AuditFilters, before?: string | null) =>
    apiClient.get<AuditPage>('/audit', {
        params: {
            propertyId,
            limit: 50,
            ...(filters.category ? { category: filters.category } : {}),
            ...(filters.actor ? { actor: filters.actor } : {}),
            ...(filters.from ? { from: filters.from } : {}),
            ...(filters.to ? { to: filters.to } : {}),
            ...(filters.q ? { q: filters.q } : {}),
            ...(before ? { before } : {}),
        },
    }).then((r) => r.data)

export const getAuditActors = (propertyId: string) =>
    apiClient.get<{ id: string; name?: string; email?: string }[]>('/audit/actors', { params: { propertyId } })
        .then((r) => r.data)
