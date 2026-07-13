import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { getBookings } from '../services/bookingService'
import { getProperties } from '../services/propertyService'
import { getUnits, type Unit } from '../services/unitService'

import { Calendar, dateFnsLocalizer, Views } from 'react-big-calendar'
import { addMonths, format, getDay, parse, startOfWeek, subMonths } from 'date-fns'
import 'react-big-calendar/lib/css/react-big-calendar.css'
import './CalendarPage.css'

type BookingRecord = {
    _id: string
    propertyId: string
    unitId?: string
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
    units: Unit[]
    selectedUnitId: string
    onUnitChange: (unitId: string) => void
}

const monthOptions = Array.from({ length: 12 }, (_, monthIndex) => monthIndex)

function CustomToolbar({ date, onNavigate, units, selectedUnitId, onUnitChange }: CalendarToolbarProps) {
    const selectedMonth = date.getMonth()
    const selectedYear = date.getFullYear()

    return (
        <div className="mb-4 flex flex-wrap items-center gap-2 sm:gap-3">
            <label className="relative inline-flex min-w-[130px] flex-1 items-center sm:min-w-[150px] sm:flex-none">
                <select
                    className="h-10 w-full cursor-pointer appearance-none rounded-lg border border-slate-300 bg-white px-3 pr-10 text-sm shadow-sm outline-none ring-0 transition focus:border-sky-500 sm:h-11"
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

            <div className="inline-flex shrink-0 overflow-hidden rounded-lg border border-sky-500 bg-white shadow-sm">
                <button
                    type="button"
                    className="flex h-10 w-10 items-center justify-center text-sky-600 transition hover:bg-sky-50 sm:h-11 sm:w-12"
                    onClick={() => onNavigate('PREV')}
                    aria-label="Previous month"
                >
                    ‹
                </button>
                <button
                    type="button"
                    className="flex h-10 w-10 items-center justify-center border-l border-sky-500 text-sky-600 transition hover:bg-sky-50 sm:h-11 sm:w-12"
                    onClick={() => onNavigate('NEXT')}
                    aria-label="Next month"
                >
                    ›
                </button>
            </div>

            <button
                type="button"
                className="h-10 shrink-0 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm transition hover:border-slate-400 hover:bg-slate-50 sm:h-11 sm:px-4"
                onClick={() => onNavigate('TODAY')}
            >
                Today
            </button>

            {units.length > 1 && (
                <select
                    value={selectedUnitId}
                    onChange={(e) => onUnitChange(e.target.value)}
                    className="h-10 min-w-[130px] flex-1 cursor-pointer rounded-lg border border-slate-300 bg-white px-3 text-sm shadow-sm outline-none transition focus:border-sky-500 sm:h-11 sm:flex-none"
                >
                    <option value="all">All Units</option>
                    {units.map((unit) => (
                        <option key={unit._id} value={unit._id}>{unit.name}</option>
                    ))}
                </select>
            )}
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
    const [units, setUnits] = useState<Unit[]>([])
    const [unitFilter, setUnitFilter] = useState('all')
    const [propertyPrice, setPropertyPrice] = useState<number | null>(null)
    const [selectedEvent, setSelectedEvent] = useState<BookingRecord | null>(null)
    const [currentDate, setCurrentDate] = useState(() => new Date())

    const unitNameById = useMemo(() => {
        const map: Record<string, string> = {}
        units.forEach((unit) => { map[unit._id] = unit.name })
        return map
    }, [units])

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
            bookings
                .filter((booking) => unitFilter === 'all' || booking.unitId === unitFilter)
                .map((booking) => {
                    const endDate = new Date(booking.checkOut)
                    if (booking.source !== 'booking.com') {
                        endDate.setDate(endDate.getDate() - 1)
                    }
                    const unitName = booking.unitId ? unitNameById[booking.unitId] : undefined
                    return {
                        title: unitName ? `${unitName} - ${booking.guestName}` : booking.guestName,
                        start: new Date(booking.checkIn),
                        end: endDate,
                        resource: booking
                    }
                }) as CalendarEvent[],
        [bookings, unitFilter, unitNameById]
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

            const [bookingData, propertyData, unitData] = await Promise.all([
                getBookings(id),
                getProperties(),
                getUnits(id)
            ])

            setBookings(bookingData as BookingRecord[])
            setUnits(unitData)
            setUnitFilter('all')

            const property = (propertyData as PropertyRecord[]).find((item) => item._id === id)
            setPropertyPrice(property?.price ?? null)
        }

        fetchBookings()
    }, [id])

    return (
        <div className="mx-auto flex w-full max-w-[1700px] flex-col gap-4 px-4 pb-4 text-slate-900 xl:h-full xl:min-h-0 xl:flex-row">
            <div className="flex min-w-0 flex-col bg-white p-4 sm:p-3 xl:flex-1 xl:min-h-0">
                <div className="flex min-h-[400px] flex-col xl:flex-1">
                    <CustomToolbar
                        date={currentDate}
                        onNavigate={handleNavigate}
                        units={units}
                        selectedUnitId={unitFilter}
                        onUnitChange={setUnitFilter}
                    />
                    <div className="h-[420px] xl:h-auto xl:flex-1 xl:min-h-0">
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
                            style={{ height: '100%' }}
                        />
                    </div>
                </div>
            </div>

            <aside className="w-full space-y-4 bg-white p-4 sm:p-5 xl:sticky xl:top-4 xl:w-[520px]">
                <div className=" border border-slate-200 bg-slate-50 p-4">
                    <label className="mb-2 block text-sm font-medium text-slate-700">
                        Guest name
                    </label>
                    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600">
                        {selectedEvent?.guestName ?? 'No booking selected'}
                    </div>

                    {units.length > 0 && (
                        <>
                            <label className="mb-2 mt-4 block text-sm font-medium text-slate-700">
                                Unit
                            </label>
                            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600">
                                {selectedEvent?.unitId ? (unitNameById[selectedEvent.unitId] ?? 'Unassigned') : selectedEvent ? 'Unassigned' : 'Select a booking'}
                            </div>
                        </>
                    )}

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

                <div className=" border border-slate-200 p-4 space-y-4 text-sm text-slate-700">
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
            </aside>
        </div>
    )
}

export default CalendarPage
