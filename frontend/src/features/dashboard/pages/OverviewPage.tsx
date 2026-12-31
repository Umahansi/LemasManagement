import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { BedDouble, Building2, CalendarRange, LogIn, LogOut, MapPin, Moon, SlidersHorizontal, Wallet } from 'lucide-react';
import { getProperties, type Property } from '../../properties/services/propertyService';
import { getBookings } from '../../bookings/services/bookingService';
import { getUnits, type Unit } from '../../properties/services/unitService';
import { useAuth } from '../../auth/AuthContext';
import { useSelectedProperty } from '../../../shared/SelectedPropertyContext';
import UpcomingMovements from '../components/UpcomingMovements';
import type { DashboardBooking } from '../types';
import { bookingTotal } from '../../bookings/utils/bookingTotal';

const DAY_MS = 24 * 60 * 60 * 1000;
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const isActive = (b: DashboardBooking) => (b.status ?? '').toLowerCase() !== 'cancelled';

const pageVariants = { hidden: {}, show: { transition: { staggerChildren: 0.06 } } };
const itemVariants = { hidden: { opacity: 0, y: 12 }, show: { opacity: 1, y: 0 } };

// One reservation per row - a multi-room group booking counts once.
function uniqueStays(list: DashboardBooking[]) {
    const seen = new Set<string>();
    return list.filter((b) => {
        if (!b.groupId) return true;
        if (seen.has(b.groupId)) return false;
        seen.add(b.groupId);
        return true;
    });
}

