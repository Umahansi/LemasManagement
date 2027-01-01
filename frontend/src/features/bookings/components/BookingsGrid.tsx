import { useAuth } from '../../auth/AuthContext'
import { useEffect, useMemo } from 'react'
import { AgGridReact } from 'ag-grid-react'
import type { ColDef, ICellRendererParams, RowSelectionOptions } from 'ag-grid-community'
import ColumnHeader from '../../../shared/components/dataGrid/ColumnHeader'
import { dateFilterParams, gridTheme, numberFilterParams, textFilterParams } from '../../../shared/components/dataGrid/gridTheme'
import type { BookingProperty, BookingsListState, DisplayBooking, ToggleableColumnId } from '../hooks/useBookingsList'
import { formatMoney, nameFromEmail, stayInfo } from '../utils/bookingFormat'
import { bookingTotal } from '../utils/bookingTotal'
import { AddedByAvatar, CreatedAt, GuestMeta, RowActions, StatusBadge } from './bookingCells'

const moneyCell = (amountOf: (b: DisplayBooking) => number | null | undefined) =>
    function MoneyCell({ data }: ICellRendererParams<DisplayBooking>) {
        const text = data ? formatMoney(amountOf(data) ?? undefined, data.currency) : null
        return text ? <span className="tabular-nums">{text}</span> : <span className="text-muted-foreground">-</span>
    }

type Props = {
    state: BookingsListState
    showProperty: boolean
    onEdit: (booking: DisplayBooking) => void
}

