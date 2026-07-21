import { useEffect, useMemo, useState } from 'react';
import { endOfMonth, format, isWithinInterval, startOfMonth, subMonths } from 'date-fns';
import { motion } from 'framer-motion';
import { getProperties } from '../../properties/services/propertyService';
import { getBookings } from '../../bookings/services/bookingService';
import { getGuests } from '../../guests/services/guestService';
import { getTeam } from '../services/dashboardService';
import { currencies, DEFAULT_CURRENCY_CODE } from '../../bookings/constants/currencies';
import StatCard from '../components/StatCard';
import RevenueTrendChart from '../components/RevenueTrendChart';
import BookingsBySourceChart from '../components/BookingsBySourceChart';
import RecentBookingsTable from '../components/RecentBookingsTable';
import TeamMembersCard from '../components/TeamMembersCard';
import type { DashboardBooking, DashboardGuest, TeamMember } from '../types';

type Property = { _id: string; title: string; location: string; price?: number };

// Mirrors the source options offered on the booking form (BookingFormPage.tsx)
// - not centralized anywhere in this codebase today, so kept local like every
// other place that lists them.
const BOOKING_SOURCES = ['Manual', 'Booking.com', 'Airbnb', 'Walk-in'];

const pageVariants = {
    hidden: {},
    show: { transition: { staggerChildren: 0.08 } },
};

