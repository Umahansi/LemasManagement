import { useNavigate, useParams } from 'react-router-dom'
import BookingsToolbar from '../components/BookingsToolbar'
import BookingsList from '../components/BookingsList'
import { useBookingsList } from '../hooks/useBookingsList'

// All-properties bookings list (/bookings). Same UI as a property's Bookings
// tab, plus a Property column.
function BookingPage() {
    const navigate = useNavigate()
    const { id } = useParams()
    const state = useBookingsList(id)
    const base = id ? `/properties/${id}/bookings` : '/bookings'

    return (
        <div className="flex h-full flex-col bg-card">
            <BookingsToolbar
                state={state}
                showProperty={!id}
                reportTitle={id ? `${state.propertyMap[id]?.title ?? 'Property'} - Bookings` : 'All properties - Bookings'}
                onNewBooking={() => navigate(`${base}/new`)}
            />
            <div className="flex-1 min-h-0 overflow-hidden">
                <BookingsList
                    state={state}
                    showProperty={!id}
                    onEdit={(booking) => navigate(`${base}/${booking._id}/edit`)}
                    onNewBooking={() => navigate(`${base}/new`)}
                />
            </div>
        </div>
    )
}

export default BookingPage
