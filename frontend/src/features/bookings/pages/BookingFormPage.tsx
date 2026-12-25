import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { canonicalSource, sourceOptionsFor } from '../utils/bookingSource';
import { BedDouble, Check, Minus, Plus, Trash2, X } from 'lucide-react';
import { createBooking, createGroupBooking, deleteBooking, getBooking, getBookingGroup, updateBooking, updateGroupBooking } from '../services/bookingService';
import { getProperties } from '../../properties/services/propertyService';
import { getUnits, type Unit } from '../../properties/services/unitService';
import CountryPhoneField from '../components/CountryPhoneField';
import GuestNameInput from '../../guests/components/GuestNameInput';
import { useGuestDirectory } from '../../guests/hooks/useGuestDirectory';
import type { GuestRow } from '../../guests/utils/guestDirectory';
import { countries, DEFAULT_COUNTRY_CODE } from '../../../shared/constants/countries';
import { currencies, DEFAULT_CURRENCY_CODE } from '../constants/currencies';
import InvoiceHistoryCard from '../../invoices/components/InvoiceHistoryCard';
import BookingActions from '../components/BookingActions';
import type { InvoiceState } from '../../invoices/types/invoice';
import {
    MEAL_TYPES,
    buildMealNights,
    formatNightLabel,
    resizeMealNights,
    summarizeMealPlan,
    sumMealSupplements,
    type MealNightRow,
    type MealType,
} from '../utils/mealPlan';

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
    unitId: '',
    guestName: '',
    guestEmail: '',
    guestCountry: DEFAULT_COUNTRY_CODE,
    guestPhone: '',
    guests: '',
    checkIn: '',
    checkOut: '',
    pricePerNight: '',
    mealType: '',
    mealSupplementPerNight: '',
    currency: DEFAULT_CURRENCY_CODE,
    source: 'Manual',
    status: 'Confirmed',
    advancePayment: '',
    advancePaymentDate: '',
    fnbSale: '',
    notes: '',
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
    // unitIds (two or more) opens the form in multi-room mode with those rooms
    // ticked - the calendar sends it when a drag spans several rooms.
    prefill?: { checkIn?: string; checkOut?: string; unitId?: string; unitIds?: string[] };
    onClose?: () => void;
    // A booking was created, updated or deleted - e.g. the calendar refreshes.
    onChanged?: () => void;
};