function Stat({
    icon: Icon,
    label,
    value,
    hint,
    tone = 'default',
}: {
    icon: typeof LogIn;
    label: string;
    value: React.ReactNode;
    hint?: string;
    tone?: 'default' | 'gold';
}) {
    return (
        <motion.div variants={itemVariants} className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <span className={`flex h-7 w-7 items-center justify-center rounded-md ${tone === 'gold' ? 'bg-gold-soft text-gold' : 'bg-secondary text-secondary-foreground'}`}>
                    <Icon className="h-3.5 w-3.5" />
                </span>
                {label}
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-foreground">{value}</div>
            {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
        </motion.div>
    );
}

function OverviewPage() {
    const { selectedProperty } = useSelectedProperty();
    const [properties, setProperties] = useState<Property[]>([]);
    const [bookings, setBookings] = useState<DashboardBooking[]>([]);
    const [loading, setLoading] = useState(true);
    const [units, setUnits] = useState<Unit[]>([]);
    const { isAdmin, canSee } = useAuth();

    useEffect(() => {
        let cancelled = false;
        Promise.all([getProperties(), getBookings()])
            .then(([propertyData, bookingData]) => {
                if (cancelled) return;
                setProperties(propertyData);
                setBookings(bookingData);
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const propertyMap = useMemo(() => {
        const map: Record<string, Property> = {};
        properties.forEach((p) => {
            map[p._id] = p;
        });
        return map;
    }, [properties]);

    // Room types of the selected property, for the summary chips.
    const selectedId = selectedProperty?._id;
    useEffect(() => {
        if (!selectedId) return;
        let cancelled = false;
        getUnits(selectedId).then((data) => {
            if (!cancelled) setUnits(data);
        });
        return () => {
            cancelled = true;
        };
    }, [selectedId]);
    const roomTypes = useMemo(() => {
        if (!selectedId) return [];
        const map = new Map<string, Unit[]>();
        units
            .filter((u) => u.propertyId === selectedId)
            .forEach((u) => {
                const key = u.type?.trim() || 'Rooms';
                map.set(key, [...(map.get(key) ?? []), u]);
            });
        return [...map.entries()]
            .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
            .map(([type, rooms]) => ({ type, count: rooms.length, active: rooms.filter((r) => r.status === 'Active').length }));
    }, [units, selectedId]);

    // The property picked at the top of the app, or everything when none is.
    const property = useMemo(
        () => (selectedProperty ? (propertyMap[selectedProperty._id] ?? selectedProperty) : null),
        [selectedProperty, propertyMap]
    );
    const scoped = useMemo(
        () => bookings.filter((b) => isActive(b) && (!property || b.propertyId === property._id)),
        [bookings, property]
    );

    const now = new Date();
    const today = dayStart(now);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
    const daysInMonth = Math.round((monthEnd - monthStart) / DAY_MS);

    const stats = (() => {
        const inDay = (b: DashboardBooking) => dayStart(new Date(b.checkIn));
        const outDay = (b: DashboardBooking) => dayStart(new Date(b.checkOut));
        const arrivals = uniqueStays(scoped.filter((b) => inDay(b) === today));
        const departures = uniqueStays(scoped.filter((b) => outDay(b) === today));
        const inHouseStays = uniqueStays(scoped.filter((b) => inDay(b) <= today && outDay(b) > today));
        const guestsTonight = inHouseStays.reduce((n, b) => n + (b.guests ?? 0), 0);

        const roomsOf = (p: Property) => Math.max(1, p.unitsSummary?.count ?? 1);
        const rooms = property ? roomsOf(property) : Math.max(1, properties.reduce((n, p) => n + roomsOf(p), 0));
        let bookedNights = 0;
        let revenue = 0;
        let revenueUSD = 0;
        scoped.forEach((b) => {
            const from = Math.max(monthStart, inDay(b));
            const to = Math.min(monthEnd, outDay(b));
            if (to > from) bookedNights += Math.round((to - from) / DAY_MS);
            // Revenue: confirmed bookings checking in this month, totalled
            // separately per currency (no conversion between them).
            if (b.status === 'Confirmed' && inDay(b) >= monthStart && inDay(b) < monthEnd) {
                if (b.currency === 'USD') revenueUSD += bookingTotal(b) ?? 0;
                else revenue += bookingTotal(b) ?? 0;
            }
        });
        const totalNights = rooms * daysInMonth;
        const booked = Math.min(bookedNights, totalNights);
        return {
            arrivals: arrivals.length,
            departures: departures.length,
            inHouse: inHouseStays.length,
            guestsTonight,
            occupancy: Math.round((booked / totalNights) * 100),
            bookedNights: booked,
            totalNights,
            revenue,
            revenueUSD,
        };
    })();

    if (loading) {
        return (
            <div className="space-y-4 p-4 sm:p-6" aria-busy="true">
                <div className="h-48 animate-pulse rounded-2xl bg-muted" />
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
                    {Array.from({ length: 5 }).map((_, i) => (
                        <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />
                    ))}
                </div>
            </div>
        );
    }

    const monthName = now.toLocaleDateString(undefined, { month: 'long' });
    const roomCount = property ? Math.max(1, property.unitsSummary?.count ?? 1) : 0;

    return (
        <motion.div variants={pageVariants} initial="hidden" animate="show" className="flex flex-col gap-4 p-4 sm:p-6">
            {/* Hero: the selected property's cover photo */}
            <motion.section variants={itemVariants} className="relative isolate overflow-hidden rounded-2xl border border-border bg-sidebar shadow-sm">
                {property?.coverImage ? (
                    <img
                        src={property.coverImage}
                        alt=""
                        className="absolute inset-0 -z-10 h-full w-full object-cover"
                        style={{ objectPosition: property.coverImagePosition ?? 'center' }}
                    />
                ) : (
                    <div className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_85%_15%,var(--sidebar-primary)_0,transparent_45%)] opacity-40" />
                )}
                <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/30 to-black/5" />
                <div className="flex min-h-[200px] flex-wrap items-end justify-between gap-4 p-5 sm:min-h-[260px] sm:p-7">
                    <div className="min-w-0 text-white">
                        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/75">
                            {now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                        </p>
                        <h2 className="mt-1 truncate text-2xl font-bold sm:text-3xl">{property ? property.title : 'All properties'}</h2>
                        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/85">
                            {property ? (
                                <>
                                    {property.location && (
                                        <span className="inline-flex items-center gap-1">
                                            <MapPin className="h-3.5 w-3.5" /> {property.location}
                                        </span>
                                    )}
                                    {property.type && <span>{property.type}</span>}
                                    <span className="inline-flex items-center gap-1">
                                        <BedDouble className="h-3.5 w-3.5" /> {roomCount} {roomCount === 1 ? 'room' : 'rooms'}
                                    </span>
                                </>
                            ) : (
                                <span className="inline-flex items-center gap-1">
                                    <Building2 className="h-3.5 w-3.5" /> {properties.length} properties · pick one at the top to focus on it
                                </span>
                            )}
                        </p>
                    </div>
                    {property && (
                        <div className="flex flex-wrap gap-2">
                            {canSee('calendar') && <Link
                                to={`/properties/${property._id}/calendar`}
                                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/15 px-3 text-sm font-semibold text-white backdrop-blur hover:bg-white/25"
                            >
                                <CalendarRange className="h-4 w-4" /> Calendar
                            </Link>}
                            {canSee('bookings') && <Link
                                to={`/properties/${property._id}/bookings`}
                                className="inline-flex h-9 items-center rounded-lg bg-sidebar-primary px-3 text-sm font-semibold text-sidebar-primary-foreground hover:brightness-105"
                            >
                                Bookings
                            </Link>}
                        </div>
                    )}
                </div>
            </motion.section>

            {property && roomTypes.length > 0 && (
                <motion.section variants={itemVariants} className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-4 py-3 shadow-sm">
                    <span className="mr-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">Room types</span>
                    {roomTypes.map((t) => (
                        <span key={t.type} className="inline-flex items-center gap-2 rounded-lg border border-border bg-muted/40 py-1 pl-1 pr-2.5" title={t.active !== t.count ? `${t.active} of ${t.count} active` : undefined}>
                            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-secondary text-secondary-foreground">
                                <BedDouble className="h-3.5 w-3.5" />
                            </span>
                            <span className="text-sm font-semibold text-foreground">{t.type}</span>
                            <span className="rounded-full bg-card px-1.5 text-xs font-bold tabular-nums text-foreground ring-1 ring-border">× {t.count}</span>
                        </span>
                    ))}
                    {isAdmin() && (
                        <Link to={`/properties/${property._id}/settings`} className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                            <SlidersHorizontal className="h-3.5 w-3.5" /> Manage
                        </Link>
                    )}
                </motion.section>
            )}

            {/* Key numbers */}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
                <Stat icon={LogIn} label="Arrivals today" value={stats.arrivals} />
                <Stat icon={LogOut} label="Check-outs today" value={stats.departures} />
                <Stat icon={Moon} label="In-house tonight" value={stats.inHouse} hint={stats.guestsTonight ? `${stats.guestsTonight} guests` : undefined} />
                <Stat icon={BedDouble} label={`${monthName} occupancy`} value={`${stats.occupancy}%`} hint={`${stats.bookedNights}/${stats.totalNights} room-nights`} />
                {canSee('finance') && <Stat
                    icon={Wallet}
                    label={`${monthName} revenue`}
                    value={
                        <>
                            <p>Rs {stats.revenue.toLocaleString()}</p>
                            <p className="text-lg text-muted-foreground">USD {stats.revenueUSD.toLocaleString()}</p>
                        </>
                    }
                    hint="Confirmed bookings"
                    tone="gold"
                />}
            </div>

            <UpcomingMovements bookings={scoped} propertyMap={propertyMap} />
        </motion.div>
    );
}

export default OverviewPage;
