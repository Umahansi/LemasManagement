import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { AlertTriangle, BedDouble, Check, Minus, Plus, Trash2, X } from 'lucide-react';
import { canonicalSource, sourceOptionsFor } from '../utils/bookingSource';
import { askRemoval } from '../utils/askRemoval';
import {
    createBooking,
    createGroupBooking,
    deleteBooking,
    getBookedUnitIds,
    getBooking,
    getBookingGroup,
    updateBooking,
    updateGroupBooking,
} from '../services/bookingService';
import { getProperties } from '../../properties/services/propertyService';
import { getUnits, type Unit } from '../../properties/services/unitService';
import CountryPhoneField from '../components/CountryPhoneField';
import RoomPicker from '../components/RoomPicker';
import BillingPanel from '../components/BillingPanel';
import { fieldClass as field, labelClass as label, plural } from '../components/formStyles';
import GuestNameInput from '../../guests/components/GuestNameInput';
import { useGuestDirectory } from '../../guests/hooks/useGuestDirectory';
import type { GuestRow } from '../../guests/utils/guestDirectory';
import { countries, DEFAULT_COUNTRY_CODE } from '../../../shared/constants/countries';
import { currencies, DEFAULT_CURRENCY_CODE } from '../constants/currencies';
import InvoiceHistoryCard from '../../invoices/components/InvoiceHistoryCard';
import BookingActions from '../components/BookingActions';
import type { InvoiceState } from '../../invoices/types/invoice';
import { summarizeMealPlan, type MealType } from '../utils/mealPlan';
import {
    linesForUnits,
    linesFromSaved,
    moveToFreeRooms,
    newLine,
    plansFor,
    priceLine,
    roomsPayload,
    standardRates,
    typeOf,
    type RoomLine,
    type SavedRoom,
} from '../utils/roomLines';

type Property = {
    _id: string;
    title: string;
    location: string;
    price?: number;
    rating?: number;
    type?: string;
    images?: string[];
    mealPlanEnabled?: boolean;
};

const initialForm = {
    propertyId: '',
    guestName: '',
    guestEmail: '',
    guestCountry: DEFAULT_COUNTRY_CODE,
    guestPhone: '',
    guests: '',
    checkIn: '',
    checkOut: '',
    currency: DEFAULT_CURRENCY_CODE,
    source: 'Manual',
    status: 'Confirmed',
    advancePayment: '',
    advancePaymentDate: '',
    fnbSale: '',
    notes: '',
};