function BookingFormPage({ variant = 'page', propertyId: propertyIdProp, bookingId: bookingIdProp, prefill, onClose, onChanged }: BookingFormProps = {}) {
    const isModal = variant === 'modal';
    const [properties, setProperties] = useState<Property[]>([]);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    // ?checkIn=&checkOut=&unitId= - set when a booking is started by
    // clicking an empty day on the calendar grid.
    const [searchParams] = useSearchParams();
    const [form, setForm] = useState(() => ({
        ...initialForm,
        checkIn: prefill?.checkIn ?? searchParams.get('checkIn') ?? '',
        checkOut: prefill?.checkOut ?? searchParams.get('checkOut') ?? '',
    }));
    const prefillUnitIdRef = useRef<string | null>(prefill?.unitId ?? searchParams.get('unitId'));
    const prefillUnitIdsRef = useRef<string[] | null>(
        prefill?.unitIds && prefill.unitIds.length > 1 ? prefill.unitIds : null
    );
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [units, setUnits] = useState<Unit[]>([]);
    const [unitsLoading, setUnitsLoading] = useState(false);
    const navigate = useNavigate();
    const params = useParams();
    const id = propertyIdProp ?? params.id;
    // State, not just the route: after creating a booking the form stays open
    // on it (now in edit mode) so the invoice/WhatsApp actions can be used.
    const [bookingId, setBookingId] = useState<string | undefined>(bookingIdProp ?? params.bookingId);
    const routeBookingId = bookingIdProp ?? params.bookingId;
    const [lastRouteBookingId, setLastRouteBookingId] = useState(routeBookingId);
    if (routeBookingId !== lastRouteBookingId) {
        setLastRouteBookingId(routeBookingId);
        setBookingId(routeBookingId);
    }
    // A booking we just saved - its data is already in the form, so skip refetching it.
    const skipReloadRef = useRef<string | null>(null);
    // Unsaved edits since the booking was loaded or last saved.
    const [dirty, setDirty] = useState(false);
    const isPropertyLocked = Boolean(id);
    const isEditMode = Boolean(bookingId);
    // While an existing booking's unitId is being restored, holds that value
    // (possibly '') until the property's units have finished loading and it
    // can actually be applied - otherwise the "clear unit on property change"
    // and "auto-select the sole unit" effects below would stomp it first.
    const [pendingUnitId, setPendingUnitId] = useState<string | null>(null);
    const [bookingLoading, setBookingLoading] = useState(isEditMode);
    const [deleting, setDeleting] = useState(false);
    // One guest booking several units of the same property for the same
    // dates. Keyed by unitId -> that unit's own price-per-night string. In
    // edit mode, isMultiUnit/selectedUnitPrices are populated automatically
    // when the loaded booking turns out to belong to a group (see
    // editingGroupId below) - there's no manual toggle for entering group
    // mode from an existing single-unit booking, only for a new one.
    const [isMultiUnit, setIsMultiUnit] = useState(false);
    const [selectedUnitPrices, setSelectedUnitPrices] = useState<Record<string, string>>({});
    // Set once editing an existing booking turns out to belong to a group -
    // drives which endpoints save/delete hit (the whole group vs one
    // booking) and carries every sibling booking id for group-wide delete.
    const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
    const [editingGroupBookingIds, setEditingGroupBookingIds] = useState<string[]>([]);
    // Per-night meal plans - one row per night, in stay order, when the guest
    // isn't on the same plan throughout (night 1 HB, night 2 FB, …). null is
    // the ordinary case: one plan for the whole stay, held in form.mealType
    // and form.mealSupplementPerNight instead. Kept out of `form` because
    // that's a flat string map driven by handleChange; this follows
    // selectedUnitPrices above, which is structured state for the same reason.
    const [perNightMeals, setPerNightMeals] = useState<MealNightRow[] | null>(null);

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
        if (skipReloadRef.current === bookingId) {
            skipReloadRef.current = null;
            return;
        }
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
                mealType: booking.mealType || '',
                mealSupplementPerNight: booking.mealSupplementPerNight !== undefined && booking.mealSupplementPerNight !== null ? String(booking.mealSupplementPerNight) : '',
                currency: booking.currency || DEFAULT_CURRENCY_CODE,
                source: canonicalSource(booking.source),
                status: booking.status || 'Confirmed',
                advancePayment: booking.advancePayment !== undefined && booking.advancePayment !== null ? String(booking.advancePayment) : '',
                advancePaymentDate: booking.advancePaymentDate ? String(booking.advancePaymentDate).slice(0, 10) : '',
                fnbSale: booking.fnbSale !== undefined && booking.fnbSale !== null ? String(booking.fnbSale) : '',
                notes: booking.notes || '',
            });

            // An empty/absent mealNights means this stay was sold on a single
            // plan - which is every booking made before per-night meals
            // existed - so it restores into uniform mode, not an empty list.
            setPerNightMeals(
                Array.isArray(booking.mealNights) && booking.mealNights.length > 0
                    ? booking.mealNights.map((night: { date: string; mealType: MealType; supplement?: number }) => ({
                        date: String(night.date).slice(0, 10),
                        mealType: night.mealType,
                        supplement: night.supplement !== undefined && night.supplement !== null ? String(night.supplement) : '',
                    }))
                    : null
            );

            if (booking.groupId) {
                // A multi-unit reservation - restore every sibling unit into
                // the checklist instead of the single-unit dropdown path
                // below. No need to wait for the property's units to finish
                // loading first: the checklist looks unit names up by id at
                // render time, so populating this by id alone is enough.
                const groupBookings = await getBookingGroup(booking.groupId);
                if (cancelled) return;
                setEditingGroupId(booking.groupId);
                setEditingGroupBookingIds(groupBookings.map((b: { _id: string }) => b._id));
                setIsMultiUnit(true);
                setSelectedUnitPrices(
                    Object.fromEntries(
                        groupBookings.map((b: { unitId: string; pricePerNight?: number }) => [
                            b.unitId,
                            b.pricePerNight !== undefined && b.pricePerNight !== null ? String(b.pricePerNight) : '',
                        ])
                    )
                );
            } else {
                // Applied once the relevant property's units have finished
                // loading - see the pendingUnitId effect below.
                setPendingUnitId(booking.unitId ?? '');
            }
            setBookingLoading(false);
            setDirty(false);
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

    // Tracks which unit the price-per-night field was last auto-filled for,
    // so the price-fill effect below can tell "the user picked a different
    // unit" (should reload that unit's price) apart from "this effect just
    // re-ran for some unrelated reason" (shouldn't stomp a manual edit).
    // Seeded from the restored booking's own unit (see the pendingUnitId
    // effect below) so restoration finishing doesn't itself look like a
    // unit switch and overwrite the booking's saved price with the unit's
    // current default.
    const lastAutoFilledUnitIdRef = useRef<string | null>(null);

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
        lastAutoFilledUnitIdRef.current = pendingUnitId || null;
        setPendingUnitId(null);
    }, [pendingUnitId, unitsLoading]);

    // Apply the calendar's prefilled room once that property's units have loaded
    // (after the "clear unit on property change" effect above has run).
    useEffect(() => {
        const unitId = prefillUnitIdRef.current;
        if (!unitId || isEditMode || !units.some((u) => u._id === unitId)) return;
        prefillUnitIdRef.current = null;
        setForm((prev) => ({ ...prev, unitId }));
    }, [units, isEditMode]);

    // Several rooms dragged on the calendar: start in multi-room mode with
    // each of them ticked at its own default price. Waits for the property
    // too, since that is the fallback price for a unit without one.
    useEffect(() => {
        const wanted = prefillUnitIdsRef.current;
        if (!wanted || isEditMode || loading || activeUnits.length === 0) return;
        prefillUnitIdsRef.current = null;
        const prices: Record<string, string> = {};
        for (const unit of activeUnits) {
            if (!wanted.includes(unit._id)) continue;
            const defaultPrice = unit.pricePerNight ?? selectedProperty?.price;
            prices[unit._id] = defaultPrice !== undefined ? String(defaultPrice) : '';
        }
        if (Object.keys(prices).length < 2) return;
        setIsMultiUnit(true);
        setSelectedUnitPrices(prices);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeUnits, isEditMode, loading]);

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
    //
    // Re-fills (rather than only filling once while empty) whenever the unit
    // selection itself actually changes - picking a different unit from the
    // dropdown should load that unit's own rate, not keep showing whichever
    // unit's price happened to be there before. lastAutoFilledUnitIdRef
    // distinguishes a genuine unit switch from this effect just re-running
    // for an unrelated reason (e.g. the units list finishing a reload).
    useEffect(() => {
        // Also skip while restoring an existing booking - its own saved price
        // (however it compares to the unit's current default) always wins;
        // see isRestoringExistingBooking above for why pendingUnitId alone
        // isn't a wide enough guard for this.
        if (isRestoringExistingBooking || unitsLoading) return;
        if (unitsRequired && !form.unitId) return; // still waiting for the user to pick one

        const unitChanged = lastAutoFilledUnitIdRef.current !== (form.unitId || null);
        if (form.pricePerNight !== '' && !unitChanged) return;
        lastAutoFilledUnitIdRef.current = form.unitId || null;

        // Only ever autofill a NEW booking. A saved one keeps whatever it was
        // sold at, including nothing: a reservation that arrived from an OTA
        // has its own amount in its own currency, and filling the unit's LKR
        // rate into it made a $261.78 Booking.com stay read as "USD 60,000".
        // An empty price on an existing booking is information - it means
        // nobody recorded one - and inventing a figure hides that.
        if (isEditMode) return;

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

    // Only relevant when the property has meal plans on - a per-night amount
    // entered manually alongside the meal type (rates can vary by guest/deal,
    // so this isn't looked up from a fixed per-property table), added on top
    // of each unit's own room rate, e.g. HB at Rs 3,000 turns a Rs 35,000 room
    // into Rs 38,000/night.
    const mealSupplementPerNight = selectedProperty?.mealPlanEnabled ? (Number(form.mealSupplementPerNight) || 0) : 0;

    // Defaults to BB (the baseline plan) the moment a meal-plan property is
    // selected and nothing's been chosen yet - mirrors the single-unit
    // auto-select pattern above. Skipped while restoring an existing booking,
    // whose own saved mealType (possibly '') always wins.
    useEffect(() => {
        if (isRestoringExistingBooking) return;
        if (selectedProperty?.mealPlanEnabled && !form.mealType) {
            setForm((prev) => ({ ...prev, mealType: 'BB' }));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedProperty, isRestoringExistingBooking]);

    // The per-night list as everything downstream should read it: kept lined
    // up with the stay's current dates, and null whenever one plan covers
    // the whole stay. Derived rather than synced through an effect, so moving
    // the dates can't leave the rows briefly belonging to the old ones -
    // perNightMeals holds what was typed, this is what it means today.
    //
    // nights < 1 deliberately passes the rows through untouched: clearing
    // check-out to retype it goes through 0 nights, and re-cutting the list
    // at that moment would throw away work mid-edit.
    const mealNightRows = useMemo(() => {
        if (!selectedProperty?.mealPlanEnabled || perNightMeals === null) return null;
        return nights < 1 ? perNightMeals : resizeMealNights(perNightMeals, form.checkIn, nights);
    }, [selectedProperty, perNightMeals, form.checkIn, nights]);

    const isPerNightMeals = mealNightRows !== null;

    // The whole stay's meal money: the per-night list's own amounts when
    // meals vary, otherwise the single plan's rate across every night. This
    // is what prices a booking - not mealSupplementPerNight x nights, which
    // only tells the truth in uniform mode.
    const mealSupplementTotal = useMemo(() => {
        // No nights, no meals - matching what the uniform rate x nights gives
        // while check-out is cleared mid-edit, so the total doesn't briefly
        // show meals being charged on a stay of no length.
        if (!selectedProperty?.mealPlanEnabled || nights < 1) return 0;
        if (mealNightRows) return sumMealSupplements(mealNightRows);
        return mealSupplementPerNight * nights;
    }, [selectedProperty, mealNightRows, mealSupplementPerNight, nights]);

    const enablePerNightMeals = () => {
        if (nights < 1) return;
        setDirty(true);
        // Seeded from the plan already on screen, so switching over shows the
        // same total until something is actually changed.
        setPerNightMeals(buildMealNights(form.checkIn, nights, (form.mealType || 'BB') as MealType, form.mealSupplementPerNight));
    };

    const disablePerNightMeals = () => {
        setDirty(true);
        // Collapse onto the first night's plan: from here on the uniform
        // fields are what gets saved, so they have to carry something real
        // rather than whatever was in them before the switch was flipped.
        const first = mealNightRows?.[0];
        if (first) {
            setForm((prev) => ({ ...prev, mealType: first.mealType, mealSupplementPerNight: first.supplement }));
        }
        setPerNightMeals(null);
    };

    const updateMealNight = (index: number, patch: Partial<MealNightRow>) => {
        setDirty(true);
        // Patches the re-cut rows, not the raw ones: editing night 2 right
        // after shifting the dates has to land on the night the user can see.
        setPerNightMeals((prev) => {
            if (prev === null) return prev;
            const rows = nights < 1 ? prev : resizeMealNights(prev, form.checkIn, nights);
            return rows.map((row, i) => (i === index ? { ...row, ...patch } : row));
        });
    };

    const subtotal = useMemo(
        () => nights * (Number(form.pricePerNight) || 0) + mealSupplementTotal,
        [form.pricePerNight, mealSupplementTotal, nights]
    );

    // One line per checked unit, each keeping its own price - feeds both the
    // combined-invoice PDF (see invoicePdfRenderer.ts's repeating rows) and
    // this form's own summary sidebar while isMultiUnit is on. The meal
    // supplement (one plan for the whole group) is folded into each unit's
    // own rate the same way it is for a single-unit booking.
    const multiUnitLineItems = useMemo(
        () =>
            Object.entries(selectedUnitPrices).map(([unitId, price]) => {
                const unit = activeUnits.find((u) => u._id === unitId);
                const basePricePerNight = Number(price) || 0;
                const rowTotal = basePricePerNight * nights + mealSupplementTotal;
                // Meals varying night to night leave no single true rate for
                // this row, so what gets printed is the row's own average -
                // which keeps rate x nights = row total on the invoice. In
                // uniform mode this is exactly room rate + supplement, the
                // same figure as before per-night meals existed.
                const pricePerNight = nights > 0 ? rowTotal / nights : basePricePerNight;
                return { unitId, unitName: unit?.name ?? 'Unit', basePricePerNight, pricePerNight, nights, rowTotal };
            }),
        [selectedUnitPrices, activeUnits, nights, mealSupplementTotal]
    );

    const multiUnitSubtotal = useMemo(
        () => multiUnitLineItems.reduce((sum, item) => sum + item.rowTotal, 0),
        [multiUnitLineItems]
    );

    // What actually gets charged/invoiced - the combined total across every
    // selected unit in multi-unit mode, or the single price field otherwise.
    const effectiveSubtotal = isMultiUnit ? multiUnitSubtotal : subtotal;

    const advancePaymentAmount = useMemo(
        () => Number(form.advancePayment) || 0,
        [form.advancePayment]
    );

    const balanceDue = useMemo(
        () => effectiveSubtotal - advancePaymentAmount,
        [effectiveSubtotal, advancePaymentAmount]
    );

    const currencySymbol = useMemo(
        () => currencies.find((c) => c.code === form.currency)?.symbol ?? form.currency,
        [form.currency]
    );

    const isAdvanceUnlocked = form.status === 'Confirmed';

    const handleChange = (field: keyof typeof initialForm, value: string) => {
        setForm((prev) => ({ ...prev, [field]: value }));
        setDirty(true);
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
            guestCountry: country?.code ?? prev.guestCountry,
            guestPhone: local || prev.guestPhone,
        }));
        setDirty(true);
    };

    const toggleUnitSelection = (unit: Unit) => {
        setDirty(true);
        setSelectedUnitPrices((prev) => {
            if (prev[unit._id] !== undefined) {
                const next = { ...prev };
                delete next[unit._id];
                return next;
            }
            const defaultPrice = unit.pricePerNight ?? selectedProperty?.price;
            return { ...prev, [unit._id]: defaultPrice !== undefined ? String(defaultPrice) : '' };
        });
    };

    const updateUnitPrice = (unitId: string, value: string) => {
        setDirty(true);
        setSelectedUnitPrices((prev) => (prev[unitId] === undefined ? prev : { ...prev, [unitId]: value }));
    };

    const fullGuestPhone = (() => {
        const dialCode = countries.find((c) => c.code === form.guestCountry)?.dialCode ?? '';
        return form.guestPhone ? `${dialCode} ${form.guestPhone}` : form.guestPhone;
    })();
    const advancePaymentValue = isAdvanceUnlocked && form.advancePayment ? Number(form.advancePayment) : undefined;
    const advancePaymentDateValue = isAdvanceUnlocked && form.advancePaymentDate ? form.advancePaymentDate : undefined;
    const effectiveMealType = selectedProperty?.mealPlanEnabled ? (form.mealType || undefined) : undefined;
    // What goes on the wire for a stay whose meals vary. Sent alongside the
    // uniform fields rather than instead of them: the backend's
    // resolveMealPlan is the authority and derives mealType/supplement from
    // these rows, so this form never has to keep the three in agreement.
    const mealNightsPayload = mealNightRows && nights > 0
        ? mealNightRows.map((row) => ({ date: row.date, mealType: row.mealType, supplement: Number(row.supplement) || 0 }))
        : undefined;
    // The invoice's "Meal Type" field is free text, so a varied stay prints
    // as a tally ("HB x2, FB x1") where a uniform one still prints just "HB".
    const mealPlanLabel = selectedProperty?.mealPlanEnabled
        ? (mealNightRows ? summarizeMealPlan(mealNightRows) : (form.mealType || undefined))
        : undefined;
    const selectedUnit = units.find((u) => u._id === form.unitId) ?? (activeUnits.length === 1 ? activeUnits[0] : undefined);

    // Everything the invoice and WhatsApp messages need, from the saved booking.
    const buildInvoiceState = (): InvoiceState => {
        const base = {
            propertyId: form.propertyId,
            guestName: form.guestName,
            guestEmail: form.guestEmail,
            guestPhone: fullGuestPhone,
            guests: form.guests ? Number(form.guests) : 0,
            propertyTitle: selectedProperty?.title ?? '',
            checkIn: form.checkIn,
            checkOut: form.checkOut,
            nights,
            mealType: mealPlanLabel,
            currency: form.currency,
            currencySymbol,
            advancePayment: advancePaymentValue ?? 0,
            advancePaymentDate: advancePaymentDateValue ?? '',
            balanceDue,
            status: form.status,
            notes: form.notes,
        };
        if (isMultiUnit) {
            return {
                ...base,
                unitName: multiUnitLineItems.map((i) => i.unitName).join(', '),
                pricePerNight: 0,
                subtotal: multiUnitSubtotal,
                lineItems: multiUnitLineItems.map(({ unitName, pricePerNight, nights: n, rowTotal }) => ({ unitName, pricePerNight, nights: n, rowTotal })),
                groupBookingIds: editingGroupBookingIds,
            };
        }
        return {
            ...base,
            unitId: form.unitId,
            unitName: selectedUnit?.name ?? '',
            // Combined room rate + meal supplement - the invoice shows one
            // per-night figure (e.g. 35,000 + 3,000 HB supplement = 38,000).
            // Where meals vary by night that single figure can only be the
            // stay's average, which is what keeps the printed rate x nights
            // equal to the printed subtotal; the plan itself is spelled out
            // in the Meal Type field instead (see mealPlanLabel).
            pricePerNight: nights > 0
                ? subtotal / nights
                : (Number(form.pricePerNight) || 0) + mealSupplementPerNight,
            subtotal,
        };
    };

    const handleSubmit = async (e?: React.FormEvent) => {
        e?.preventDefault();

        if (isMultiUnit) {
            if (!form.propertyId || multiUnitLineItems.length < 2 || !form.guestName || !form.checkIn || !form.checkOut) {
                setMessage({ type: 'error', text: 'Please fill in all required fields and select at least 2 rooms.' });
                return;
            }
        } else if (!form.propertyId || (unitsRequired && !form.unitId) || !form.guestName || !form.checkIn || !form.checkOut) {
            setMessage({ type: 'error', text: 'Please fill in the guest name, dates and room.' });
            return;
        }
        if (nights < 1) {
            setMessage({ type: 'error', text: 'Check-out must be after check-in.' });
            return;
        }

        setSubmitting(true);
        setMessage(null);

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
            mealType: effectiveMealType,
            mealSupplementPerNight,
            mealNights: mealNightsPayload,
            currency: form.currency,
            source: form.source,
            status: form.status,
            advancePayment: advancePaymentValue,
            advancePaymentDate: advancePaymentDateValue,
            fnbSale: form.fnbSale !== '' ? Number(form.fnbSale) : null,
            notes: form.notes,
            totalPrice: subtotal,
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
            if (isMultiUnit) {
                const groupPayload = {
                    propertyId: form.propertyId,
                    guestName: form.guestName,
                    guestEmail: form.guestEmail,
                    guestCountry: form.guestCountry,
                    guestPhone: fullGuestPhone,
                    guests: form.guests ? Number(form.guests) : undefined,
                    checkIn: form.checkIn,
                    checkOut: form.checkOut,
                    mealType: effectiveMealType,
                    mealSupplementPerNight,
                    mealNights: mealNightsPayload,
                    currency: form.currency,
                    source: form.source,
                    status: form.status,
                    advancePayment: advancePaymentValue,
                    advancePaymentDate: advancePaymentDateValue,
                    fnbSale: form.fnbSale !== '' ? Number(form.fnbSale) : null,
                    notes: form.notes,
                    units: multiUnitLineItems.map((item) => ({
                        unitId: item.unitId,
                        pricePerNight: item.basePricePerNight,
                        totalPrice: item.rowTotal,
                    })),
                };

                if (isEditMode && editingGroupId) {
                    const { bookings: updated } = await updateGroupBooking(editingGroupId, groupPayload);
                    setEditingGroupBookingIds(updated.map((b: { _id: string }) => b._id));
                } else {
                    const { bookings: created } = await createGroupBooking(groupPayload);
                    setEditingGroupId(created[0]?.groupId ?? null);
                    setEditingGroupBookingIds(created.map((b: { _id: string }) => b._id));
                    if (created[0]?._id) openSaved(created[0]._id);
                }
            } else if (isEditMode && bookingId) {
                await updateBooking(bookingId, payload);
            } else {
                const created = await createBooking(payload);
                openSaved(created._id);
            }

            setDirty(false);
            setMessage({
                type: 'success',
                text: isEditMode ? 'Changes saved.' : 'Booking created - you can now send the invoice and WhatsApp message.',
            });
            onChanged?.();
        } catch (error) {
            if (axios.isAxiosError(error) && error.response?.status === 409) {
                setMessage({ type: 'error', text: error.response.data?.message ?? 'This room is already booked for those dates.' });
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

    const handleDelete = async () => {
        if (!bookingId) return;
        const isGroup = editingGroupId && editingGroupBookingIds.length > 1;
        const confirmMessage = isGroup
            ? `Cancel this booking? It covers ${editingGroupBookingIds.length} rooms, all will be cancelled and leave the calendar. It stays in Bookings, marked Cancelled.`
            : 'Cancel this booking? It leaves the calendar but stays in Bookings, marked Cancelled.';
        if (!window.confirm(confirmMessage)) return;

        setDeleting(true);
        try {
            if (isGroup) {
                await Promise.all(editingGroupBookingIds.map((bid) => deleteBooking(bid)));
            } else {
                await deleteBooking(bookingId);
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
            close();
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

    const field =
        'h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/20 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground';
    const label = 'mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground';

    const money = (v: number) => `${form.currency} ${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const roomBadge = isMultiUnit
        ? { title: `${multiUnitLineItems.length || 0} rooms`, sub: 'Group booking' }
        : selectedUnit
          ? { title: selectedUnit.name, sub: selectedUnit.type ?? selectedProperty?.title ?? '' }
          : { title: selectedProperty?.title ?? 'Booking', sub: selectedProperty?.type ?? '' };
    const guestsCount = Number(form.guests) || 0;
    const setGuests = (n: number) => handleChange('guests', n > 0 ? String(n) : '');

    const wrap = (content: React.ReactNode) =>
        isModal ? (
            // Scrolls as a whole; the inner min-h-full box centres the card when
            // it fits and lets it start at the top when it's taller than the screen.
            <div className="fixed inset-0 z-[80] overflow-y-auto bg-black/45 backdrop-blur-[1px]">
                <div className="flex min-h-full items-center justify-center p-3 sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && close()}>
                    <div className="w-full max-w-5xl overflow-hidden rounded-xl border border-border bg-card shadow-2xl">{content}</div>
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
                <button type="button" onClick={close} aria-label="Close" className="ml-auto flex h-8 w-8 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted hover:text-foreground lg:ml-0">
                    <X className="h-4 w-4" />
                </button>
            </div>

            <div className="grid lg:grid-cols-[minmax(0,1fr)_320px]">
                {/* Left: details */}
                <div className="px-4 sm:px-5">
                    {message && (
                        <div
                            className={`mt-3 rounded-md border px-3 py-2 text-sm ${
                                message.type === 'success'
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300'
                                    : 'border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300'
                            }`}
                        >
                            {message.text}
                        </div>
                    )}

                    <Section title="Stay" extra={<span className="text-sm font-semibold text-primary">· {nights} {nights === 1 ? 'night' : 'nights'}</span>}>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                                <label className={label}>Check-in</label>
                                <input type="date" value={form.checkIn} onChange={(e) => handleChange('checkIn', e.target.value)} className={field} required />
                            </div>
                            <div>
                                <label className={label}>Check-out</label>
                                <input type="date" value={form.checkOut} min={form.checkIn || undefined} onChange={(e) => handleChange('checkOut', e.target.value)} className={field} required />
                            </div>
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
                                    onCountryChange={(code) => handleChange('guestCountry', code)}
                                    onPhoneChange={(value) => handleChange('guestPhone', value)}
                                />
                            </div>
                            <div>
                                <label className={label}>Email</label>
                                <input type="email" value={form.guestEmail} onChange={(e) => handleChange('guestEmail', e.target.value)} placeholder="name@example.com" className={field} />
                            </div>
                        </div>
                    </Section>

                    <Section title="Booking">
                        <div className="grid gap-3 sm:grid-cols-3">
                            {!isPropertyLocked && (
                                <div className="sm:col-span-3">
                                    <label className={label}>Property *</label>
                                    <select value={form.propertyId} onChange={(e) => handleChange('propertyId', e.target.value)} required className={field}>
                                        <option value="">Select a property</option>
                                        {properties.map((p) => (
                                            <option key={p._id} value={p._id}>{p.title}</option>
                                        ))}
                                    </select>
                                </div>
                            )}
                            {unitsRequired && !isEditMode && (
                                <label className="flex items-center gap-2 text-sm text-foreground sm:col-span-3">
                                    <input
                                        type="checkbox"
                                        checked={isMultiUnit}
                                        onChange={(e) => {
                                            setIsMultiUnit(e.target.checked);
                                            setSelectedUnitPrices({});
                                            setDirty(true);
                                        }}
                                        className="h-4 w-4 rounded border-input accent-[var(--primary)]"
                                    />
                                    This guest is booking more than one room
                                </label>
                            )}

                            {unitsRequired && !isMultiUnit && (
                                <div>
                                    <label className={label}>Room *</label>
                                    <select
                                        value={form.unitId}
                                        onChange={(e) => handleChange('unitId', e.target.value)}
                                        required
                                        disabled={!relevantPropertyId || unitsLoading}
                                        className={field}
                                    >
                                        <option value="">{unitsLoading ? 'Loading rooms…' : 'Select a room'}</option>
                                        {activeUnits.map((unit) => (
                                            <option key={unit._id} value={unit._id}>{unit.name}</option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            {unitsRequired && isMultiUnit && (
                                <div className="sm:col-span-3">
                                    <label className={label}>Rooms * (one invoice)</label>
                                    <div className="divide-y divide-border rounded-md border border-input">
                                        {activeUnits.map((unit) => {
                                            const checked = selectedUnitPrices[unit._id] !== undefined;
                                            return (
                                                <div key={unit._id} className="flex items-center gap-3 px-3 py-2">
                                                    <input type="checkbox" checked={checked} onChange={() => toggleUnitSelection(unit)} className="h-4 w-4 shrink-0 accent-[var(--primary)]" />
                                                    <span className="flex-1 text-sm text-foreground">{unit.name}</span>
                                                    {checked && (
                                                        <div className="flex shrink-0 items-center rounded-lg border border-input">
                                                            <span className="rounded-l-lg border-r border-input bg-muted px-2 py-1.5 text-xs text-muted-foreground">{form.currency}</span>
                                                            <input
                                                                type="number"
                                                                min={0}
                                                                step="0.01"
                                                                value={selectedUnitPrices[unit._id]}
                                                                onChange={(e) => updateUnitPrice(unit._id, e.target.value)}
                                                                aria-label={`${unit.name} rate per night`}
                                                                className="w-28 rounded-r-lg bg-transparent px-2 py-1.5 text-right text-sm text-foreground outline-none"
                                                            />
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                    <p className="mt-1 text-xs text-muted-foreground">{multiUnitLineItems.length} selected - pick at least 2.</p>
                                </div>
                            )}

                            <div>
                                <label className={label}>Source</label>
                                <select value={form.source} onChange={(e) => handleChange('source', e.target.value)} className={field}>
                                    {sourceOptionsFor(form.source).map((s) => (
                                        <option key={s} value={s}>{s}</option>
                                    ))}
                                </select>
                            </div>
                            <div className={unitsRequired && !isMultiUnit ? '' : 'sm:col-span-2'}>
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
                        </div>
                    </Section>

                    <Section title="Advance & F&B" extra={<span className="ml-auto text-xs text-muted-foreground">Optional{!isAdvanceUnlocked && ' · advance only for confirmed bookings'}</span>}>
                        <div className="grid gap-3 sm:grid-cols-3">
                            <div>
                                <label className={label}>Advance amount</label>
                                <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    disabled={!isAdvanceUnlocked}
                                    value={form.advancePayment}
                                    onChange={(e) => handleChange('advancePayment', e.target.value)}
                                    placeholder="0.00"
                                    className={`${field} text-right`}
                                />
                            </div>
                            <div>
                                <label className={label}>Advance date</label>
                                <input type="date" disabled={!isAdvanceUnlocked} value={form.advancePaymentDate} onChange={(e) => handleChange('advancePaymentDate', e.target.value)} className={field} />
                            </div>
                            <div>
                                <label className={label}>F&amp;B sale</label>
                                <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    value={form.fnbSale}
                                    onChange={(e) => handleChange('fnbSale', e.target.value)}
                                    placeholder="0.00"
                                    className={`${field} text-right`}
                                />
                            </div>
                        </div>
                        <div className="mt-3">
                            <label className={label}>Notes</label>
                            <textarea value={form.notes} onChange={(e) => handleChange('notes', e.target.value)} rows={1} className={`${field} h-auto resize-y py-1.5`} placeholder="Special requests, arrival time…" />
                        </div>
                    </Section>
                </div>

                {/* Right: tariff, summary, actions */}
                <aside className="space-y-3 border-t border-border bg-muted/40 px-4 py-3 sm:px-5 lg:border-l lg:border-t-0">
                    <div className="flex items-baseline gap-2">
                        <span className="h-3.5 w-1 self-center rounded-full bg-gold" aria-hidden />
                        <h3 className="text-xs font-bold uppercase tracking-wide text-foreground">Tariff</h3>
                    </div>

                    <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
                        <label className="text-sm font-medium text-primary">Currency</label>
                        <select value={form.currency} onChange={(e) => handleChange('currency', e.target.value)} className={field}>
                            {currencies.map((c) => (
                                <option key={c.code} value={c.code}>{c.code}</option>
                            ))}
                        </select>
                        {!isMultiUnit && (
                            <>
                                <label className="text-sm font-medium text-primary">Rate / night</label>
                                <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    value={form.pricePerNight}
                                    onChange={(e) => handleChange('pricePerNight', e.target.value)}
                                    placeholder="0.00"
                                    className={`${field} text-right font-semibold`}
                                />
                            </>
                        )}
                        {selectedProperty?.mealPlanEnabled && !isPerNightMeals && (
                            <>
                                <label className="text-sm font-medium text-primary">Meal plan</label>
                                <div className="flex min-w-0 gap-2">
                                    <select value={form.mealType} onChange={(e) => handleChange('mealType', e.target.value)} className={`${field.replace('w-full', '')} w-16 shrink-0 px-1.5`}>
                                        {MEAL_TYPES.map((mt) => (
                                            <option key={mt} value={mt}>{mt}</option>
                                        ))}
                                    </select>
                                    <input
                                        type="number"
                                        min={0}
                                        step="0.01"
                                        value={form.mealSupplementPerNight}
                                        onChange={(e) => handleChange('mealSupplementPerNight', e.target.value)}
                                        placeholder="per night"
                                        aria-label="Meal supplement per night"
                                        className={`${field} min-w-0 text-right`}
                                    />
                                </div>
                                <span aria-hidden />
                                <button
                                    type="button"
                                    onClick={enablePerNightMeals}
                                    disabled={nights < 1}
                                    title={nights < 1 ? 'Pick the dates first' : undefined}
                                    className="justify-self-start text-xs font-medium text-primary underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline"
                                >
                                    Different meals each night
                                </button>
                            </>
                        )}
                    </div>

                    {/* One row per night, for a stay that isn't on the same
                        plan throughout - e.g. night 1 HB, night 2 FB. Replaces
                        the single meal row above rather than sitting next to
                        it, so there's only ever one place the plan is set. */}
                    {mealNightRows && (
                        <div className="space-y-1.5 rounded-lg border border-border bg-card px-2.5 py-2">
                            <div className="flex items-baseline justify-between gap-2">
                                <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Meals by night</span>
                                <button
                                    type="button"
                                    onClick={disablePerNightMeals}
                                    className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                                >
                                    Same every night
                                </button>
                            </div>
                            <ul className="space-y-1">
                                {mealNightRows.map((row, index) => (
                                    <li key={row.date} className="grid grid-cols-[minmax(0,1fr)_3.5rem_minmax(0,4.75rem)] items-center gap-1.5">
                                        <span className="truncate text-xs text-muted-foreground">
                                            <span className="tabular-nums">{index + 1}.</span> {formatNightLabel(row.date)}
                                        </span>
                                        <select
                                            value={row.mealType}
                                            onChange={(e) => updateMealNight(index, { mealType: e.target.value as MealType })}
                                            aria-label={`Meal plan for night ${index + 1}`}
                                            className={`${field} px-1`}
                                        >
                                            {MEAL_TYPES.map((mt) => (
                                                <option key={mt} value={mt}>{mt}</option>
                                            ))}
                                        </select>
                                        <input
                                            type="number"
                                            min={0}
                                            step="0.01"
                                            value={row.supplement}
                                            onChange={(e) => updateMealNight(index, { supplement: e.target.value })}
                                            placeholder="0"
                                            aria-label={`Meal supplement for night ${index + 1}`}
                                            className={`${field} min-w-0 text-right`}
                                        />
                                    </li>
                                ))}
                            </ul>
                            <p className="text-[11px] leading-snug text-muted-foreground">
                                Supplement per night, on top of the room rate.
                            </p>
                        </div>
                    )}

                    <div className="space-y-1 border-t border-dashed border-border pt-3 text-xs">
                        {isMultiUnit ? (
                            multiUnitLineItems.map((item) => (
                                <div key={item.unitId} className="flex justify-between text-muted-foreground">
                                    <span>{item.unitName} · {item.pricePerNight.toLocaleString()} × {item.nights}</span>
                                    <span className="tabular-nums text-foreground">{money(item.rowTotal)}</span>
                                </div>
                            ))
                        ) : (
                            <>
                                <div className="flex justify-between text-muted-foreground">
                                    <span>Room rate · {(Number(form.pricePerNight) || 0).toLocaleString()} × {nights}</span>
                                    <span className="tabular-nums text-foreground">{money((Number(form.pricePerNight) || 0) * nights)}</span>
                                </div>
                                {mealSupplementTotal > 0 && (
                                    <div className="flex justify-between text-muted-foreground">
                                        <span>
                                            {mealNightRows
                                                ? `Meals · ${summarizeMealPlan(mealNightRows)}`
                                                : `${form.mealType} supplement · ${mealSupplementPerNight.toLocaleString()} × ${nights}`}
                                        </span>
                                        <span className="tabular-nums text-foreground">{money(mealSupplementTotal)}</span>
                                    </div>
                                )}
                            </>
                        )}
                        {Number(form.fnbSale) > 0 && (
                            <div className="flex justify-between text-muted-foreground">
                                <span>F&amp;B sale (recorded separately)</span>
                                <span className="tabular-nums text-foreground">{money(Number(form.fnbSale))}</span>
                            </div>
                        )}
                    </div>

                    <div className="rounded-lg border border-border bg-card px-3 py-2.5">
                        <div className="flex items-baseline justify-between">
                            <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Total</span>
                            <span className="text-lg font-bold tabular-nums text-foreground">{money(effectiveSubtotal)}</span>
                        </div>
                        <div className="mt-1.5 space-y-0.5 text-xs">
                            <div className="flex justify-between text-muted-foreground">
                                <span>Stay · {nights} {nights === 1 ? 'night' : 'nights'}</span>
                                <span className="tabular-nums">{money(effectiveSubtotal)}</span>
                            </div>
                            <div className="flex justify-between text-muted-foreground">
                                <span>Advance</span>
                                <span className="tabular-nums">{advancePaymentAmount > 0 ? `− ${money(advancePaymentAmount)}` : money(0)}</span>
                            </div>
                            <div className="flex justify-between font-semibold text-foreground">
                                <span>Balance due</span>
                                <span className="tabular-nums">{money(balanceDue)}</span>
                            </div>
                        </div>
                    </div>

                    <button
                        type="submit"
                        disabled={submitting || deleting || (isEditMode && !dirty)}
                        className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 disabled:opacity-50"
                    >
                        {submitting ? 'Saving…' : isEditMode ? (dirty ? 'Save changes' : <><Check className="h-4 w-4" /> Saved</>) : isMultiUnit ? 'Reserve rooms' : 'Reserve'}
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
                                    This booking is cancelled. To restore it, choose Confirmed or Pending and save.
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
