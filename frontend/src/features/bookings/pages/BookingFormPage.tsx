import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import { CalendarClock, Users, CalendarDays, Lock } from 'lucide-react';
import { createBooking, getBookings } from '../services/bookingService';
import { getProperties } from '../../properties/services/propertyService';
import { getUnits, type Unit } from '../../properties/services/unitService';
import CountryPhoneField from '../components/CountryPhoneField';
import { countries, DEFAULT_COUNTRY_CODE } from '../../../shared/constants/countries';
import { currencies, DEFAULT_CURRENCY_CODE } from '../constants/currencies';
import Timeline, { type TimelineStep } from '../../../shared/components/Timeline';

type Property = {
    _id: string;
    title: string;
    location: string;
    price?: number;
    rating?: number;
    type?: string;
    images?: string[];
};

type Booking = {
    _id: string;
    propertyId: string;
    guestName: string;
    checkIn: string;
    checkOut: string;
    source: string;
    status: string;
};

const initialForm = {
    propertyId: '',
    unitId: '',
    guestName: '',
    guestEmail: '',
    guestCountry: DEFAULT_COUNTRY_CODE,
    guestPhone: '',
    guests: '',
    checkIn: '',
    checkOut: '',
    pricePerNight: '',
    currency: DEFAULT_CURRENCY_CODE,
    source: 'Manual',
    status: 'Pending',
    advancePayment: '',
    advancePaymentDate: '',
    notes: '',
};

const statusStyles: Record<string, string> = {
    Confirmed: 'bg-emerald-50 text-emerald-700',
    Pending: 'bg-amber-50 text-amber-700',
    Cancelled: 'bg-red-50 text-red-700',
};

const formatDate = (value: string) =>
    new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(new Date(value));

