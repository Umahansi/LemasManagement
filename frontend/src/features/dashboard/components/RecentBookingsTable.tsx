import { motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { DashboardBooking } from '../types';

type PropertyMap = Record<string, { title: string } | undefined>;

const formatCheckIn = (value: string) =>
    new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(new Date(value));

const statusStyles: Record<string, string> = {
    Confirmed: 'bg-emerald-50 text-emerald-700',
    Pending: 'bg-amber-50 text-amber-700',
    Cancelled: 'bg-red-50 text-red-700',
};

const containerVariants = {
    hidden: { opacity: 0, y: 16 },
    show: { opacity: 1, y: 0, transition: { staggerChildren: 0.05, delayChildren: 0.1 } },
};
const rowVariants = { hidden: { opacity: 0, x: -8 }, show: { opacity: 1, x: 0 } };

function RecentBookingsTable({ bookings, propertyMap }: { bookings: DashboardBooking[]; propertyMap: PropertyMap }) {
    return (
        <motion.div variants={containerVariants} className="rounded-xl border border-border bg-card p-4 shadow-sm sm:col-span-2">
            <div className="flex items-center justify-between">
                <div>
                    <p className="text-sm font-semibold text-foreground">Recent Bookings</p>
                    <p className="text-xs text-muted-foreground">Manage them from Booking</p>
                </div>
                <Link
                    to="/bookings"
                    className="flex items-center gap-1 text-xs font-medium text-primary hover:text-primary/80"
                >
                    View all
                    <ArrowRight className="h-3.5 w-3.5" />
                </Link>
            </div>

            <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[480px] border-collapse">
                    <thead>
                        <tr className="text-left text-xs text-muted-foreground">
                            <th className="pb-2 font-medium">Guest</th>
                            <th className="pb-2 font-medium">Property</th>
                            <th className="pb-2 font-medium">Check In</th>
                            <th className="pb-2 font-medium">Status</th>
                            <th className="pb-2 text-right font-medium">Amount</th>
                        </tr>
                    </thead>
                    <tbody>
                        {bookings.map((booking) => (
                            <motion.tr key={booking._id} variants={rowVariants} className="border-t border-border">
                                <td className="py-2.5 text-sm font-medium text-foreground">{booking.guestName}</td>
                                <td className="py-2.5 text-sm text-muted-foreground">
                                    {propertyMap[booking.propertyId]?.title ?? 'Unknown'}
                                </td>
                                <td className="py-2.5 text-sm text-muted-foreground">{formatCheckIn(booking.checkIn)}</td>
                                <td className="py-2.5">
                                    <span
                                        className={[
                                            'rounded-full px-2 py-0.5 text-xs font-medium',
                                            statusStyles[booking.status] ?? 'bg-muted text-muted-foreground',
                                        ].join(' ')}
                                    >
                                        {booking.status}
                                    </span>
                                </td>
                                <td className="py-2.5 text-right text-sm tabular-nums text-foreground">
                                    {typeof booking.totalPrice === 'number'
                                        ? `${booking.currency ?? 'LKR'} ${booking.totalPrice.toLocaleString()}`
                                        : '-'}
                                </td>
                            </motion.tr>
                        ))}
                        {bookings.length === 0 && (
                            <tr>
                                <td colSpan={5} className="py-4 text-center text-sm text-muted-foreground">
                                    No bookings yet.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </motion.div>
    );
}

export default RecentBookingsTable;
