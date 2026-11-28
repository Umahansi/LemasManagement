import { useNavigate, useOutletContext, useParams } from 'react-router-dom'
import type { BookingLayoutContext } from '../components/BookingLayout'
import BookingsList from '../components/BookingsList'

function BookingListPage() {
    const state = useOutletContext<BookingLayoutContext>()
    const navigate = useNavigate()
    const { id } = useParams()

    return (
        <BookingsList
            state={state}
            onEdit={(booking) => navigate(`/properties/${id}/bookings/${booking._id}/edit`)}
            onNewBooking={() => navigate(`/properties/${id}/bookings/new`)}
        />
    )
}

export default BookingListPage
