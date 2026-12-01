import { useEffect, useState } from 'react'
import { getOwnerBookings, type OwnerBooking } from '../services/ownerService'

/** The client's bookings for one property (already scoped and stripped by the API). */
export function useOwnerBookings(propertyId: string) {
    const [state, setState] = useState<{ id: string; bookings: OwnerBooking[]; error: boolean } | null>(null)

    useEffect(() => {
        let alive = true
        getOwnerBookings(propertyId)
            .then((bookings) => alive && setState({ id: propertyId, bookings, error: false }))
            .catch(() => alive && setState({ id: propertyId, bookings: [], error: true }))
        return () => {
            alive = false
        }
    }, [propertyId])

    const current = state?.id === propertyId ? state : null
    return { bookings: current?.bookings ?? [], loading: !current, error: current?.error ?? false }
}
