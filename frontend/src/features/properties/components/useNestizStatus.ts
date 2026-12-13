import { useCallback, useEffect, useState } from 'react'
import axios from 'axios'
import { getNestizStatus, type NestizStatus } from '../services/nestizService'

export const nestizErrorText = (err: unknown, fallback: string) =>
    axios.isAxiosError(err) && err.response?.data?.message ? String(err.response.data.message) : fallback

/**
 * The channel manager's status, loaded once and reloadable.
 *
 * Two pages need it now - the rates calendar and the channel manager itself -
 * and both need the same `cancelled` guard: switching property while a request
 * is in flight would otherwise paint the previous property's status over the
 * new one.
 */
export function useNestizStatus(propertyId: string | undefined) {
    const [status, setStatus] = useState<NestizStatus | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)

    const reload = useCallback(async () => {
        if (!propertyId) return
        try {
            setStatus(await getNestizStatus(propertyId))
            setError(null)
        } catch (err) {
            setError(nestizErrorText(err, 'Could not load the channel manager status'))
        }
    }, [propertyId])

    useEffect(() => {
        if (!propertyId) return
        let cancelled = false
        getNestizStatus(propertyId)
            .then((s) => { if (!cancelled) { setStatus(s); setError(null) } })
            .catch((err: unknown) => {
                if (!cancelled) setError(nestizErrorText(err, 'Could not load the channel manager status'))
            })
            .finally(() => { if (!cancelled) setLoading(false) })
        return () => { cancelled = true }
    }, [propertyId])

    return { status, loading, error, setError, reload }
}
