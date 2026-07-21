import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import { CalendarClock, Users, CalendarDays, Lock, Trash2 } from 'lucide-react';
import { createBooking, deleteBooking, getBooking, getBookings, updateBooking } from '../services/bookingService';
import { getProperties } from '../../properties/services/propertyService';
import { getUnits, type Unit } from '../../properties/services/unitService';
import CountryPhoneField from '../components/CountryPhoneField';
import { countries, DEFAULT_COUNTRY_CODE } from '../../../shared/constants/countries';
import { currencies, DEFAULT_CURRENCY_CODE } from '../constants/currencies';
import Timeline, { type TimelineStep } from '../../../shared/components/Timeline';
import InvoiceHistoryCard from '../../invoices/components/InvoiceHistoryCard';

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
    status: 'Confirmed',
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
    const { id, bookingId } = useParams();
    const isPropertyLocked = Boolean(id);
    const isEditMode = Boolean(bookingId);
    // While an existing booking's unitId is being restored, holds that value
    // (possibly '') until the property's units have finished loading and it
    // can actually be applied - otherwise the "clear unit on property change"
    // and "auto-select the sole unit" effects below would stomp it first.
    const [pendingUnitId, setPendingUnitId] = useState<string | null>(null);
    const [bookingLoading, setBookingLoading] = useState(isEditMode);
    const [deleting, setDeleting] = useState(false);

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
        if (!bookingId) return;
        let cancelled = false;

        const loadBooking = async () => {
            setBookingLoading(true);
            const booking = await getBooking(bookingId);
            if (cancelled) return;

            const country = countries.find((c) => c.code === booking.guestCountry)
                ?? countries.find((c) => c.code === DEFAULT_COUNTRY_CODE)!;
            const rawPhone: string = booking.guestPhone ?? '';
            const localPhone = rawPhone.startsWith(country.dialCode)
                ? rawPhone.slice(country.dialCode.length).trim()
                : rawPhone;

            setForm({
                propertyId: booking.propertyId ?? '',
                unitId: '',
                guestName: booking.guestName ?? '',
                guestEmail: booking.guestEmail ?? '',
                guestCountry: booking.guestCountry || DEFAULT_COUNTRY_CODE,
                guestPhone: localPhone,
                guests: booking.guests !== undefined && booking.guests !== null ? String(booking.guests) : '',
                checkIn: booking.checkIn ? String(booking.checkIn).slice(0, 10) : '',
                checkOut: booking.checkOut ? String(booking.checkOut).slice(0, 10) : '',
                pricePerNight: booking.pricePerNight !== undefined && booking.pricePerNight !== null ? String(booking.pricePerNight) : '',
                currency: booking.currency || DEFAULT_CURRENCY_CODE,
                source: booking.source || 'Manual',
                status: booking.status || 'Confirmed',
                advancePayment: booking.advancePayment !== undefined && booking.advancePayment !== null ? String(booking.advancePayment) : '',
                advancePaymentDate: booking.advancePaymentDate ? String(booking.advancePaymentDate).slice(0, 10) : '',
                notes: booking.notes || '',
            });
            // Applied once the relevant property's units have loaded - see the
            // pendingUnitId effect below.
            setPendingUnitId(booking.unitId ?? '');
            setBookingLoading(false);
        };

        loadBooking();
        return () => {
            cancelled = true;
        };
    }, [bookingId]);

    // True for the entire window an existing booking's own data is being
    // fetched and applied - from the moment edit mode mounts (bookingLoading
    // starts true) through the unit-restore finishing (pendingUnitId back to
    // null). pendingUnitId alone isn't enough: it's also null before the
    // booking fetch has even started, so relying on it alone left a gap right
    // at mount where the property's units (which can finish loading first,
    // independently of the booking fetch) could still fill in the *unit's*
    // default price/currency before the booking's own saved values ever
    // arrived - clobbering them once the two setForm calls landed in the
    // "wrong" order.
    const isRestoringExistingBooking = isEditMode && (bookingLoading || pendingUnitId !== null);

    useEffect(() => {
        // Don't clobber the booking's saved currency while it's still being
        // restored. Deliberately NOT keyed on isRestoringExistingBooking (only
        // read here, not listed as a dep) - unlike the price/unit effects
        // below, this one has no "already has a value" secondary guard, so if
        // it were also re-triggered by isRestoringExistingBooking flipping
        // false at the end of a restore, it would immediately re-derive from
        // guestCountry and stomp a manually-picked, non-default currency the
        // booking was actually saved with (e.g. LKR for an Italy-based guest).
        // Only a genuine change to guestCountry itself should ever re-derive.
        if (isRestoringExistingBooking) return;
        setForm((prev) => ({
            ...prev,
            currency: prev.guestCountry === DEFAULT_COUNTRY_CODE ? DEFAULT_CURRENCY_CODE : 'USD',
        }));
        // eslint-disable-next-line react-hooks/exhaustive-deps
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
        if (isRestoringExistingBooking) return; // let the edit-mode restore below win instead
        if (activeUnits.length === 1 && !form.unitId) {
            setForm((prev) => ({ ...prev, unitId: activeUnits[0]._id }));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeUnits, isRestoringExistingBooking]);

    // Restores the booking's original unit once its property's units have
    // actually finished loading - runs after the effects above so it wins if
    // they also touched form.unitId in the same flush.
    useEffect(() => {
        if (pendingUnitId === null || unitsLoading) return;
        setForm((prev) => ({ ...prev, unitId: pendingUnitId }));
        setPendingUnitId(null);
    }, [pendingUnitId, unitsLoading]);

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
        // Also skip while restoring an existing booking - its own saved price
        // (however it compares to the unit's current default) always wins;
        // see isRestoringExistingBooking above for why pendingUnitId alone
        // isn't a wide enough guard for this.
        if (isRestoringExistingBooking || unitsLoading || form.pricePerNight !== '') return;
        if (unitsRequired && !form.unitId) return; // still waiting for the user to pick one
        const effectiveUnit = form.unitId
            ? units.find((u) => u._id === form.unitId)
            : (activeUnits.length === 1 ? activeUnits[0] : undefined);
        const fallbackPrice = effectiveUnit?.pricePerNight ?? selectedProperty?.price;
        if (fallbackPrice !== undefined) {
            setForm((prev) => ({ ...prev, pricePerNight: String(fallbackPrice) }));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [form.unitId, units, activeUnits, unitsLoading, selectedProperty, unitsRequired, isRestoringExistingBooking]);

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
        { label: isEditMode ? 'Edit Booking' : 'Create Booking', subLabel: 'In Progress', state: 'current' },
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

        const payload = {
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
        };

        const invoiceState = {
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
        };

        try {
            if (isEditMode && bookingId) {
                await updateBooking(bookingId, payload);

                const wantsNewInvoice = window.confirm(
                    'Booking updated. Create a new invoice reflecting these changes?'
                );
                if (wantsNewInvoice) {
                    const invoicePath = id
                        ? `/properties/${id}/bookings/${bookingId}/invoice`
                        : `/bookings/${bookingId}/invoice`;
                    navigate(invoicePath, { state: invoiceState });
                } else {
                    navigate(id ? `/properties/${id}/bookings` : '/bookings');
                }
                return;
            }

            const createdBooking = await createBooking(payload);

            const invoicePath = id
                ? `/properties/${id}/bookings/${createdBooking._id}/invoice`
                : `/bookings/${createdBooking._id}/invoice`;

            navigate(invoicePath, { state: invoiceState });
        } catch (error) {
            if (axios.isAxiosError(error) && error.response?.status === 409) {
                setMessage({ type: 'error', text: error.response.data?.message ?? 'This unit is already booked for those dates.' });
            } else {
                setMessage({ type: 'error', text: `Error ${isEditMode ? 'updating' : 'creating'} booking. Please try again.` });
            }
        } finally {
            setSubmitting(false);
        }
    };

    const handleDelete = async () => {
        if (!bookingId) return;
        if (!window.confirm('Delete this booking? This cannot be undone.')) return;

        setDeleting(true);
        try {
            await deleteBooking(bookingId);
            navigate(id ? `/properties/${id}/bookings` : '/bookings');
        } catch (error) {
            setMessage({ type: 'error', text: 'Error deleting booking. Please try again.' });
            setDeleting(false);
        }
    };

    if (loading || bookingLoading) return <div className="p-4 text-muted-foreground">Loading bookings...</div>;

    return (
        <div className="bg-card px-4 py-3 space-y-6 w-full sm:px-6">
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
                <form onSubmit={handleSubmit} className="flex-1 min-w-0 border border-border p-6 space-y-4">
                    <div className="space-y-1">
                        <label className="text-sm font-medium text-foreground">Property</label>
                        {isPropertyLocked ? (
                            <div className="flex items-center gap-2 w-full rounded-lg border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">
                                <Lock className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                {selectedProperty?.title ?? 'Loading property...'}
                            </div>
                        ) : (
                            <select
                                value={form.propertyId}
                                onChange={(e) => handleChange('propertyId', e.target.value)}
                                required
                                className="w-full rounded-lg border border-input px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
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
                                <label className="text-sm font-medium text-foreground">Unit *</label>
                                <select
                                    value={form.unitId}
                                    onChange={(e) => handleChange('unitId', e.target.value)}
                                    required
                                    disabled={!relevantPropertyId || unitsLoading}
                                    className="w-full rounded-lg border border-input px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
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
                            <label className="text-sm font-medium text-foreground">Guest Name *</label>
                            <input
                                type="text"
                                value={form.guestName}
                                onChange={(e) => handleChange('guestName', e.target.value)}
                                required
                                className="w-full rounded-lg border border-input px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-foreground">Guest Email</label>
                            <input
                                type="email"
                                value={form.guestEmail}
                                onChange={(e) => handleChange('guestEmail', e.target.value)}
                                className="w-full rounded-lg border border-input px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                            />
                        </div>

                        <CountryPhoneField
                            countryCode={form.guestCountry}
                            phone={form.guestPhone}
                            onCountryChange={(code) => handleChange('guestCountry', code)}
                            onPhoneChange={(value) => handleChange('guestPhone', value)}
                        />

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-foreground">Number of Guests</label>
                            <input
                                type="number"
                                min={1}
                                value={form.guests}
                                onChange={(e) => handleChange('guests', e.target.value)}
                                className="w-full rounded-lg border border-input px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-foreground">Check In *</label>
                            <input
                                type="date"
                                value={form.checkIn}
                                onChange={(e) => handleChange('checkIn', e.target.value)}
                                required
                                className="w-full rounded-lg border border-input px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-foreground">Check Out *</label>
                            <input
                                type="date"
                                value={form.checkOut}
                                onChange={(e) => handleChange('checkOut', e.target.value)}
                                required
                                className="w-full rounded-lg border border-input px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-foreground">Price per Night</label>
                            <div className="flex rounded-lg border border-input focus-within:ring-2 focus-within:ring-ring">
                                <select
                                    value={form.currency}
                                    onChange={(e) => handleChange('currency', e.target.value)}
                                    className="rounded-l-lg border-r border-input bg-muted px-2 text-sm text-muted-foreground outline-none"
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
                                    className="w-full rounded-r-lg px-3 py-2 text-sm text-foreground outline-none"
                                />
                            </div>
                        </div>

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-foreground">Source</label>
                            <select
                                value={form.source}
                                onChange={(e) => handleChange('source', e.target.value)}
                                className="w-full rounded-lg border border-input px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                            >
                                <option value="Manual">Manual</option>
                                <option value="Booking.com">Booking.com</option>
                                <option value="Airbnb">Airbnb</option>
                                <option value="Walk-in">Walk-in</option>
                            </select>
                        </div>

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-foreground">Status</label>
                            <select
                                value={form.status}
                                onChange={(e) => handleChange('status', e.target.value)}
                                className="w-full rounded-lg border border-input px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                            >
                                <option value="Confirmed">Confirmed</option>
                                <option value="Pending">Pending</option>
                            </select>
                        </div>

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-foreground">Advance Payment</label>
                            <div
                                className={[
                                    'flex rounded-lg border border-input focus-within:ring-2 focus-within:ring-ring',
                                    !isAdvanceUnlocked ? "bg-muted" : "",
                                ].join(' ')}
                            >
                                <span className="flex items-center rounded-l-lg border-r border-input bg-muted px-2 text-sm text-muted-foreground">
                                    {form.currency}
                                </span>
                                <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    disabled={!isAdvanceUnlocked}
                                    value={form.advancePayment}
                                    onChange={(e) => handleChange('advancePayment', e.target.value)}
                                    className="w-full rounded-r-lg px-3 py-2 text-sm text-foreground outline-none disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
                                />
                            </div>
                        </div>

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-foreground">Advance Payment Date</label>
                            <input
                                type="date"
                                disabled={!isAdvanceUnlocked}
                                value={form.advancePaymentDate}
                                onChange={(e) => handleChange('advancePaymentDate', e.target.value)}
                                className="w-full rounded-lg border border-input px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
                            />
                        </div>
                    </div>

                    <div className="space-y-1">
                        <label className="text-sm font-medium text-foreground">Special Notes</label>
                        <textarea
                            value={form.notes}
                            onChange={(e) => handleChange('notes', e.target.value)}
                            rows={2}
                            className="w-full rounded-lg border border-input px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                    </div>

                    <div className="flex items-center justify-end gap-3">
                        {isEditMode && (
                            <button
                                type="button"
                                onClick={handleDelete}
                                disabled={deleting || submitting}
                                className="flex items-center gap-1.5 rounded-lg border border-destructive px-4 py-2 text-sm font-semibold text-destructive shadow-sm hover:bg-destructive/10 disabled:opacity-50"
                            >
                                <Trash2 className="h-4 w-4" />
                                {deleting ? 'Deleting...' : 'Delete Booking'}
                            </button>
                        )}
                        <button
                            type="submit"
                            disabled={submitting || deleting}
                            className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 disabled:opacity-50"
                        >
                            {submitting ? (isEditMode ? 'Saving...' : 'Creating...') : isEditMode ? 'Save Changes' : 'Create Booking'}
                        </button>
                    </div>
                </form>

                <aside className="w-full xl:w-72 shrink-0 space-y-4">
                    <div className=" border border-border p-4 space-y-3">
                        <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                            <CalendarClock className="h-4 w-4 text-muted-foreground" />
                            Upcoming Bookings
                        </p>

                        {!relevantPropertyId ? (
                            <p className="text-xs text-muted-foreground">Select a property to see its bookings.</p>
                        ) : bookingsLoading ? (
                            <p className="text-xs text-muted-foreground">Loading...</p>
                        ) : sortedBookings.length === 0 ? (
                            <p className="text-xs text-muted-foreground">No bookings yet for this property.</p>
                        ) : (
                            <ul className="space-y-2 max-h-64 overflow-y-auto pr-1">
                                {sortedBookings.slice(0, 5).map((booking) => (
                                    <li key={booking._id} className="flex items-center justify-between gap-2 text-xs">
                                        <div className="min-w-0">
                                            <p className="truncate font-medium text-foreground">{booking.guestName}</p>
                                            <p className="text-muted-foreground">
                                                {formatDate(booking.checkIn)} - {formatDate(booking.checkOut)}
                                            </p>
                                        </div>
                                        <span
                                            className={[
                                                'shrink-0 rounded-full px-2 py-0.5 font-medium',
                                                statusStyles[booking.status] ?? 'bg-muted text-muted-foreground',
                                            ].join(' ')}
                                        >
                                            {booking.status}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                        {sortedBookings.length > 6 && (
                            <p className="text-xs text-muted-foreground">+{sortedBookings.length - 6} more</p>
                        )}
                    </div>

                    {isEditMode && bookingId && <InvoiceHistoryCard bookingId={bookingId} />}

                    <div className="rounded-lg border border-border p-4 space-y-3">
                        <p className="text-sm font-semibold text-foreground">Booking Summary</p>

                        <div className="flex items-center justify-between text-sm text-muted-foreground">
                            <span className="flex items-center gap-1.5"><CalendarDays className="h-4 w-4 text-muted-foreground" /> Nights</span>
                            <span>{nights || '-'}</span>
                        </div>
                        <div className="flex items-center justify-between text-sm text-muted-foreground">
                            <span className="flex items-center gap-1.5"><Users className="h-4 w-4 text-muted-foreground" /> Guests</span>
                            <span>{form.guests || '-'}</span>
                        </div>

                        <div className="border-t border-border pt-3 space-y-1.5">
                            <div className="flex items-center justify-between text-xs text-muted-foreground">
                                <span>Subtotal ({form.pricePerNight} x {nights})</span>
                                <span>{currencySymbol} {subtotal.toFixed(2)}</span>
                            </div>
                            <div className="flex items-center justify-between text-xs text-muted-foreground">
                                <span>Advance Payment</span>
                                <span>{advancePaymentAmount > 0 ? `- ${currencySymbol} ${advancePaymentAmount.toFixed(2)}` : '-'}</span>
                            </div>
                            <div className="flex items-center justify-between text-sm font-semibold text-foreground">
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
