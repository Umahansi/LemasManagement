import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarPlus, MapPin, Star, Users, CalendarDays, Info, Home } from 'lucide-react';
import { createBooking } from '../services/bookingService';
import { getProperties } from '../services/propertyService';

type Property = {
    _id: string;
    title: string;
    location: string;
    price: number;
    rating?: number;
    type?: string;
    images?: string[];
};

const initialForm = {
    propertyId: '',
    guestName: '',
    guestEmail: '',
    guestPhone: '',
    guests: '',
    checkIn: '',
    checkOut: '',
    source: 'Manual',
    status: 'Pending',
    notes: '',
};

function BookingFormPage() {
    const [properties, setProperties] = useState<Property[]>([]);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [form, setForm] = useState(initialForm);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const navigate = useNavigate();

    useEffect(() => {
        const load = async () => {
            setLoading(true);
            const propertyData = await getProperties();
            setProperties(propertyData);
            setLoading(false);
        };

        load();
    }, []);

    const selectedProperty = useMemo(
        () => properties.find((p) => p._id === form.propertyId),
        [properties, form.propertyId]
    );

    const nights = useMemo(() => {
        if (!form.checkIn || !form.checkOut) return 0;
        const inDate = new Date(form.checkIn);
        const outDate = new Date(form.checkOut);
        const diff = Math.round((outDate.getTime() - inDate.getTime()) / (1000 * 60 * 60 * 24));
        return diff > 0 ? diff : 0;
    }, [form.checkIn, form.checkOut]);

    const totalPrice = useMemo(() => {
        if (!selectedProperty) return 0;
        return nights * selectedProperty.price;
    }, [selectedProperty, nights]);

    const handleChange = (field: keyof typeof initialForm, value: string) => {
        setForm((prev) => ({ ...prev, [field]: value }));
    };

    const resetForm = () => setForm(initialForm);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form.propertyId || !form.guestName || !form.checkIn || !form.checkOut) {
            setMessage({ type: 'error', text: 'Please fill in all required fields.' });
            return;
        }

        setSubmitting(true);
        setMessage(null);

        try {
            await createBooking({
                propertyId: form.propertyId,
                guestName: form.guestName,
                guestEmail: form.guestEmail,
                guestPhone: form.guestPhone,
                guests: form.guests ? Number(form.guests) : undefined,
                checkIn: form.checkIn,
                checkOut: form.checkOut,
                source: form.source,
                status: form.status,
                notes: form.notes,
                totalPrice,
            });
            navigate('/bookings');
        } catch (error) {
            setMessage({ type: 'error', text: 'Error creating booking. Please try again.' });
        } finally {
            setSubmitting(false);
        }
    };

    if (loading) return <div className="p-4 text-slate-500">Loading bookings...</div>;

    return (
        <div className="bg-white px-20 space-y-6">
            <div>
                <h1 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                    <CalendarPlus className="h-5 w-5 text-emerald-600" />
                    New Booking
                </h1>
                <p className="text-sm text-slate-500 mt-1">Create a new reservation for a property.</p>
            </div>

            {message && (
                <div
                    className={[
                        'rounded-lg border px-4 py-3 text-sm',
                        message.type === 'success'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-red-200 bg-red-50 text-red-700',
                    ].join(' ')}
                >
                    {message.text}
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 w-full">
                <form onSubmit={handleSubmit} className="lg:col-span-3 rounded-lg border border-slate-200 p-5 space-y-4">
                    <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Property *</label>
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
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                            <label className="text-sm font-medium text-slate-700">Guest Email</label>
                            <input
                                type="email"
                                value={form.guestEmail}
                                onChange={(e) => handleChange('guestEmail', e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="text-sm font-medium text-slate-700">Guest Phone</label>
                            <input
                                type="text"
                                value={form.guestPhone}
                                onChange={(e) => handleChange('guestPhone', e.target.value)}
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
                    </div>

                    <div className="space-y-1">
                        <label className="text-sm font-medium text-slate-700">Special Notes</label>
                        <textarea
                            value={form.notes}
                            onChange={(e) => handleChange('notes', e.target.value)}
                            rows={3}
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

                <aside className="lg:col-span-2 space-y-4">
                    <div className="rounded-lg border border-slate-200 overflow-hidden">
                        <div className="h-32 bg-slate-100 flex items-center justify-center">
                            {selectedProperty?.images?.[0] ? (
                                <img
                                    src={selectedProperty.images[0]}
                                    alt={selectedProperty.title}
                                    className="h-full w-full object-cover"
                                />
                            ) : (
                                <Home className="h-8 w-8 text-slate-300" />
                            )}
                        </div>
                        <div className="p-4 space-y-2">
                            {selectedProperty ? (
                                <>
                                    <p className="text-sm font-semibold text-slate-900">{selectedProperty.title}</p>
                                    <p className="flex items-center gap-1 text-xs text-slate-500">
                                        <MapPin className="h-3.5 w-3.5" />
                                        {selectedProperty.location}
                                    </p>
                                    {typeof selectedProperty.rating === 'number' && (
                                        <p className="flex items-center gap-1 text-xs text-slate-500">
                                            <Star className="h-3.5 w-3.5 text-amber-400" />
                                            {selectedProperty.rating.toFixed(1)}
                                        </p>
                                    )}
                                    <p className="text-xs text-slate-400">
                                        ${selectedProperty.price.toFixed(2)} / night
                                    </p>
                                </>
                            ) : (
                                <p className="text-sm text-slate-400">Select a property to see details.</p>
                            )}
                        </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 p-5 space-y-3">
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
                                <span>{selectedProperty ? `$${selectedProperty.price.toFixed(2)} x ${nights} night${nights === 1 ? '' : 's'}` : 'Rate x nights'}</span>
                                <span>${totalPrice.toFixed(2)}</span>
                            </div>
                            <div className="flex items-center justify-between text-sm font-semibold text-slate-900">
                                <span>Total</span>
                                <span className="text-emerald-600">${totalPrice.toFixed(2)}</span>
                            </div>
                        </div>
                    </div>

                    <div className="rounded-lg border border-emerald-100 bg-emerald-50 p-4 flex gap-2 text-xs text-emerald-700">
                        <Info className="h-4 w-4 shrink-0" />
                        <p>New bookings are saved with the status you choose and can be reviewed or removed from the Overview page.</p>
                    </div>
                </aside>
            </div>
        </div>
    );
}

export default BookingFormPage;