function BookingFormPage() {
    const [properties, setProperties] = useState<Property[]>([]);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [form, setForm] = useState(initialForm);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [existingBookings, setExistingBookings] = useState<Booking[]>([]);
    const [bookingsLoading, setBookingsLoading] = useState(false);
    const [units, setUnits] = useState<Unit[]>([]);
    const [unitsLoading, setUnitsLoading] = useState(false);
    const navigate = useNavigate();
    const { id } = useParams();
    const isPropertyLocked = Boolean(id);

    useEffect(() => {
        const load = async () => {
            setLoading(true);
            const propertyData = await getProperties();
            setProperties(propertyData);
            setLoading(false);
        };

        load();
    }, []);

    useEffect(() => {
        if (id) {
            setForm((prev) => ({ ...prev, propertyId: id }));
        }
    }, [id]);

    useEffect(() => {
        setForm((prev) => ({
            ...prev,
            currency: prev.guestCountry === DEFAULT_COUNTRY_CODE ? DEFAULT_CURRENCY_CODE : 'USD',
        }));
    }, [form.guestCountry]);

    const relevantPropertyId = id ?? form.propertyId;

    useEffect(() => {
        const loadBookings = async () => {
            if (!relevantPropertyId) {
                setExistingBookings([]);
                return;
            }
            setBookingsLoading(true);
            const data = await getBookings(relevantPropertyId);
            setExistingBookings(data);
            setBookingsLoading(false);
        };

        loadBookings();
    }, [relevantPropertyId]);

    useEffect(() => {
        // Clear any unit selected for a previously-chosen property so a stale
        // unitId can't be submitted against the newly-selected property.
        setForm((prev) => ({ ...prev, unitId: '' }));

        const loadUnits = async () => {
            if (!relevantPropertyId) {
                setUnits([]);
                return;
            }
            setUnitsLoading(true);
            const data = await getUnits(relevantPropertyId);
            setUnits(data);
            setUnitsLoading(false);
        };

        loadUnits();
    }, [relevantPropertyId]);

    const activeUnits = useMemo(() => units.filter((u) => u.status === 'Active'), [units]);

    useEffect(() => {
        if (activeUnits.length === 1 && !form.unitId) {
            setForm((prev) => ({ ...prev, unitId: activeUnits[0]._id }));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeUnits]);

    const sortedBookings = useMemo(
        () => [...existingBookings].sort((a, b) => new Date(a.checkIn).getTime() - new Date(b.checkIn).getTime()),
        [existingBookings]
    );

    const selectedProperty = useMemo(
        () => properties.find((p) => p._id === form.propertyId),
        [properties, form.propertyId]
    );

    // A dropdown is only needed when there's an actual choice to make - a
    // single-unit property (including villas/bungalows, which now always get
    // exactly one "Whole Property" unit) auto-selects silently via the effect
    // above, and a legacy property with zero units simply has no unit to pick.
    const unitsRequired = activeUnits.length > 1;

    // Price now lives per-unit, so this fires once a unit resolves rather
    // than as soon as a property is picked. Derives the "effective" unit
    // directly (form.unitId if chosen, else the sole active unit when there's
    // only one) instead of waiting on the separate auto-select effect's
    // setState to land first - the two effects can run in the same flush
    // pass with form.unitId still stale, which would otherwise let this
    // effect apply the property-level fallback before the per-unit price is
    // ever considered, permanently blocking it via the pricePerNight==='' guard.
    // Falls back to the property's own (legacy) price when the resolved unit
    // has none of its own - every unit created before per-unit pricing
    // existed has no pricePerNight, so without this fallback those properties
    // would autofill to an empty price.
    useEffect(() => {
        if (unitsLoading || form.pricePerNight !== '') return;
        if (unitsRequired && !form.unitId) return; // still waiting for the user to pick one
        const effectiveUnit = form.unitId
            ? units.find((u) => u._id === form.unitId)
            : (activeUnits.length === 1 ? activeUnits[0] : undefined);
        const fallbackPrice = effectiveUnit?.pricePerNight ?? selectedProperty?.price;
        if (fallbackPrice !== undefined) {
            setForm((prev) => ({ ...prev, pricePerNight: String(fallbackPrice) }));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [form.unitId, units, activeUnits, unitsLoading, selectedProperty, unitsRequired]);

    const nights = useMemo(() => {
        if (!form.checkIn || !form.checkOut) return 0;
        const inDate = new Date(form.checkIn);
        const outDate = new Date(form.checkOut);
        const diff = Math.round((outDate.getTime() - inDate.getTime()) / (1000 * 60 * 60 * 24));
        return diff > 0 ? diff : 0;
    }, [form.checkIn, form.checkOut]);

    const subtotal = useMemo(() => {
        const rate = Number(form.pricePerNight) || 0;
        return nights * rate;
    }, [form.pricePerNight, nights]);

    const advancePaymentAmount = useMemo(
        () => Number(form.advancePayment) || 0,
        [form.advancePayment]
    );

    const balanceDue = useMemo(
        () => subtotal - advancePaymentAmount,
        [subtotal, advancePaymentAmount]
    );

    const currencySymbol = useMemo(
        () => currencies.find((c) => c.code === form.currency)?.symbol ?? form.currency,
        [form.currency]
    );

    const isAdvanceUnlocked = form.status === 'Confirmed';

    const timelineSteps: TimelineStep[] = [
        { label: 'Create Booking', subLabel: 'In Progress', state: 'current' },
        { label: form.status === 'Confirmed' ? 'Create Invoice' : 'Create Proforma Invoice', state: 'upcoming' },
        { label: 'Send to WhatsApp', state: 'upcoming' },
    ];

    const handleChange = (field: keyof typeof initialForm, value: string) => {
        setForm((prev) => ({ ...prev, [field]: value }));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form.propertyId || (unitsRequired && !form.unitId) || !form.guestName || !form.checkIn || !form.checkOut) {
            setMessage({ type: 'error', text: 'Please fill in all required fields, including a unit.' });
            return;
        }

        setSubmitting(true);
        setMessage(null);

        const dialCode = countries.find((c) => c.code === form.guestCountry)?.dialCode ?? '';
        const fullGuestPhone = form.guestPhone ? `${dialCode} ${form.guestPhone}` : form.guestPhone;
        const advancePaymentValue = isAdvanceUnlocked && form.advancePayment ? Number(form.advancePayment) : undefined;
        const advancePaymentDateValue = isAdvanceUnlocked && form.advancePaymentDate ? form.advancePaymentDate : undefined;
        const selectedUnitName = units.find((u) => u._id === form.unitId)?.name ?? '';

        try {
            const createdBooking = await createBooking({
                propertyId: form.propertyId,
                unitId: form.unitId || undefined,
                guestName: form.guestName,
                guestEmail: form.guestEmail,
                guestCountry: form.guestCountry,
                guestPhone: fullGuestPhone,
                guests: form.guests ? Number(form.guests) : undefined,
                checkIn: form.checkIn,
                checkOut: form.checkOut,
                pricePerNight: form.pricePerNight ? Number(form.pricePerNight) : undefined,
                currency: form.currency,
                source: form.source,
                status: form.status,
                advancePayment: advancePaymentValue,
                advancePaymentDate: advancePaymentDateValue,
                notes: form.notes,
                totalPrice: subtotal,
            });

            const invoicePath = id
                ? `/properties/${id}/bookings/${createdBooking._id}/invoice`
                : `/bookings/${createdBooking._id}/invoice`;

            navigate(invoicePath, {
                state: {
                    propertyId: form.propertyId,
                    unitId: form.unitId,
                    unitName: selectedUnitName,
                    guestName: form.guestName,
                    guestEmail: form.guestEmail,
                    guestPhone: fullGuestPhone,
                    guests: form.guests ? Number(form.guests) : 0,
                    propertyTitle: selectedProperty?.title ?? '',
                    checkIn: form.checkIn,
                    checkOut: form.checkOut,
                    nights,
                    pricePerNight: Number(form.pricePerNight) || 0,
                    currency: form.currency,
                    currencySymbol,
                    subtotal,
                    advancePayment: advancePaymentValue ?? 0,
                    advancePaymentDate: advancePaymentDateValue ?? '',
                    balanceDue,
                    status: form.status,
                    notes: form.notes,
                },
            });
        } catch (error) {
            if (axios.isAxiosError(error) && error.response?.status === 409) {
                setMessage({ type: 'error', text: error.response.data?.message ?? 'This unit is already booked for those dates.' });
            } else {
                setMessage({ type: 'error', text: 'Error creating booking. Please try again.' });
            }
        } finally {
            setSubmitting(false);
        }
    };

    if (loading) return <div className="p-4 text-slate-500">Loading bookings...</div>;

    return (
        <div className="bg-white px-4 py-3 space-y-6 w-full sm:px-6">
            <Timeline steps={timelineSteps} />

            {message && (
                <div
                    className={[
                        'border px-4 py-3 text-sm',
                        message.type === 'success'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-red-200 bg-red-50 text-red-700',
                    ].join(' ')}
                >
                    {message.text}
                </div>
            )}

            <div className="flex flex-col xl:flex-row gap-6 w-full">
                <form onSubmit={handleSubmit} className="flex-1 min-w-0 border border-slate-200 p-6 space-y-4">
                    <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Property</label>
                        {isPropertyLocked ? (
                            <div className="flex items-center gap-2 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
                                <Lock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                {selectedProperty?.title ?? 'Loading property...'}
                            </div>
                        ) : (
                            <select
                                value={form.propertyId}
                                onChange={(e) => handleChange('propertyId', e.target.value)}
                                required
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            >
                                <option value="">Select a property</option>
                                {properties.map((p) => (
                                    <option key={p._id} value={p._id}>{p.title}</option>
                                ))}
                            </select>
                        )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {unitsRequired && (
                            <div className="space-y-1">
                                <label className="text-sm font-medium text-slate-700">Unit *</label>
                                <select
                                    value={form.unitId}
                                    onChange={(e) => handleChange('unitId', e.target.value)}
                                    required
                                    disabled={!relevantPropertyId || unitsLoading}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                                >
                                    <option value="">
                                        {!relevantPropertyId ? 'Select a property first' : unitsLoading ? 'Loading units...' : activeUnits.length === 0 ? 'No units available' : 'Select a unit'}
                                    </option>
                                    {activeUnits.map((unit) => (
                                        <option key={unit._id} value={unit._id}>{unit.name}</option>
                                    ))}
                                </select>
                            </div>
                        )}

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-slate-700">Guest Name *</label>
                            <input
                                type="text"
                                value={form.guestName}
                                onChange={(e) => handleChange('guestName', e.target.value)}
                                required
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-slate-700">Guest Email</label>
                            <input
                                type="email"
                                value={form.guestEmail}
                                onChange={(e) => handleChange('guestEmail', e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                        </div>

                        <CountryPhoneField
                            countryCode={form.guestCountry}
                            phone={form.guestPhone}
                            onCountryChange={(code) => handleChange('guestCountry', code)}
                            onPhoneChange={(value) => handleChange('guestPhone', value)}
                        />

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-slate-700">Number of Guests</label>
                            <input
                                type="number"
                                min={1}
                                value={form.guests}
                                onChange={(e) => handleChange('guests', e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-slate-700">Check In *</label>
                            <input
                                type="date"
                                value={form.checkIn}
                                onChange={(e) => handleChange('checkIn', e.target.value)}
                                required
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-slate-700">Check Out *</label>
                            <input
                                type="date"
                                value={form.checkOut}
                                onChange={(e) => handleChange('checkOut', e.target.value)}
                                required
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-slate-700">Price per Night</label>
                            <div className="flex rounded-lg border border-slate-300 focus-within:ring-2 focus-within:ring-emerald-500">
                                <select
                                    value={form.currency}
                                    onChange={(e) => handleChange('currency', e.target.value)}
                                    className="rounded-l-lg border-r border-slate-300 bg-slate-50 px-2 text-sm text-slate-600 outline-none"
                                >
                                    {currencies.map((c) => (
                                        <option key={c.code} value={c.code}>{c.code}</option>
                                    ))}
                                </select>
                                <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    value={form.pricePerNight}
                                    onChange={(e) => handleChange('pricePerNight', e.target.value)}
                                    className="w-full rounded-r-lg px-3 py-2 text-sm text-slate-700 outline-none"
                                />
                            </div>
                        </div>

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-slate-700">Source</label>
                            <select
                                value={form.source}
                                onChange={(e) => handleChange('source', e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            >
                                <option value="Manual">Manual</option>
                                <option value="Booking.com">Booking.com</option>
                                <option value="Airbnb">Airbnb</option>
                                <option value="Walk-in">Walk-in</option>
                            </select>
                        </div>

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-slate-700">Status</label>
                            <select
                                value={form.status}
                                onChange={(e) => handleChange('status', e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            >
                                <option value="Confirmed">Confirmed</option>
                                <option value="Pending">Pending</option>
                                <option value="Cancelled">Cancelled</option>
                            </select>
                        </div>

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-slate-700">Advance Payment</label>
                            <div
                                className={[
                                    'flex rounded-lg border border-slate-300 focus-within:ring-2 focus-within:ring-emerald-500',
                                    !isAdvanceUnlocked ? 'bg-slate-100' : '',
                                ].join(' ')}
                            >
                                <span className="flex items-center rounded-l-lg border-r border-slate-300 bg-slate-50 px-2 text-sm text-slate-600">
                                    {form.currency}
                                </span>
                                <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    disabled={!isAdvanceUnlocked}
                                    value={form.advancePayment}
                                    onChange={(e) => handleChange('advancePayment', e.target.value)}
                                    className="w-full rounded-r-lg px-3 py-2 text-sm text-slate-700 outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                                />
                            </div>
                        </div>

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-slate-700">Advance Payment Date</label>
                            <input
                                type="date"
                                disabled={!isAdvanceUnlocked}
                                value={form.advancePaymentDate}
                                onChange={(e) => handleChange('advancePaymentDate', e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                            />
                        </div>
                    </div>

                    <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Special Notes</label>
                        <textarea
                            value={form.notes}
                            onChange={(e) => handleChange('notes', e.target.value)}
                            rows={2}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                    </div>

                    <div className="flex justify-end">
                        <button
                            type="submit"
                            disabled={submitting}
                            className="rounded-lg bg-emerald-500 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-600 disabled:opacity-50"
                        >
                            {submitting ? 'Creating...' : 'Create Booking'}
                        </button>
                    </div>
                </form>

                <aside className="w-full xl:w-72 shrink-0 space-y-4">
                    <div className=" border border-slate-200 p-4 space-y-3">
                        <p className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                            <CalendarClock className="h-4 w-4 text-slate-400" />
                            Upcoming Bookings
                        </p>

                        {!relevantPropertyId ? (
                            <p className="text-xs text-slate-400">Select a property to see its bookings.</p>
                        ) : bookingsLoading ? (
                            <p className="text-xs text-slate-400">Loading...</p>
                        ) : sortedBookings.length === 0 ? (
                            <p className="text-xs text-slate-400">No bookings yet for this property.</p>
                        ) : (
                            <ul className="space-y-2 max-h-64 overflow-y-auto pr-1">
                                {sortedBookings.slice(0, 5).map((booking) => (
                                    <li key={booking._id} className="flex items-center justify-between gap-2 text-xs">
                                        <div className="min-w-0">
                                            <p className="truncate font-medium text-slate-700">{booking.guestName}</p>
                                            <p className="text-slate-400">
                                                {formatDate(booking.checkIn)} - {formatDate(booking.checkOut)}
                                            </p>
                                        </div>
                                        <span
                                            className={[
                                                'shrink-0 rounded-full px-2 py-0.5 font-medium',
                                                statusStyles[booking.status] ?? 'bg-slate-100 text-slate-600',
                                            ].join(' ')}
                                        >
                                            {booking.status}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                        {sortedBookings.length > 6 && (
                            <p className="text-xs text-slate-400">+{sortedBookings.length - 6} more</p>
                        )}
                    </div>

                    <div className="rounded-lg border border-slate-200 p-4 space-y-3">
                        <p className="text-sm font-semibold text-slate-900">Booking Summary</p>

                        <div className="flex items-center justify-between text-sm text-slate-600">
                            <span className="flex items-center gap-1.5"><CalendarDays className="h-4 w-4 text-slate-400" /> Nights</span>
                            <span>{nights || '-'}</span>
                        </div>
                        <div className="flex items-center justify-between text-sm text-slate-600">
                            <span className="flex items-center gap-1.5"><Users className="h-4 w-4 text-slate-400" /> Guests</span>
                            <span>{form.guests || '-'}</span>
                        </div>

                        <div className="border-t border-slate-100 pt-3 space-y-1.5">
                            <div className="flex items-center justify-between text-xs text-slate-400">
                                <span>Subtotal ({form.pricePerNight} x {nights})</span>
                                <span>{currencySymbol} {subtotal.toFixed(2)}</span>
                            </div>
                            <div className="flex items-center justify-between text-xs text-slate-400">
                                <span>Advance Payment</span>
                                <span>{advancePaymentAmount > 0 ? `- ${currencySymbol} ${advancePaymentAmount.toFixed(2)}` : '-'}</span>
                            </div>
                            <div className="flex items-center justify-between text-sm font-semibold text-slate-900">
                                <span>Balance Due</span>
                                <span className="text-emerald-600">{currencySymbol} {balanceDue.toFixed(2)}</span>
                            </div>
                        </div>
                    </div>
                </aside>
            </div>
        </div>
    );
}

export default BookingFormPage;
