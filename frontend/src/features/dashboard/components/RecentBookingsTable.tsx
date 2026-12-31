import { motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import DataGrid from '../../../shared/components/dataGrid/DataGrid';
import { dateFilterParams } from '../../../shared/components/dataGrid/gridTheme';
import type { DashboardBooking } from '../types';
import { bookingTotal } from '../../bookings/utils/bookingTotal'

type PropertyMap = Record<string, { title: string } | undefined>;

const formatCheckIn = (value: string | Date) =>
    new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(new Date(value));

const statusStyles: Record<string, string> = {
    Confirmed: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400',
    Pending: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400',
    Cancelled: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400',
};

const containerVariants = {
    hidden: { opacity: 0, y: 16 },
    show: { opacity: 1, y: 0, transition: { staggerChildren: 0.05, delayChildren: 0.1 } },
};

function RecentBookingsTable({ bookings, propertyMap }: { bookings: DashboardBooking[]; propertyMap: PropertyMap }) {
    const navigate = useNavigate();
    const columns: ColDef<DashboardBooking>[] = [
        {
            colId: 'guest',
            headerName: 'Guest',
            field: 'guestName',
            flex: 1.3,
            minWidth: 150,
            cellRenderer: ({ value }: ICellRendererParams<DashboardBooking>) => <span className="font-medium text-foreground">{value}</span>,
        },
        { colId: 'property', headerName: 'Property', valueGetter: (p) => (p.data ? propertyMap[p.data.propertyId]?.title ?? 'Unknown' : ''), flex: 1.2, minWidth: 150 },
        {
            colId: 'checkIn',
            headerName: 'Check-in',
            valueGetter: (p) => (p.data ? new Date(p.data.checkIn) : null),
            filter: 'agDateColumnFilter',
            filterParams: dateFilterParams,
            valueFormatter: (p) => (p.value ? formatCheckIn(p.value) : ''),
            width: 120,
        },
        {
            colId: 'status',
            headerName: 'Status',
            field: 'status',
            width: 130,
            cellRenderer: ({ value }: ICellRendererParams<DashboardBooking>) => (
                <span className={['rounded-full px-2 py-0.5 text-xs font-medium', statusStyles[value] ?? 'bg-muted text-muted-foreground'].join(' ')}>{value}</span>
            ),
        },
        {
            colId: 'amount',
            headerName: 'Amount',
            valueGetter: (p) => (p.data ? bookingTotal(p.data) : null),
            filter: 'agNumberColumnFilter',
            type: 'rightAligned',
            width: 140,
            valueFormatter: (p) => (typeof p.value === 'number' ? `${p.data?.currency ?? 'LKR'} ${p.value.toLocaleString()}` : '-'),
        },
    ];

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

            <div className="mt-3">
                <DataGrid<DashboardBooking>
                    rows={bookings}
                    columns={columns}
                    getRowId={(b) => b._id}
                    pagination={false}
                    autoHeight
                    padded={false}
                    rowHeight={44}
                    onRowClick={(b) => navigate(`/properties/${b.propertyId}/bookings/${b._id}/edit`)}
                />
            </div>
        </motion.div>
    );
}

export default RecentBookingsTable;
