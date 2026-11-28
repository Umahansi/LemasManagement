import { Outlet, useNavigate, useParams } from 'react-router-dom'
import BookingsToolbar from './BookingsToolbar'
import { useBookingsList, type BookingsListState } from '../hooks/useBookingsList'

export type BookingLayoutContext = BookingsListState

function BookingLayout() {
    const navigate = useNavigate()
    const { id } = useParams()
    const state = useBookingsList(id)

    if (!id) {
        return <div className="p-4 text-muted-foreground">No property selected.</div>
    }

    return (
        <div className="flex h-full flex-col bg-card">
            <BookingsToolbar
                state={state}
                reportTitle={`${state.propertyMap[id]?.title ?? 'Property'} - Bookings`}
                onNewBooking={() => navigate(`/properties/${id}/bookings/new`)}
            />
            <div className="flex-1 min-h-0 overflow-hidden">
                <Outlet context={state satisfies BookingLayoutContext} />
            </div>
        </div>
    )
}

export default BookingLayout
