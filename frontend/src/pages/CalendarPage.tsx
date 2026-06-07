import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { getBookings } from '../services/bookingService'
import { getProperties } from '../services/propertyService'

import { Calendar, dateFnsLocalizer, Views } from 'react-big-calendar'
import { addMonths, format, getDay, parse, startOfWeek, subMonths } from 'date-fns'
import 'react-big-calendar/lib/css/react-big-calendar.css'

type BookingRecord = {
    _id: string
    propertyId: string
    guestName: string
    checkIn: string | Date
    checkOut: string | Date
    source?: string
    status?: string
}

type PropertyRecord = {
    _id: string
    price: number
}

type CalendarEvent = {
    title: string
    start: Date
    end: Date
    resource: BookingRecord
}

type CalendarToolbarProps = {
    date: Date
    onNavigate: (action: 'PREV' | 'NEXT' | 'TODAY' | 'DATE', newDate?: Date) => void
}

const monthOptions = Array.from({ length: 12 }, (_, monthIndex) => monthIndex)

function CustomToolbar({ date, onNavigate }: CalendarToolbarProps) {
    const selectedMonth = date.getMonth()
    const selectedYear = date.getFullYear()

    return (
        <div className="mb-4 flex flex-wrap items-center gap-3">
            <label className="relative inline-flex min-w-[150px] items-center">
                <span className="pointer-events-none absolute left-3 text-sm">
                    {format(date, 'MMMM yyyy')}
                </span>
                <select
                    className="h-11 w-full  cursor-pointer appearance-none rounded-lg border border-slate-300 bg-white px-3 pr-10 text-sm shadow-sm outline-none ring-0 transition focus:border-sky-500"
                    value={`${selectedMonth}-${selectedYear}`}
                    onChange={(event) => {
                        const [monthValue, yearValue] = event.target.value.split('-')
                        const nextDate = new Date(date)
                        nextDate.setMonth(Number(monthValue))
                        nextDate.setFullYear(Number(yearValue))
                        onNavigate('DATE', nextDate)
                    }}
                >
                    {monthOptions.map((monthIndex) => (
                        <option key={monthIndex} value={`${monthIndex}-${selectedYear}`}>
                            {format(new Date(selectedYear, monthIndex, 1), 'MMMM yyyy')}
                        </option>
                    ))}
                </select>
            </label>

            <div className="inline-flex overflow-hidden rounded-lg border border-sky-500 bg-white shadow-sm">
                <button
                    type="button"
                    className="flex h-11 w-12 items-center justify-center text-sky-600 transition hover:bg-sky-50"
                    onClick={() => onNavigate('PREV')}
                    aria-label="Previous month"
                >
                    ‹
                </button>
                <button
                    type="button"
                    className="flex h-11 w-12 items-center justify-center border-l border-sky-500 text-sky-600 transition hover:bg-sky-50"
                    onClick={() => onNavigate('NEXT')}
                    aria-label="Next month"
                >
                    ›
                </button>
            </div>

            <button
                type="button"
                className="h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 shadow-sm transition hover:border-slate-400 hover:bg-slate-50"
                onClick={() => onNavigate('TODAY')}
            >
                Today
            </button>
        </div>
    )
}

const localizer = dateFnsLocalizer({
    format,
    parse,
    startOfWeek,
    getDay,
    locales: {}
})

