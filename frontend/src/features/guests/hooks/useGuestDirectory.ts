import { useEffect, useMemo, useState } from 'react'
import { getBookings } from '../../bookings/services/bookingService'
import { guestsFromBookings, type GuestRow, type GuestSourceBooking } from '../utils/guestDirectory'

/** Every guest from every property's bookings - for "have we seen this guest before?". */
export function useGuestDirectory(): GuestRow[] {
    const [bookings, setBookings] = useState<GuestSourceBooking[]>([])

    useEffect(() => {
        let cancelled = false
        getBookings()
            .then((data: GuestSourceBooking[]) => {
                if (!cancelled) setBookings(data)
            })
            .catch(() => {
                // Suggestions are a convenience - the form works without them.
            })
        return () => {
            cancelled = true
        }
    }, [])

    return useMemo(() => guestsFromBookings(bookings), [bookings])
}