function BookingsGrid({ state, showProperty, onEdit }: Props) {
    const { filteredBookings, propertyMap, visibleColumns, setVisibleColumns, handleDelete, gridApiRef, setSelectedIds } = state

    // Clients: no Added-by (team names) and no edit / delete actions.
    const { isClient } = useAuth()

    // Tick boxes for bulk delete. Cancelled bookings have nothing left to remove.
    const rowSelection = useMemo<RowSelectionOptions<DisplayBooking> | undefined>(
        () => (isClient ? undefined : {
            mode: 'multiRow',
            checkboxes: true,
            headerCheckbox: true,
            selectAll: 'currentPage',
            enableClickSelection: false,
            isRowSelectable: (node) => node.data?.status !== 'Cancelled',
        }),
        [isClient]
    )

    const visible = new Set<string>(visibleColumns)
    const hideColumn = (colId: string) => setVisibleColumns(visibleColumns.filter((c) => c !== colId) as ToggleableColumnId[])

    const columnDefs = useMemo<ColDef<DisplayBooking>[]>(() => {
        const pm: Record<string, BookingProperty> = propertyMap
        const defs: (ColDef<DisplayBooking> | false)[] = [
            {
                colId: 'guest',
                headerName: 'Guest',
                valueGetter: (p) => p.data?.guestName,
                filterValueGetter: (p) => `${p.data?.guestName ?? ''} ${p.data?.guestPhone ?? ''}`,
                filter: 'agTextColumnFilter',
                filterParams: textFilterParams,
                flex: 2,
                minWidth: 220,
                headerComponentParams: { onHide: undefined },
                cellRenderer: ({ data }: ICellRendererParams<DisplayBooking>) =>
                    data ? (
                        <div className="flex h-full min-w-0 flex-col justify-center leading-tight">
                            <span className="truncate font-medium text-foreground">{data.guestName}</span>
                            <GuestMeta booking={data} />
                        </div>
                    ) : null,
            },
            showProperty && {
                colId: 'property',
                headerName: 'Property',
                valueGetter: (p) => (p.data ? pm[p.data.propertyId]?.title ?? 'Unknown' : ''),
                filter: 'agTextColumnFilter',
                filterParams: textFilterParams,
                flex: 1.2,
                minWidth: 170,
                hide: !visible.has('property'),
            },
            {
                colId: 'stay',
                headerName: 'Stay',
                valueGetter: (p) => (p.data ? new Date(p.data.checkIn) : null),
                filter: 'agDateColumnFilter',
                filterParams: dateFilterParams,
                headerTooltip: 'Filters on the check-in date',
                flex: 1.4,
                minWidth: 200,
                hide: !visible.has('stay'),
                cellRenderer: ({ data }: ICellRendererParams<DisplayBooking>) => {
                    if (!data) return null
                    const stay = stayInfo(data.checkIn, data.checkOut, data.status)
                    return (
                        <div className="flex h-full flex-col justify-center whitespace-nowrap leading-tight">
                            <span className="text-foreground">{stay.range}</span>
                            <span className="mt-0.5 text-xs text-muted-foreground">
                                {stay.nights} {stay.nights === 1 ? 'night' : 'nights'}
                                {stay.label && <span className={`font-medium ${stay.tone}`}> · {stay.label}</span>}
                            </span>
                        </div>
                    )
                },
            },
            {
                colId: 'status',
                headerName: 'Status',
                valueGetter: (p) => p.data?.status,
                filter: 'agTextColumnFilter',
                filterParams: textFilterParams,
                width: 140,
                hide: !visible.has('status'),
                cellRenderer: ({ data }: ICellRendererParams<DisplayBooking>) => (data ? <StatusBadge status={data.status} /> : null),
            },
            {
                colId: 'source',
                headerName: 'Source',
                valueGetter: (p) => p.data?.source,
                filter: 'agTextColumnFilter',
                filterParams: textFilterParams,
                width: 140,
                hide: !visible.has('source'),
            },
            {
                colId: 'total',
                headerName: 'Total',
                valueGetter: (p) => (p.data ? bookingTotal(p.data) : null),
                filter: 'agNumberColumnFilter',
                filterParams: numberFilterParams,
                type: 'rightAligned',
                width: 150,
                hide: !visible.has('total'),
                cellRenderer: moneyCell(bookingTotal),
            },
            {
                colId: 'advance',
                headerName: 'Advance',
                valueGetter: (p) => p.data?.advancePayment ?? null,
                filter: 'agNumberColumnFilter',
                filterParams: numberFilterParams,
                type: 'rightAligned',
                width: 150,
                hide: !visible.has('advance'),
                cellRenderer: moneyCell((b) => b.advancePayment),
            },
            {
                colId: 'fnb',
                headerName: 'F&B sale',
                valueGetter: (p) => p.data?.fnbSale ?? null,
                filter: 'agNumberColumnFilter',
                filterParams: numberFilterParams,
                type: 'rightAligned',
                width: 150,
                hide: !visible.has('fnb'),
                cellRenderer: moneyCell((b) => b.fnbSale),
            },
            {
                colId: 'created',
                headerName: 'Created',
                valueGetter: (p) => (p.data?.createdAtMs ? new Date(p.data.createdAtMs) : null),
                filter: 'agDateColumnFilter',
                filterParams: dateFilterParams,
                width: 160,
                hide: !visible.has('created'),
                cellRenderer: ({ data }: ICellRendererParams<DisplayBooking>) =>
                    data ? (
                        <div className="flex h-full flex-col justify-center leading-tight">
                            <CreatedAt ms={data.createdAtMs} />
                        </div>
                    ) : null,
            },
            {
                colId: 'addedBy',
                headerName: 'Added by',
                valueGetter: (p) => (p.data?.createdBy ? nameFromEmail(p.data.createdBy) : p.data?.source !== 'Manual' ? 'Synced' : ''),
                filter: 'agTextColumnFilter',
                filterParams: textFilterParams,
                width: 130,
                hide: isClient || !visible.has('addedBy'),
                cellRenderer: ({ data }: ICellRendererParams<DisplayBooking>) =>
                    data ? (
                        <div className="flex h-full items-center">
                            <AddedByAvatar booking={data} />
                        </div>
                    ) : null,
            },
            {
                colId: 'actions',
                headerName: '',
                sortable: false,
                filter: false,
                resizable: false,
                pinned: 'right',
                width: 104,
                hide: isClient,
                headerComponentParams: { onHide: undefined },
                cellRenderer: ({ data }: ICellRendererParams<DisplayBooking>) =>
                    data ? (
                        <div className="flex h-full items-center">
                            <RowActions booking={data} onEdit={onEdit} onDelete={handleDelete} />
                        </div>
                    ) : null,
            },
        ]
        return defs.filter(Boolean) as ColDef<DisplayBooking>[]
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [showProperty, propertyMap, visibleColumns, isClient])

    const defaultColDef = useMemo<ColDef<DisplayBooking>>(
        () => ({
            sortable: true,
            resizable: true,
            suppressHeaderMenuButton: true,
            suppressHeaderFilterButton: true,
            headerComponent: ColumnHeader,
            headerComponentParams: { onHide: hideColumn },
            cellClass: 'flex items-center',
        }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [visibleColumns]
    )

    useEffect(() => () => {
        gridApiRef.current = null
    }, [gridApiRef])

    return (
        <AgGridReact<DisplayBooking>
            theme={gridTheme}
            rowData={filteredBookings}
            columnDefs={columnDefs}
            defaultColDef={defaultColDef}
            getRowId={(p) => p.data._id}
            rowHeight={58}
            headerHeight={42}
            pagination
            paginationPageSize={20}
            paginationPageSizeSelector={[10, 20, 50, 100]}
            animateRows={false}
            suppressCellFocus
            onGridReady={(e) => {
                gridApiRef.current = e.api
            }}
            rowSelection={rowSelection}
            onSelectionChanged={(e) => setSelectedIds(e.api.getSelectedRows().map((r) => r._id))}
            onCellClicked={(e) => {
                if (isClient) return
                if (!e.data || e.column.getColId() === 'actions' || e.column.getColId() === 'addedBy') return
                // The tick-box column selects; it doesn't open the booking.
                if (e.column.getColId() === 'ag-Grid-SelectionColumn') return
                onEdit(e.data)
            }}
            rowClass={isClient ? undefined : 'cursor-pointer'}
        />
    )
}

export default BookingsGrid