function CalendarPage() {
    const { id } = useParams()
    const [bookings, setBookings] = useState<BookingRecord[]>([])
    const [propertyPrice, setPropertyPrice] = useState<number | null>(null)
    const [selectedEvent, setSelectedEvent] = useState<BookingRecord | null>(null)
    const [currentDate, setCurrentDate] = useState(() => new Date())

    const handleNavigate = (action: 'PREV' | 'NEXT' | 'TODAY' | 'DATE', newDate?: Date) => {
        if (action === 'PREV') {
            setCurrentDate((date) => subMonths(date, 1))
            return
        }

        if (action === 'NEXT') {
            setCurrentDate((date) => addMonths(date, 1))
            return
        }

        if (action === 'TODAY') {
            setCurrentDate(new Date())
            return
        }

        if (newDate) {
            setCurrentDate(newDate)
        }
    }

    const events = useMemo(
        () =>
            bookings.map((booking) => {
                const endDate = new Date(booking.checkOut)
                if (booking.source !== 'booking.com') {
                    endDate.setDate(endDate.getDate() - 1)
                }
                return {
                    title: booking.guestName,
                    start: new Date(booking.checkIn),
                    end: endDate,
                    resource: booking
                }
            }) as CalendarEvent[],
        [bookings]
    )

    const formatDate = (value: string | Date) =>
        new Intl.DateTimeFormat('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric'
        }).format(new Date(value))

    useEffect(() => {
        const fetchBookings = async () => {
            if (!id) return

            const [bookingData, propertyData] = await Promise.all([
                getBookings(id),
                getProperties()
            ])

            setBookings(bookingData as BookingRecord[])

            const property = (propertyData as PropertyRecord[]).find((item) => item._id === id)
            setPropertyPrice(property?.price ?? null)
        }

        fetchBookings()
    }, [id])

    return (
        <div className="min-h-screen bg-slate-50 px-4 py-4 text-slate-900 sm:px-6 lg:px-8">
            <div className="mx-auto flex w-full max-w-[1700px] flex-col gap-4 xl:flex-row">
                <div className="min-w-0 flex-1 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                        <div>
                            <h1 className="text-2xl font-semibold tracking-tight text-slate-950">
                                Calendar
                            </h1>
                            <p className="mt-1 text-sm text-slate-500">
                                Browse bookings by month and open a reservation from the grid.
                            </p>
                        </div>
                    </div>

                    <div className="h-[calc(100vh-250px)] min-h-[520px]">
                        <CustomToolbar date={currentDate} onNavigate={handleNavigate} />
                        <Calendar
                            localizer={localizer}
                            events={events}
                            startAccessor="start"
                            endAccessor="end"
                            defaultView="month"
                            views={[Views.MONTH]}
                            toolbar={false}
                            date={currentDate}
                            onSelectEvent={(event) => setSelectedEvent(event.resource)}
                            style={{ height: '90%' }}
                        />
                    </div>
                </div>

                <aside className="w-full xl:w-[380px]">
                    <div className="sticky top-4 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                        <div>
                            <p className="text-sm font-semibold text-slate-900">
                                {selectedEvent ? 'Booking details' : '1 date selected'}
                            </p>
                            <p className="mt-1 text-sm text-slate-500">
                                {selectedEvent
                                    ? 'Review the reservation information for the chosen booking.'
                                    : 'Use the calendar to inspect a month, then click a booking to show details.'}
                            </p>
                        </div>

                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                            <label className="mb-2 block text-sm font-medium text-slate-700">
                                Guest name
                            </label>
                            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600">
                                {selectedEvent?.guestName ?? 'No booking selected'}
                            </div>

                            <div className="mt-4 grid gap-3">
                                <div>
                                    <label className="mb-2 block text-sm font-medium text-slate-700">
                                        Check in
                                    </label>
                                    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600">
                                        {selectedEvent ? formatDate(selectedEvent.checkIn) : 'Select a booking'}
                                    </div>
                                </div>
                                <div>
                                    <label className="mb-2 block text-sm font-medium text-slate-700">
                                        Check out
                                    </label>
                                    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600">
                                        {selectedEvent ? formatDate(selectedEvent.checkOut) : 'Select a booking'}
                                    </div>
                                </div>
                                <div>
                                    <label className="mb-2 block text-sm font-medium text-slate-700">
                                        Price
                                    </label>
                                    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900">
                                        {propertyPrice !== null ? `$${propertyPrice}` : 'N/A'}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="rounded-xl border border-slate-200 p-4">
                            <h2 className="text-sm font-semibold text-slate-900">Quick settings</h2>
                            <div className="mt-4 space-y-4 text-sm text-slate-700">
                                <div>
                                    <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                                        Open or close for bookings
                                    </p>
                                    <div className="flex items-center gap-4">
                                        <label className="flex items-center gap-2">
                                            <input type="radio" name="availability" defaultChecked />
                                            <span>Open</span>
                                        </label>
                                        <label className="flex items-center gap-2">
                                            <input type="radio" name="availability" />
                                            <span>Closed</span>
                                        </label>
                                    </div>
                                </div>

                                <div>
                                    <label className="mb-2 block text-xs font-medium uppercase tracking-wide text-slate-500">
                                        Minimum length of stay
                                    </label>
                                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-500">
                                        1 night
                                    </div>
                                </div>

                                <div>
                                    <label className="mb-2 block text-xs font-medium uppercase tracking-wide text-slate-500">
                                        Minimum advance reservation
                                    </label>
                                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-500">
                                        None
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </aside>
            </div>
        </div>
    )
}

export default CalendarPage