const nightsBetween = (checkIn: string, checkOut: string) => {
    if (!checkIn || !checkOut) return 0;
    const diff = Math.round((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / (1000 * 60 * 60 * 24));
    return diff > 0 ? diff : 0;
};

const inputText = (value: unknown) => (value === undefined || value === null ? '' : String(value));

// Lines a new booking starts with: the rooms picked on the calendar, the only
// room there is, or an unnamed one for a property without rooms.
const startingLines = (units: Unit[], wanted: string[]): RoomLine[] => {
    const active = units.filter((u) => u.status === 'Active');
    if (active.length === 0) return [newLine('', [''])];
    if (active.length === 1) return linesForUnits(active);
    return linesForUnits(active.filter((u) => wanted.includes(u._id)));
};

const fmtDay = (value: string) =>
    value ? new Date(`${value}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';

// A titled block of the booking form (gold bar + heading). Module level, not
// inside the form, so typing doesn't remount the fields and drop focus.
function Section({ title, extra, children }: { title: string; extra?: React.ReactNode; children: React.ReactNode }) {
    return (
        <section className="border-b border-border py-3 last:border-b-0">
            <div className="mb-2 flex items-baseline gap-2">
                <span className="h-3.5 w-1 self-center rounded-full bg-gold" aria-hidden />
                <h3 className="text-xs font-bold uppercase tracking-wide text-foreground">{title}</h3>
                {extra}
            </div>
            {children}
        </section>
    );
}

export type BookingFormProps = {
    // 'modal' = opened over the calendar; 'page' = its own route.
    variant?: 'page' | 'modal';
    propertyId?: string;
    bookingId?: string;
    // unitIds: several rooms dragged on the calendar - the form starts with them.
    prefill?: { checkIn?: string; checkOut?: string; unitId?: string; unitIds?: string[] };
    onClose?: () => void;
    // A booking was created, updated or deleted - e.g. the calendar refreshes.
    onChanged?: () => void;
};

function BookingFormPage({ variant = 'page', propertyId: propertyIdProp, bookingId: bookingIdProp, prefill, onClose, onChanged }: BookingFormProps = {}) {
    const isModal = variant === 'modal';
    const navigate = useNavigate();
    const params = useParams();
    // ?checkIn=&checkOut=&unitId= - a booking started from an empty calendar day.
    const [searchParams] = useSearchParams();
    const id = propertyIdProp ?? params.id;
    const [properties, setProperties] = useState<Property[]>([]);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [form, setForm] = useState(() => ({
        ...initialForm,
        checkIn: prefill?.checkIn ?? searchParams.get('checkIn') ?? '',
        checkOut: prefill?.checkOut ?? searchParams.get('checkOut') ?? '',
    }));
    const [wantedUnitIds] = useState<string[]>(() => prefill?.unitIds ?? [prefill?.unitId ?? searchParams.get('unitId') ?? ''].filter(Boolean));

    // State, not just the route: after creating a booking the form stays open
    // on it (now in edit mode) so the invoice/WhatsApp actions can be used.
    const [bookingId, setBookingId] = useState<string | undefined>(bookingIdProp ?? params.bookingId);
    const routeBookingId = bookingIdProp ?? params.bookingId;
    const [lastRouteBookingId, setLastRouteBookingId] = useState(routeBookingId);
    if (routeBookingId !== lastRouteBookingId) {
        setLastRouteBookingId(routeBookingId);
        setBookingId(routeBookingId);
    }
    const isEditMode = Boolean(bookingId);
    const isPropertyLocked = Boolean(id);
    const [bookingLoading, setBookingLoading] = useState(isEditMode);
    // A booking we just saved - its data is already in the form, so skip refetching it.
    const skipReloadRef = useRef<string | null>(null);
    // Unsaved edits since the booking was loaded or last saved.
    const [dirty, setDirty] = useState(false);

    const [units, setUnits] = useState<Unit[]>([]);
    const [unitsLoading, setUnitsLoading] = useState(false);
    // The booked rooms and their terms - see utils/roomLines.ts.
    const [lines, setLines] = useState<RoomLine[]>([]);
    // The saved booking has a meal plan, so changing it to RO has to be saved too.
    const [savedWithMealPlan, setSavedWithMealPlan] = useState(false);
    // Where the booking came from, as last saved.
    const [saved, setSaved] = useState<{ source: string; createdBy?: string; icalUid?: string }>({ source: '' });
    // Rooms taken on one set of dates; `key` says which dates it is for.
    const [availability, setAvailability] = useState<{ key: string; ids: Set<string>; failed: boolean } | null>(null);
    // Set when the booking is one of several rooms reserved together: saving
    // and cancelling then cover the whole group.
    const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
    const [editingGroupBookingIds, setEditingGroupBookingIds] = useState<string[]>([]);

    const propertyId = id ?? form.propertyId;
    const nights = nightsBetween(form.checkIn, form.checkOut);
    const selectedProperty = properties.find((p) => p._id === propertyId);
    const activeUnits = units.filter((u) => u.status === 'Active');

    useEffect(() => {
        getProperties()
            .then(setProperties)
            .catch(() => setMessage({ type: 'error', text: 'Could not load the properties. Close this and try again.' }))
            .finally(() => setLoading(false));
    }, []);

    // Load an existing booking, with every room of its group.
    useEffect(() => {
        if (!bookingId) return;
        if (skipReloadRef.current === bookingId) {
            skipReloadRef.current = null;
            return;
        }
        let cancelled = false;

        const loadBooking = async () => {
            setBookingLoading(true);
            try {
                const booking = await getBooking(bookingId);
                const [propertyUnits, group] = await Promise.all([
                    booking.propertyId ? getUnits(booking.propertyId) : Promise.resolve([]),
                    booking.groupId ? getBookingGroup(booking.groupId) : Promise.resolve(null),
                ]);
                if (cancelled) return;

                const country = countries.find((c) => c.code === booking.guestCountry)
                    ?? countries.find((c) => c.code === DEFAULT_COUNTRY_CODE)!;
                const rawPhone: string = booking.guestPhone ?? '';
                const checkIn = booking.checkIn ? String(booking.checkIn).slice(0, 10) : '';
                const checkOut = booking.checkOut ? String(booking.checkOut).slice(0, 10) : '';
                const rooms: SavedRoom[] = group?.length ? group : [booking];

                setForm({
                    propertyId: booking.propertyId ?? '',
                    guestName: booking.guestName ?? '',
                    guestEmail: booking.guestEmail ?? '',
                    guestCountry: booking.guestCountry || DEFAULT_COUNTRY_CODE,
                    guestPhone: rawPhone.startsWith(country.dialCode) ? rawPhone.slice(country.dialCode.length).trim() : rawPhone,
                    guests: inputText(booking.guests),
                    checkIn,
                    checkOut,
                    currency: booking.currency || DEFAULT_CURRENCY_CODE,
                    source: canonicalSource(booking.source),
                    status: booking.status || 'Confirmed',
                    advancePayment: inputText(booking.advancePayment),
                    advancePaymentDate: booking.advancePaymentDate ? String(booking.advancePaymentDate).slice(0, 10) : '',
                    // Kept on one room of the reservation, not always the one opened.
                    fnbSale: inputText(rooms.reduce<number | null>((sum, r) => (r.fnbSale == null ? sum : (sum ?? 0) + r.fnbSale), null)),
                    notes: booking.notes || '',
                });
                setSaved({ source: canonicalSource(booking.source), createdBy: booking.createdBy, icalUid: booking.icalUid });
                setUnits(propertyUnits);
                setLines(linesFromSaved(rooms, propertyUnits, nightsBetween(checkIn, checkOut)));
                setSavedWithMealPlan(rooms.some((r) => r.mealType));
                setEditingGroupId(booking.groupId ?? null);
                setEditingGroupBookingIds(group ? group.map((b: { _id: string }) => b._id) : []);
                setDirty(false);
            } catch {
                if (!cancelled) setMessage({ type: 'error', text: 'Could not load this booking. Close it and try again.' });
            } finally {
                if (!cancelled) setBookingLoading(false);
            }
        };

        loadBooking();
        return () => {
            cancelled = true;
        };
    }, [bookingId]);

    // A new booking's rooms. An existing one loads its own above.
    const [chosenProperty, setChosenProperty] = useState(isEditMode ? '' : propertyId);
    useEffect(() => {
        if (!chosenProperty) return;
        let cancelled = false;
        const loadUnits = async () => {
            setUnitsLoading(true);
            try {
                const data = await getUnits(chosenProperty);
                if (cancelled) return;
                setUnits(data);
                setLines(startingLines(data, wantedUnitIds));
            } catch {
                if (!cancelled) setMessage({ type: 'error', text: 'Could not load the rooms. Close this and try again.' });
            } finally {
                if (!cancelled) setUnitsLoading(false);
            }
        };
        loadUnits();
        return () => {
            cancelled = true;
        };
    }, [chosenProperty, wantedUnitIds]);

    const changeProperty = (next: string) => {
        setUnits([]);
        setLines([]);
        setChosenProperty(next);
        handleChange('propertyId', next);
    };

    // Which rooms are taken on these dates, leaving out the booking being edited.
    const ownIds = !bookingId ? '' : editingGroupBookingIds.length > 0 ? editingGroupBookingIds.join(',') : bookingId;
    const availabilityKey = [propertyId, form.checkIn, form.checkOut, ownIds].join('|');
    useEffect(() => {
        if (!propertyId || units.length === 0 || nights < 1) return;
        let cancelled = false;
        getBookedUnitIds(propertyId, form.checkIn, form.checkOut, ownIds ? ownIds.split(',') : [])
            .then((ids) => {
                if (cancelled) return;
                const taken = new Set(ids);
                setAvailability({ key: availabilityKey, ids: taken, failed: false });
                // Moving a new booking's dates keeps it on rooms that are free.
                if (!bookingId) setLines((prev) => moveToFreeRooms(prev, units, taken));
            })
            // Saving checks again, so a failed check here doesn't stop the booking.
            .catch(() => !cancelled && setAvailability({ key: availabilityKey, ids: new Set(), failed: true }));
        return () => {
            cancelled = true;
        };
    }, [availabilityKey, propertyId, form.checkIn, form.checkOut, ownIds, nights, units, bookingId]);
    const currentAvailability = availability?.key === availabilityKey ? availability : null;
    const booked = currentAvailability?.ids ?? null;
    const takenNames = units.filter((u) => booked?.has(u._id) && lines.some((l) => l.unitIds.includes(u._id))).map((u) => u.name);

    // Meals are offered everywhere; this only decides what a new room starts on.
    const usesMealPlans =
        Boolean(selectedProperty?.mealPlanEnabled) ||
        units.some((u) => Object.values(u.rateCard ?? {}).some((c) => c && (c.BB != null || c.HB != null || c.FB != null)));
    const defaultPlan: MealType = usesMealPlans ? 'BB' : 'RO';
    const standardFor = (type: string) =>
        standardRates(type === '' ? [] : units.filter((u) => typeOf(u) === type), form.currency, selectedProperty?.price);

    const priced = lines.map((line) => priceLine(line, standardFor(line.type), nights, defaultPlan));
    const roomCount = lines.reduce((n, l) => n + l.unitIds.length, 0);
    const roomsTotal = Math.round(priced.reduce((sum, l) => sum + l.total, 0) * 100) / 100;
    const fnbAmount = Number(form.fnbSale) || 0;
    const total = Math.round((roomsTotal + fnbAmount) * 100) / 100;
    const isAdvanceUnlocked = form.status === 'Confirmed';
    const advancePaymentAmount = isAdvanceUnlocked ? Number(form.advancePayment) || 0 : 0;

    const unitName = (unitId: string) => units.find((u) => u._id === unitId)?.name ?? '';
    const titleFor = (line: RoomLine) => {
        const names = line.unitIds.map(unitName).filter(Boolean).join(', ');
        if (line.type === '') return selectedProperty?.title ?? 'Room';
        if (line.type === 'Rooms') return names || 'Room';
        // Two lines of one type are told apart by their rooms.
        return lines.filter((l) => l.type === line.type).length > 1 ? `${line.type} · ${names}` : line.type;
    };

    const handleChange = (key: keyof typeof initialForm, value: string) => {
        setForm((prev) => ({ ...prev, [key]: value }));
        setDirty(true);
    };
    const changeLines = (next: RoomLine[]) => {
        setLines(next);
        setDirty(true);
    };
    const updateLine = (lineId: string, patch: Partial<RoomLine>) => changeLines(lines.map((l) => (l.id === lineId ? { ...l, ...patch } : l)));

    const changeCurrency = (currency: string) => {
        if (currency === form.currency) return;
        handleChange('currency', currency);
        // On a new booking the rates follow: 15,000 rupees must not turn into
        // 15,000 dollars. A saved booking keeps the amounts it was sold at.
        if (!isEditMode) setLines((prev) => prev.map((l) => ({ ...l, rates: {}, extraBed: undefined, extraOther: undefined, extraMeals: {} })));
    };
    const changeCountry = (code: string) => {
        handleChange('guestCountry', code);
        if (!isEditMode) changeCurrency(code === DEFAULT_COUNTRY_CODE ? DEFAULT_CURRENCY_CODE : 'USD');
    };

    // A previous guest picked from the name suggestions - reuse their details.
    const guestDirectory = useGuestDirectory();
    const applyPreviousGuest = (g: GuestRow) => {
        const country = countries.find((c) => c.code === g.country);
        const raw = g.phone ?? '';
        const local = country && raw.startsWith(country.dialCode) ? raw.slice(country.dialCode.length).trim() : raw;
        setForm((prev) => ({
            ...prev,
            guestName: g.name,
            guestEmail: g.email ?? prev.guestEmail,
            guestPhone: local || prev.guestPhone,
        }));
        setDirty(true);
        if (country && country.code !== form.guestCountry) changeCountry(country.code);
    };

    const dialCode = countries.find((c) => c.code === form.guestCountry)?.dialCode ?? '';
    const fullGuestPhone = form.guestPhone ? `${dialCode} ${form.guestPhone}` : form.guestPhone;
    const advancePaymentValue = isAdvanceUnlocked && form.advancePayment ? Number(form.advancePayment) : undefined;
    const advancePaymentDateValue = isAdvanceUnlocked && form.advancePaymentDate ? form.advancePaymentDate : undefined;

    // Everywhere else, "room only" at a property without meals isn't worth recording.
    const sellsMeals = usesMealPlans || lines.some((l) => plansFor(l, Math.max(1, nights), defaultPlan).some((p) => p !== 'RO'));
    const mealPlanLabel = sellsMeals
        ? [...new Set(lines.map((l) => summarizeMealPlan(plansFor(l, Math.max(1, nights), defaultPlan).map((mealType) => ({ date: '', mealType, supplement: '' })))))].join(' / ')
        : undefined;

    // Everything the invoice and WhatsApp messages need, from the saved booking.
    const buildInvoiceState = (): InvoiceState => {
        const perNight = (amount: number) => (nights > 0 ? amount / nights : 0);
        const hasExtras = priced.some((l) => l.extrasTotal > 0);
        const rows = priced.flatMap((l) => [
            ...l.line.unitIds.map((unitId) => ({
                unitName: unitName(unitId) || titleFor(l.line),
                pricePerNight: perNight(l.perRoom),
                nights,
                rowTotal: l.perRoom,
            })),
            ...(l.extrasTotal > 0
                ? [{ unitName: `Extra person x${l.line.extraPersons} (${titleFor(l.line)})`, pricePerNight: perNight(l.extrasTotal), nights, rowTotal: l.extrasTotal }]
                : []),
        ]);
        const unitIds = lines.flatMap((l) => l.unitIds).filter(Boolean);
        return {
            propertyId,
            unitId: unitIds.length === 1 ? unitIds[0] : undefined,
            unitName: unitIds.map(unitName).join(', '),
            guestName: form.guestName,
            guestEmail: form.guestEmail,
            guestPhone: fullGuestPhone,
            guests: form.guests ? Number(form.guests) : 0,
            propertyTitle: selectedProperty?.title ?? '',
            checkIn: form.checkIn,
            checkOut: form.checkOut,
            nights,
            // One figure for templates without a row per room; rate x nights
            // has to equal the subtotal printed next to it.
            pricePerNight: roomCount > 1 ? 0 : perNight(roomsTotal),
            subtotal: roomsTotal,
            fnbSale: fnbAmount,
            mealType: mealPlanLabel,
            currency: form.currency,
            currencySymbol: currencies.find((c) => c.code === form.currency)?.symbol ?? form.currency,
            advancePayment: advancePaymentValue ?? 0,
            advancePaymentDate: advancePaymentDateValue ?? '',
            balanceDue: total - advancePaymentAmount,
            status: form.status,
            notes: form.notes,
            ...(roomCount > 1 || hasExtras ? { lineItems: rows } : {}),
            ...(editingGroupId ? { groupBookingIds: editingGroupBookingIds } : {}),
        };
    };

    const missingInput = () => {
        if (!propertyId) return 'Choose a property.';
        if (!form.checkIn || !form.checkOut) return 'Choose the check-in and check-out dates.';
        if (nights < 1) return 'Check-out must be after check-in.';
        if (!form.guestName.trim()) return 'Enter the guest name.';
        if (unitsLoading) return 'The rooms are still loading. Try again in a moment.';
        if (roomCount === 0) return 'Add at least one room.';
        if (activeUnits.length > 1 && lines.some((l) => l.unitIds.includes(''))) return 'Choose a room for this booking.';
        return null;
    };

    const handleSubmit = async (e?: React.FormEvent) => {
        e?.preventDefault();
        // Ctrl+Enter gets here even while the button is disabled.
        if (submitting || deleting) return;
        const problem = missingInput();
        if (problem) {
            setMessage({ type: 'error', text: problem });
            return;
        }

        setSubmitting(true);
        setMessage(null);

        const sendMealPlan = sellsMeals || savedWithMealPlan;
        const rooms = priced.flatMap((l) => roomsPayload(l, standardFor(l.line.type), nights, defaultPlan)).map((room) => ({
            ...room,
            // null clears an amount that was saved before; leaving it out would keep it.
            pricePerNight: room.pricePerNight ?? (isEditMode ? null : undefined),
            totalPrice: room.totalPrice ?? (isEditMode ? null : undefined),
            mealType: sendMealPlan ? room.mealType : undefined,
        }));
        const shared = {
            propertyId,
            guestName: form.guestName,
            guestEmail: form.guestEmail,
            guestCountry: form.guestCountry,
            guestPhone: fullGuestPhone,
            guests: form.guests ? Number(form.guests) : undefined,
            checkIn: form.checkIn,
            checkOut: form.checkOut,
            currency: form.currency,
            source: form.source,
            status: form.status,
            advancePayment: advancePaymentValue,
            advancePaymentDate: advancePaymentDateValue,
            fnbSale: form.fnbSale !== '' ? Number(form.fnbSale) : null,
            notes: form.notes,
        };

        // A brand-new booking: keep the form open on it (edit mode) so the
        // invoice/WhatsApp actions appear, without refetching what's on screen.
        const openSaved = (newId: string) => {
            skipReloadRef.current = newId;
            setBookingId(newId);
            if (!isModal) {
                navigate(id ? `/properties/${id}/bookings/${newId}/edit` : `/bookings/${newId}/edit`, { replace: true });
            }
        };

        try {
            if (isEditMode && editingGroupId) {
                const { bookings: updated } = await updateGroupBooking(editingGroupId, { ...shared, units: rooms });
                setEditingGroupBookingIds(updated.map((b: { _id: string }) => b._id));
                // The room this form was opened on may have been taken out.
                if (updated[0] && !updated.some((b: { _id: string }) => b._id === bookingId)) openSaved(updated[0]._id);
            } else if (isEditMode && bookingId) {
                await updateBooking(bookingId, { ...shared, ...rooms[0] });
            } else if (rooms.length > 1) {
                const { bookings: created } = await createGroupBooking({ ...shared, units: rooms });
                setEditingGroupId(created[0]?.groupId ?? null);
                setEditingGroupBookingIds(created.map((b: { _id: string }) => b._id));
                if (created[0]?._id) openSaved(created[0]._id);
            } else {
                const created = await createBooking({ ...shared, ...rooms[0] });
                openSaved(created._id);
            }

            setSavedWithMealPlan(sendMealPlan);
            setSaved((prev) => ({ ...prev, source: form.source, createdBy: prev.createdBy ?? (isEditMode ? undefined : 'staff') }));
            setDirty(false);
            setMessage({
                type: 'success',
                text: isEditMode ? 'Changes saved.' : 'Booking created. You can now send the invoice and WhatsApp message.',
            });
            onChanged?.();
        } catch (error) {
            const response = axios.isAxiosError(error) ? error.response : undefined;
            if (response?.status === 409 || response?.status === 400) {
                setMessage({ type: 'error', text: response.data?.message ?? 'This room is already booked for those dates.' });
            } else {
                setMessage({ type: 'error', text: `Error ${isEditMode ? 'updating' : 'creating'} booking. Please try again.` });
            }
        } finally {
            setSubmitting(false);
        }
    };

    const close = () => {
        if (isModal) onClose?.();
        else navigate(id ? `/properties/${id}/bookings` : '/bookings');
    };

    // Esc and the X: ask before throwing away anything that isn't saved.
    const requestClose = () => {
        const question = isEditMode
            ? 'Discard your changes? They have not been saved.'
            : 'Discard this booking? What you entered will be lost.';
        if (dirty && !window.confirm(question)) return;
        close();
    };

    // The same warning, in the browser's own words, for reloading or closing the tab.
    useEffect(() => {
        if (!dirty) return;
        const warn = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [dirty]);

    const handleDelete = async () => {
        if (!bookingId) return;
        const isGroup = editingGroupId && editingGroupBookingIds.length > 1;
        const reason = await askRemoval('this booking', editingGroupBookingIds.length, saved);
        if (!reason) return;
        const platformCancelled = reason === 'platform-cancelled';

        setDeleting(true);
        try {
            if (isGroup) {
                await Promise.all(editingGroupBookingIds.map((bid) => deleteBooking(bid, platformCancelled)));
            } else {
                await deleteBooking(bookingId, platformCancelled);
            }
            onChanged?.();
            close();
        } catch {
            setMessage({ type: 'error', text: 'Error cancelling booking. Please try again.' });
            setDeleting(false);
        }
    };

    // Enter = next field, Ctrl/Cmd+Enter = save, Esc = close.
    const formRef = useRef<HTMLFormElement>(null);
    const handleKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
        if (e.defaultPrevented) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            requestClose();
            return;
        }
        if (e.key !== 'Enter') return;
        if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            handleSubmit();
            return;
        }
        const target = e.target as HTMLElement;
        if (target.tagName === 'TEXTAREA' || target.tagName === 'BUTTON') return;
        e.preventDefault();
        const fields = [...(formRef.current?.querySelectorAll<HTMLElement>('input:not([disabled]):not([readonly]), select:not([disabled]), textarea:not([disabled])') ?? [])].filter(
            (el) => el.offsetParent !== null
        );
        const next = fields[fields.indexOf(target) + 1];
        next?.focus();
    };

    const [historyKey, setHistoryKey] = useState(0);

    const onlyUnit = roomCount === 1 ? units.find((u) => u._id === lines[0]?.unitIds[0]) : undefined;
    const roomBadge =
        roomCount > 1
            ? { title: `${roomCount} rooms`, sub: 'Group booking' }
            : onlyUnit
              ? { title: onlyUnit.name, sub: onlyUnit.type ?? selectedProperty?.title ?? '' }
              : { title: selectedProperty?.title ?? 'Booking', sub: selectedProperty?.type ?? '' };
    const guestsCount = Number(form.guests) || 0;
    const setGuests = (n: number) => handleChange('guests', n > 0 ? String(n) : '');

    const wrap = (content: React.ReactNode) =>
        isModal ? (
            // Scrolls as a whole; the inner min-h-full box centres the card when
            // it fits and lets it start at the top when it's taller than the screen.
            <div className="fixed inset-0 z-[80] overflow-y-auto bg-black/45 backdrop-blur-[1px]">
                <div className="flex min-h-full items-center justify-center p-3 sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && !dirty && close()}>
                    <div className="w-full max-w-7xl overflow-hidden rounded-xl border border-border bg-card shadow-2xl">{content}</div>
                </div>
            </div>
        ) : (
            <div className="h-full overflow-y-auto bg-card">{content}</div>
        );

    if (loading || bookingLoading) {
        return wrap(<div className="p-8 text-sm text-muted-foreground">Loading booking…</div>);
    }

    return wrap(
        <form ref={formRef} onSubmit={handleSubmit} onKeyDown={handleKeyDown} noValidate>
            {/* Header */}
            <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2.5 sm:px-5">
                <div className="flex items-center gap-2 rounded-lg bg-secondary px-3 py-1.5">
                    <BedDouble className="h-4 w-4 text-secondary-foreground" />
                    <div className="leading-tight">
                        <p className="text-sm font-bold text-secondary-foreground">{roomBadge.title}</p>
                        {roomBadge.sub && <p className="text-[10px] font-semibold uppercase tracking-wide text-secondary-foreground/70">{roomBadge.sub}</p>}
                    </div>
                </div>
                <div className="min-w-0">
                    <h2 className="text-base font-bold text-foreground">{isEditMode ? 'Edit booking' : 'New booking'}</h2>
                    <p className="text-xs font-medium text-primary">
                        {isEditMode ? form.guestName || 'Reservation' : 'Quick reservation'} · {fmtDay(form.checkIn)}
                    </p>
                </div>
                <div className="ml-auto hidden items-center gap-3 text-xs text-muted-foreground lg:flex">
                    <span><kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-semibold text-foreground">Enter</kbd> next box</span>
                    <span><kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-semibold text-foreground">Ctrl</kbd>+<kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-semibold text-foreground">Enter</kbd> save</span>
                    <span><kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-semibold text-foreground">Esc</kbd> close</span>
                </div>
                <button type="button" onClick={requestClose} aria-label="Close" className="ml-auto flex h-8 w-8 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted hover:text-foreground lg:ml-0">
                    <X className="h-4 w-4" />
                </button>
            </div>

            <div className="grid lg:grid-cols-[minmax(0,1fr)_380px]">
                {/* Left: details */}
                <div className="px-4 sm:px-5">
                    {message && (
                        <div
                            role={message.type === 'error' ? 'alert' : 'status'}
                            className={`mt-3 rounded-md border px-3 py-2 text-sm ${
                                message.type === 'success'
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300'
                                    : 'border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300'
                            }`}
                        >
                            {message.text}
                        </div>
                    )}

                    <Section title="Stay" extra={<span className="text-sm font-semibold text-primary">· {plural(nights, 'night')}</span>}>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                                <label className={label}>Check-in</label>
                                <input type="date" value={form.checkIn} onChange={(e) => handleChange('checkIn', e.target.value)} className={field} required />
                            </div>
                            <div>
                                <label className={label}>Check-out</label>
                                <input type="date" value={form.checkOut} min={form.checkIn || undefined} onChange={(e) => handleChange('checkOut', e.target.value)} className={field} required />
                            </div>
                            {!isPropertyLocked && (
                                <div className="sm:col-span-2">
                                    <label className={label}>Property *</label>
                                    <select value={form.propertyId} onChange={(e) => changeProperty(e.target.value)} required className={field}>
                                        <option value="">Select a property</option>
                                        {properties.map((p) => (
                                            <option key={p._id} value={p._id}>{p.title}</option>
                                        ))}
                                    </select>
                                </div>
                            )}
                        </div>
                    </Section>

                    <Section title="Guest" extra={<span className="ml-auto text-[11px] text-muted-foreground">Returning guests fill in as you type</span>}>
                        <div className="grid gap-3 sm:grid-cols-3">
                            <div className="sm:col-span-2">
                                <label className={label}>Guest name *</label>
                                <GuestNameInput
                                    value={form.guestName}
                                    onChange={(name) => handleChange('guestName', name)}
                                    onPick={applyPreviousGuest}
                                    guests={guestDirectory}
                                    required
                                    autoFocus={!isEditMode}
                                    placeholder="Full name"
                                    className={field}
                                />
                            </div>
                            <div>
                                <label className={label}>Guests</label>
                                <div className="flex h-9 items-center rounded-md border border-input bg-card">
                                    <button type="button" onClick={() => setGuests(guestsCount - 1)} aria-label="Fewer guests" className="flex h-full w-9 items-center justify-center text-primary hover:bg-muted">
                                        <Minus className="h-3.5 w-3.5" />
                                    </button>
                                    <input
                                        type="number"
                                        min={1}
                                        value={form.guests}
                                        onChange={(e) => handleChange('guests', e.target.value)}
                                        className="h-full min-w-0 flex-1 bg-transparent text-center text-sm font-semibold text-foreground outline-none"
                                        aria-label="Number of guests"
                                    />
                                    <button type="button" onClick={() => setGuests(guestsCount + 1)} aria-label="More guests" className="flex h-full w-9 items-center justify-center text-primary hover:bg-muted">
                                        <Plus className="h-3.5 w-3.5" />
                                    </button>
                                </div>
                            </div>
                            {/* Country + phone: the field's two parts become two grid cells. */}
                            <div className="contents [&_input]:h-9 [&_input]:py-0 [&_label]:mb-1 [&_label]:block [&_label]:text-[11px] [&_label]:font-semibold [&_label]:uppercase [&_label]:tracking-wide [&_label]:text-muted-foreground">
                                <CountryPhoneField
                                    countryCode={form.guestCountry}
                                    phone={form.guestPhone}
                                    onCountryChange={changeCountry}
                                    onPhoneChange={(value) => handleChange('guestPhone', value)}
                                />
                            </div>
                            <div>
                                <label className={label}>Email</label>
                                <input type="email" value={form.guestEmail} onChange={(e) => handleChange('guestEmail', e.target.value)} placeholder="name@example.com" className={field} />
                            </div>
                        </div>
                    </Section>

                    <Section title="Rooms & meals" extra={roomCount > 1 && <span className="text-sm font-semibold text-primary">· {roomCount} rooms</span>}>
                        {takenNames.length > 0 && (
                            <p role="alert" className="mb-2 flex items-center gap-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
                                <AlertTriangle className="h-4 w-4 shrink-0" />
                                {takenNames.join(', ')} {takenNames.length === 1 ? 'is' : 'are'} already booked on these dates.
                            </p>
                        )}
                        {currentAvailability?.failed && (
                            <p className="mb-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                                Couldn’t check which rooms are free. Saving will check again.
                            </p>
                        )}
                        {!propertyId ? (
                            <p className="text-sm text-muted-foreground">Choose a property to see its rooms.</p>
                        ) : unitsLoading ? (
                            <p className="text-sm text-muted-foreground">Loading rooms…</p>
                        ) : (
                            <RoomPicker
                                units={units}
                                lines={lines}
                                onChange={changeLines}
                                booked={booked}
                                checkIn={form.checkIn}
                                nights={nights}
                                defaultPlan={defaultPlan}
                                standardFor={standardFor}
                                currency={form.currency}
                                oneRoomOnly={isEditMode && !editingGroupId}
                            />
                        )}
                    </Section>

                    <Section title="Booking details">
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                                <label className={label}>Source</label>
                                <select value={form.source} onChange={(e) => handleChange('source', e.target.value)} className={field}>
                                    {sourceOptionsFor(form.source).map((s) => (
                                        <option key={s} value={s}>{s}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className={label}>Status</label>
                                <div role="radiogroup" aria-label="Status" className="grid h-9 grid-cols-2 rounded-md bg-muted p-0.5">
                                    {['Confirmed', 'Pending'].map((st) => (
                                        <button
                                            key={st}
                                            type="button"
                                            role="radio"
                                            aria-checked={form.status === st}
                                            onClick={() => handleChange('status', st)}
                                            className={`rounded text-sm font-semibold transition-colors ${
                                                form.status === st
                                                    ? st === 'Confirmed'
                                                        ? 'bg-card text-emerald-700 shadow-sm dark:text-emerald-400'
                                                        : 'bg-card text-amber-700 shadow-sm dark:text-amber-400'
                                                    : 'text-muted-foreground hover:text-foreground'
                                            }`}
                                        >
                                            {st === 'Pending' ? 'Tentative' : st}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div className="sm:col-span-2">
                                <label className={label}>Notes</label>
                                <textarea value={form.notes} onChange={(e) => handleChange('notes', e.target.value)} rows={2} className={`${field} h-auto resize-y py-1.5`} placeholder="Special requests, arrival time…" />
                            </div>
                        </div>
                    </Section>
                </div>

                {/* Right: every amount, then the actions */}
                <aside className="space-y-3 border-t border-border bg-muted/40 px-4 py-3 sm:px-5 lg:border-l lg:border-t-0">
                    <BillingPanel
                        priced={priced}
                        onUpdateLine={updateLine}
                        standardFor={standardFor}
                        titleFor={titleFor}
                        nights={nights}
                        defaultPlan={defaultPlan}
                        currency={form.currency}
                        onCurrency={changeCurrency}
                        advance={form.advancePayment}
                        advanceDate={form.advancePaymentDate}
                        advanceAllowed={isAdvanceUnlocked}
                        onAdvance={(v) => handleChange('advancePayment', v)}
                        onAdvanceDate={(v) => handleChange('advancePaymentDate', v)}
                        fnbSale={form.fnbSale}
                        onFnbSale={(v) => handleChange('fnbSale', v)}
                        total={total}
                        advancePaid={advancePaymentAmount}
                    />

                    <button
                        type="submit"
                        disabled={submitting || deleting || (isEditMode && !dirty)}
                        className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 disabled:opacity-50"
                    >
                        {submitting ? 'Saving…' : isEditMode ? (dirty ? 'Save changes' : <><Check className="h-4 w-4" /> Saved</>) : roomCount > 1 ? `Reserve ${roomCount} rooms` : 'Reserve'}
                    </button>

                    {isEditMode && bookingId && (
                        <>
                            <div className="border-t border-border pt-3">
                                <BookingActions
                                    invoice={buildInvoiceState()}
                                    bookingId={bookingId}
                                    disabled={dirty}
                                    onInvoiceCreated={() => setHistoryKey((k) => k + 1)}
                                />
                            </div>
                            <InvoiceHistoryCard key={historyKey} bookingId={bookingId} />
                            {form.status.toLowerCase() === 'cancelled' ? (
                                <p className="text-sm font-semibold text-red-600 dark:text-red-400">
                                    This booking is cancelled. To restore it, choose Confirmed or Tentative and save.
                                </p>
                            ) : <button
                                type="button"
                                onClick={handleDelete}
                                disabled={deleting || submitting}
                                className="inline-flex items-center gap-1.5 text-sm font-medium text-destructive hover:underline disabled:opacity-50"
                            >
                                <Trash2 className="h-4 w-4" />
                                {deleting ? 'Cancelling…' : 'Cancel booking'}
                            </button>}
                        </>
                    )}
                </aside>
            </div>
        </form>
    );
}

export default BookingFormPage;