function OverviewPage() {
    const [properties, setProperties] = useState<Property[]>([]);
    const [bookings, setBookings] = useState<DashboardBooking[]>([]);
    const [guests, setGuests] = useState<DashboardGuest[]>([]);
    const [team, setTeam] = useState<TeamMember[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const load = async () => {
            setLoading(true);
            const [propertyData, bookingData, guestData, teamData] = await Promise.all([
                getProperties(),
                getBookings(),
                getGuests(),
                getTeam(),
            ]);
            setProperties(propertyData);
            setBookings(bookingData);
            setGuests(guestData);
            setTeam(teamData);
            setLoading(false);
        };
        load();
    }, []);

    const propertyMap = useMemo(() => {
        const map: Record<string, Property> = {};
        properties.forEach((p) => { map[p._id] = p; });
        return map;
    }, [properties]);

    const currencySymbol = currencies.find((c) => c.code === DEFAULT_CURRENCY_CODE)?.symbol ?? DEFAULT_CURRENCY_CODE;

    // "Now" is captured once per mount rather than recomputed per render, so
    // the month boundaries below stay stable across re-renders.
    const [now] = useState(() => new Date());
    const thisMonthStart = useMemo(() => startOfMonth(now), [now]);
    const thisMonthEnd = useMemo(() => endOfMonth(now), [now]);
    const lastMonthStart = useMemo(() => startOfMonth(subMonths(now, 1)), [now]);
    const lastMonthEnd = useMemo(() => endOfMonth(subMonths(now, 1)), [now]);

    const inRange = (dateStr: string, start: Date, end: Date) =>
        isWithinInterval(new Date(dateStr), { start, end });

    const isLkr = (b: DashboardBooking) => !b.currency || b.currency === 'LKR';
    const hasNonLkrBookings = useMemo(() => bookings.some((b) => b.currency && b.currency !== 'LKR'), [bookings]);

    const thisMonthBookings = useMemo(
        () => bookings.filter((b) => inRange(b.checkIn, thisMonthStart, thisMonthEnd)),
        [bookings, thisMonthStart, thisMonthEnd]
    );
    const lastMonthBookings = useMemo(
        () => bookings.filter((b) => inRange(b.checkIn, lastMonthStart, lastMonthEnd)),
        [bookings, lastMonthStart, lastMonthEnd]
    );

    const trendPercent = (current: number, previous: number): number | null =>
        previous === 0 ? null : ((current - previous) / previous) * 100;

    // "Revenue" only counts Confirmed bookings - a Pending one isn't realized
    // income yet, matching the chart's own "Confirmed bookings" caption below.
    const sumRevenue = (list: DashboardBooking[]) =>
        list.filter((b) => isLkr(b) && b.status === 'Confirmed').reduce((sum, b) => sum + (b.totalPrice ?? 0), 0);

    const thisMonthRevenue = useMemo(() => sumRevenue(thisMonthBookings), [thisMonthBookings]);
    const lastMonthRevenue = useMemo(() => sumRevenue(lastMonthBookings), [lastMonthBookings]);

    const thisMonthGuests = useMemo(
        () => guests.filter((g) => inRange(g.checkIn, thisMonthStart, thisMonthEnd)),
        [guests, thisMonthStart, thisMonthEnd]
    );
    const lastMonthGuests = useMemo(
        () => guests.filter((g) => inRange(g.checkIn, lastMonthStart, lastMonthEnd)),
        [guests, lastMonthStart, lastMonthEnd]
    );

    // Last 6 calendar months (oldest -> newest), each bucketed by check-in date.
    const monthlySeries = useMemo(() => {
        return Array.from({ length: 6 }, (_, i) => {
            const monthDate = subMonths(now, 5 - i);
            const start = startOfMonth(monthDate);
            const end = endOfMonth(monthDate);
            const monthBookings = bookings.filter((b) => inRange(b.checkIn, start, end));
            return {
                month: format(monthDate, 'MMM'),
                revenue: sumRevenue(monthBookings),
                count: monthBookings.length,
            };
        });
    }, [bookings, now]);

    const bookingsBySource = useMemo(() => {
        const counts = new Map<string, number>(BOOKING_SOURCES.map((s) => [s, 0]));
        bookings.forEach((b) => {
            // Case-insensitive match - the iCal sync always writes source as
            // lowercase 'booking.com' (see icalSync.ts), which never equals
            // the canonical 'Booking.com' label under a strict comparison and
            // was silently falling into "Other" instead.
            const canonical = BOOKING_SOURCES.find((s) => s.toLowerCase() === (b.source ?? '').toLowerCase());
            const key = canonical ?? 'Other';
            counts.set(key, (counts.get(key) ?? 0) + 1);
        });
        return Array.from(counts.entries()).map(([source, count]) => ({ source, count }));
    }, [bookings]);

    const recentBookings = useMemo(
        () => [...bookings].sort((a, b) => new Date(b.checkIn).getTime() - new Date(a.checkIn).getTime()).slice(0, 6),
        [bookings]
    );

    const formatCurrency = (value: number) => `${currencySymbol} ${value.toLocaleString()}`;

    if (loading) return <div className="p-4 text-muted-foreground">Loading dashboard...</div>;

    return (
        <motion.div
            variants={pageVariants}
            initial="hidden"
            animate="show"
            className="flex flex-col gap-4 p-4 sm:p-6"
        >
            <div>
                <p className="text-sm text-muted-foreground">Here's what's happening across Lemas Management.</p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard
                    label="This Month's Bookings"
                    value={thisMonthBookings.length}
                    trendPercent={trendPercent(thisMonthBookings.length, lastMonthBookings.length)}
                    accent="blue"
                />
                <StatCard
                    label="New Guests"
                    value={thisMonthGuests.length}
                    trendPercent={trendPercent(thisMonthGuests.length, lastMonthGuests.length)}
                    accent="blue"
                />

                <StatCard
                    label="Total Revenue"
                    value={Math.round(thisMonthRevenue)}
                    formatValue={formatCurrency}
                    trendPercent={trendPercent(thisMonthRevenue, lastMonthRevenue)}
                    caption={hasNonLkrBookings ? 'LKR only' : undefined}
                    accent="amber"
                    wide
                />
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                <RevenueTrendChart
                    data={monthlySeries.map((p) => ({ month: p.month, revenue: p.revenue }))}
                    currencySymbol={currencySymbol}
                    hasNonLkrBookings={hasNonLkrBookings}
                />
                <BookingsBySourceChart data={bookingsBySource} />
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                <RecentBookingsTable bookings={recentBookings} propertyMap={propertyMap} />
                <TeamMembersCard team={team} />
            </div>
        </motion.div>
    );
}

export default OverviewPage;
