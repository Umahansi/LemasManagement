import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import type { ColDef, ICellRendererParams } from 'ag-grid-community'
import { Mail, Phone, Search, UserRound, X } from 'lucide-react'
import { getBookings } from '../../bookings/services/bookingService'
import { countries } from '../../../shared/constants/countries'
import DataGrid from '../../../shared/components/dataGrid/DataGrid'
import { dateFilterParams, numberFilterParams } from '../../../shared/components/dataGrid/gridTheme'
import { guestsFromBookings, type GuestRow, type GuestSourceBooking } from '../utils/guestDirectory'

const fmtDate = (d?: Date) => (d ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '-')

const countryName = (code?: string) => (code ? countries.find((c) => c.code === code)?.name ?? code : undefined)
const spentText = (spent: Record<string, number>) =>
    Object.entries(spent)
        .map(([cur, amt]) => `${cur} ${amt.toLocaleString(undefined, { maximumFractionDigits: 2 })}`)
        .join(' · ')

function GuestDetailsPage() {
    const { id } = useParams()
    const navigate = useNavigate()
    const [bookings, setBookings] = useState<GuestSourceBooking[]>([])
    const [loading, setLoading] = useState(true)
    const [search, setSearch] = useState('')
    const [loadedFor, setLoadedFor] = useState(id)
    if (loadedFor !== id) {
        setLoadedFor(id)
        setLoading(true)
    }

    useEffect(() => {
        let cancelled = false
        getBookings(id)
            .then((data: GuestSourceBooking[]) => {
                if (!cancelled) setBookings(data)
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [id])

    const guests = useMemo(() => guestsFromBookings(bookings), [bookings])
    const repeat = guests.filter((g) => g.stays > 1).length
    const withContact = guests.filter((g) => g.phone || g.email).length

    const columns = useMemo<ColDef<GuestRow>[]>(
        () => [
            {
                colId: 'name',
                headerName: 'Guest',
                field: 'name',
                flex: 1.6,
                minWidth: 200,
                cellRenderer: ({ data }: ICellRendererParams<GuestRow>) =>
                    data ? (
                        <div className="flex min-w-0 items-center gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground">
                                {data.name
                                    .split(/\s+/)
                                    .filter(Boolean)
                                    .slice(0, 2)
                                    .map((p) => p[0]?.toUpperCase())
                                    .join('') || <UserRound className="h-4 w-4" />}
                            </span>
                            <span className="truncate font-medium text-foreground">{data.name}</span>
                            {data.stays > 1 && (
                                <span className="shrink-0 rounded-full bg-gold-soft px-2 py-0.5 text-[11px] font-semibold text-gold">Repeat</span>
                            )}
                        </div>
                    ) : null,
            },
            {
                colId: 'phone',
                headerName: 'Phone',
                field: 'phone',
                minWidth: 160,
                flex: 1,
                cellRenderer: ({ data }: ICellRendererParams<GuestRow>) =>
                    data?.phone ? (
                        <a href={`tel:${data.phone}`} className="inline-flex items-center gap-1.5 text-foreground hover:text-primary">
                            <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                            {data.phone}
                        </a>
                    ) : (
                        <span className="text-muted-foreground">-</span>
                    ),
            },
            {
                colId: 'email',
                headerName: 'Email',
                field: 'email',
                minWidth: 200,
                flex: 1.3,
                cellRenderer: ({ data }: ICellRendererParams<GuestRow>) =>
                    data?.email ? (
                        <a href={`mailto:${data.email}`} className="inline-flex min-w-0 items-center gap-1.5 text-foreground hover:text-primary">
                            <Mail className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            <span className="truncate">{data.email}</span>
                        </a>
                    ) : (
                        <span className="text-muted-foreground">-</span>
                    ),
            },
            {
                colId: 'country',
                headerName: 'Country',
                valueGetter: (p) => countryName(p.data?.country) ?? '',
                width: 150,
                cellRenderer: ({ value }: ICellRendererParams<GuestRow>) => value || <span className="text-muted-foreground">-</span>,
            },
            {
                colId: 'stays',
                headerName: 'Stays',
                field: 'stays',
                filter: 'agNumberColumnFilter',
                filterParams: numberFilterParams,
                type: 'rightAligned',
                width: 120,
            },
            {
                colId: 'nights',
                headerName: 'Nights',
                field: 'nights',
                filter: 'agNumberColumnFilter',
                filterParams: numberFilterParams,
                type: 'rightAligned',
                width: 125,
            },
            {
                colId: 'lastStay',
                headerName: 'Last stay',
                valueGetter: (p) => p.data?.lastCheckIn ?? null,
                filter: 'agDateColumnFilter',
                filterParams: dateFilterParams,
                sort: 'desc',
                minWidth: 200,
                cellRenderer: ({ data }: ICellRendererParams<GuestRow>) =>
                    data ? (
                        <span className="whitespace-nowrap">
                            {fmtDate(data.lastCheckIn)} – {fmtDate(data.lastCheckOut)}
                        </span>
                    ) : null,
            },
            {
                colId: 'nextStay',
                headerName: 'Upcoming',
                valueGetter: (p) => p.data?.nextCheckIn ?? null,
                filter: 'agDateColumnFilter',
                filterParams: dateFilterParams,
                width: 150,
                cellRenderer: ({ data }: ICellRendererParams<GuestRow>) =>
                    data?.nextCheckIn ? (
                        <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground">{fmtDate(data.nextCheckIn)}</span>
                    ) : (
                        <span className="text-muted-foreground">-</span>
                    ),
            },
            {
                colId: 'source',
                headerName: 'Source',
                field: 'source',
                width: 140,
            },
            {
                colId: 'spent',
                headerName: 'Total spent',
                valueGetter: (p) => (p.data ? Object.values(p.data.spent).reduce((a, b) => a + b, 0) : 0),
                filter: 'agNumberColumnFilter',
                filterParams: numberFilterParams,
                type: 'rightAligned',
                minWidth: 160,
                cellRenderer: ({ data }: ICellRendererParams<GuestRow>) =>
                    data && Object.keys(data.spent).length ? (
                        <span className="tabular-nums">{spentText(data.spent)}</span>
                    ) : (
                        <span className="text-muted-foreground">-</span>
                    ),
            },
        ],
        []
    )

    return (
        <div className="flex h-full flex-col bg-card">
            <div className="shrink-0 space-y-4 border-b border-border p-4 sm:p-5">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <p className="text-sm font-medium text-foreground">
                        {guests.length} {guests.length === 1 ? 'guest' : 'guests'}
                    </p>
                    <p className="text-sm text-muted-foreground">
                        <span className="font-semibold text-gold">{repeat}</span> repeat ·{' '}
                        <span className="font-semibold text-foreground">{withContact}</span> with contact details
                    </p>
                </div>
                <div className="flex min-w-[220px] max-w-sm items-center gap-2 rounded-md border border-border bg-card px-3 focus-within:ring-2 focus-within:ring-ring/20">
                    <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search name, phone, email or country"
                        aria-label="Search guests"
                        className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
                    />
                    {search && (
                        <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="text-muted-foreground hover:text-foreground">
                            <X className="h-4 w-4" />
                        </button>
                    )}
                </div>
            </div>

            <div className="min-h-0 flex-1">
                {loading ? (
                    <div className="space-y-2 p-5" aria-busy="true">
                        {Array.from({ length: 8 }).map((_, i) => (
                            <div key={i} className="h-10 animate-pulse rounded bg-muted" />
                        ))}
                    </div>
                ) : (
                    <DataGrid<GuestRow>
                        rows={guests}
                        columns={columns}
                        getRowId={(g) => g.key}
                        quickFilter={search}
                        onRowClick={(g) => navigate(`/properties/${id ?? g.latestPropertyId}/bookings/${g.latestBookingId}/edit`)}
                    />
                )}
            </div>
        </div>
    )
}

export default GuestDetailsPage
