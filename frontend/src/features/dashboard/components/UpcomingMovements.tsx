import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { LogIn, LogOut, Moon, Phone, Users } from 'lucide-react';
import ChannelMark from '../../properties/components/ChannelMark';
import { channelFor } from '../../properties/components/channels';
import type { DashboardBooking } from '../types';

type PropertyMap = Record<string, { title: string } | undefined>;
type Kind = 'arrivals' | 'checkouts';

const DAY_MS = 24 * 60 * 60 * 1000;
const RANGES = [
    { days: 1, label: 'Today' },
    { days: 7, label: '7 days' },
    { days: 30, label: '30 days' },
] as const;

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

function dayLabel(ms: number, today: number) {
    const diff = Math.round((ms - today) / DAY_MS);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Tomorrow';
    return new Date(ms).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

const containerVariants = {
    hidden: { opacity: 0, y: 16 },
    show: { opacity: 1, y: 0 },
};

function MovementList({ kind, bookings, propertyMap }: { kind: Kind; bookings: DashboardBooking[]; propertyMap: PropertyMap }) {
    const navigate = useNavigate();
    const isArrivals = kind === 'arrivals';
    // Check-outs only matter for today; arrivals can look further ahead.
    const [range, setRange] = useState<number>(isArrivals ? 7 : 1);
    const today = dayStart(new Date());

    // Grouped by day, earliest first; one row per reservation (multi-room
    // group bookings collapse to one row).
    const groups = useMemo(() => {
        const end = today + range * DAY_MS;
        const seenGroups = new Set<string>();
        const rows = bookings
            .filter((b) => (b.status ?? '').toLowerCase() !== 'cancelled')
            .map((b) => ({ b, day: dayStart(new Date(isArrivals ? b.checkIn : b.checkOut)) }))
            .filter(({ day }) => day >= today && day < end)
            .sort((x, y) => x.day - y.day || x.b.guestName.localeCompare(y.b.guestName))
            .filter(({ b }) => {
                if (!b.groupId) return true;
                if (seenGroups.has(b.groupId)) return false;
                seenGroups.add(b.groupId);
                return true;
            });
        const map = new Map<number, typeof rows>();
        rows.forEach((r) => map.set(r.day, [...(map.get(r.day) ?? []), r]));
        return [...map.entries()];
    }, [bookings, range, today, isArrivals]);

    const total = groups.reduce((n, [, rows]) => n + rows.length, 0);
    const Icon = isArrivals ? LogIn : LogOut;

    return (
        <motion.div variants={containerVariants} className="flex min-h-[320px] flex-col rounded-xl border border-border bg-card shadow-sm">
            <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
                <span
                    className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                        isArrivals ? 'bg-secondary text-secondary-foreground' : 'bg-gold-soft text-gold'
                    }`}
                >
                    <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">{isArrivals ? 'Upcoming arrivals' : "Today's check-outs"}</p>
                    <p className="text-xs text-muted-foreground">
                        {total} {isArrivals ? (total === 1 ? 'arrival' : 'arrivals') : total === 1 ? 'check-out' : 'check-outs'}
                    </p>
                </div>
                {isArrivals && (
                <div role="tablist" aria-label="Range" className="ml-auto flex rounded-md bg-muted p-0.5">
                    {RANGES.map((r) => (
                        <button
                            key={r.days}
                            type="button"
                            role="tab"
                            aria-selected={range === r.days}
                            onClick={() => setRange(r.days)}
                            className={`h-7 rounded px-2.5 text-xs font-medium transition-colors ${
                                range === r.days ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            {r.label}
                        </button>
                    ))}
                </div>
                )}
            </div>

            <div className="max-h-[420px] flex-1 overflow-y-auto">
                {total === 0 ? (
                    <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-2 px-6 text-center">
                        <Icon className="h-6 w-6 text-muted-foreground/60" />
                        <p className="text-sm text-muted-foreground">
                            No {isArrivals ? 'arrivals' : 'check-outs'} {range === 1 ? 'today' : `in the next ${range} days`}.
                        </p>
                    </div>
                ) : (
                    groups.map(([day, rows]) => (
                        <section key={day}>
                            <p className="sticky top-0 z-10 border-b border-border bg-muted/80 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground backdrop-blur">
                                {dayLabel(day, today)} · {rows.length}
                            </p>
                            <ul className="divide-y divide-border">
                                {rows.map(({ b }) => {
                                    const channel = channelFor(b.source);
                                    const nights = Math.max(0, Math.round((dayStart(new Date(b.checkOut)) - dayStart(new Date(b.checkIn))) / DAY_MS));
                                    return (
                                        <li key={b._id}>
                                            <div
                                                role="button"
                                                tabIndex={0}
                                                onClick={() => navigate(`/properties/${b.propertyId}/bookings/${b._id}/edit`)}
                                                onKeyDown={(e) => e.key === 'Enter' && navigate(`/properties/${b.propertyId}/bookings/${b._id}/edit`)}
                                                className="flex cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/60"
                                            >
                                                <span
                                                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
                                                    style={{ background: channel.bg }}
                                                    title={channel.label}
                                                >
                                                    <ChannelMark channel={channel} size={14} />
                                                </span>
                                                <div className="min-w-0 flex-1">
                                                    <p className="truncate text-sm font-medium text-foreground">{b.guestName}</p>
                                                    <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                                                        <span className="truncate">{propertyMap[b.propertyId]?.title ?? 'Unknown property'}</span>
                                                        <span className="inline-flex items-center gap-1">
                                                            <Moon className="h-3 w-3" />
                                                            {nights} {nights === 1 ? 'night' : 'nights'}
                                                        </span>
                                                        {b.guests ? (
                                                            <span className="inline-flex items-center gap-1">
                                                                <Users className="h-3 w-3" />
                                                                {b.guests}
                                                            </span>
                                                        ) : null}
                                                    </p>
                                                </div>
                                                {b.guestPhone && (
                                                    <a
                                                        href={`tel:${b.guestPhone}`}
                                                        onClick={(e) => e.stopPropagation()}
                                                        title={`Call ${b.guestPhone}`}
                                                        aria-label={`Call ${b.guestName}`}
                                                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                                                    >
                                                        <Phone className="h-4 w-4" />
                                                    </a>
                                                )}
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>
                        </section>
                    ))
                )}
            </div>
        </motion.div>
    );
}

/** Side-by-side "who's arriving / who's leaving" for the front desk. */
function UpcomingMovements({ bookings, propertyMap }: { bookings: DashboardBooking[]; propertyMap: PropertyMap }) {
    return (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <MovementList kind="arrivals" bookings={bookings} propertyMap={propertyMap} />
            <MovementList kind="checkouts" bookings={bookings} propertyMap={propertyMap} />
        </div>
    );
}

export default UpcomingMovements;
