import { useEffect, useMemo, useRef, useState } from 'react'
import { FileSpreadsheet, FileText, Loader2 } from 'lucide-react'
import type { CellValueChangedEvent, ColDef, GridApi, ICellRendererParams } from 'ag-grid-community'
import { exportGridExcel, exportGridPdf } from '../../../shared/components/dataGrid/exportGrid'
import GridColumnsButton from '../../../shared/components/dataGrid/GridColumnsButton'
import { applySavedColumns } from '../../../shared/components/dataGrid/gridColumns'
import DataGrid from '../../../shared/components/dataGrid/DataGrid'
import { dateFilterParams, numberFilterParams } from '../../../shared/components/dataGrid/gridTheme'
import { useOutletContext } from 'react-router-dom'
import type { PropertyDetailContext } from '../components/PropertyDetailLayout'
import { getBookings, updateBookingIncome } from '../../bookings/services/bookingService'
import { useAuth } from '../../auth/AuthContext'

type Booking = {
    _id: string
    guestName: string
    checkIn: string
    checkOut: string
    source: string
    status?: string
    currency?: string
    totalPrice?: number
    amountLKR?: number | null
    fnbSale?: number | null
    amountUSD?: number | null
}

type RangeMode = 'month' | 'year' | 'custom'
type AmountState = { lkr: string; usd: string }

type IncomeRow = {
    _id: string
    guestName: string
    checkIn: Date | null
    checkOut: Date | null
    nights: number
    source: string
    usdEditable: boolean
    usd: number | null
    lkr: number | null
    // F&B sale, in the booking's own currency.
    fnb: number | null
    fnbCurrency: string
    // Received for the stay + F&B, per currency.
    finalLkr: number
    finalUsd: number
    isTotal?: boolean
}

const money = (cur: string, v: number | null) =>
    v == null ? null : `${cur} ${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
const fmtDay = (d: Date | null) => (d ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '')

const toDateInputValue = (d: Date) => {
    const year = d.getFullYear()
    const month = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
}

const nightsFor = (b: Booking) => {
    const ms = new Date(b.checkOut).getTime() - new Date(b.checkIn).getTime()
    return Math.max(0, Math.round(ms / (24 * 60 * 60 * 1000)))
}

const now = new Date()
const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`

function PropertyIncomePage() {
    // Clients see Finance read-only: amounts can't be edited.
    const { isClient } = useAuth()
    const { property } = useOutletContext<PropertyDetailContext>()
    const [bookings, setBookings] = useState<Booking[]>([])
    const [loading, setLoading] = useState(true)

    // The actually-displayed/edited amounts, keyed by booking id - source of
    // truth for both the inputs and the totals once loaded, so typing in a
    // field recalculates the total instantly without waiting on a save
    // round-trip.
    const [amounts, setAmounts] = useState<Record<string, AmountState>>({})

    const [mode, setMode] = useState<RangeMode>('month')
    const [selectedMonth, setSelectedMonth] = useState(defaultMonth)
    const [selectedYear, setSelectedYear] = useState(now.getFullYear())
    const [rangeStart, setRangeStart] = useState(toDateInputValue(new Date(now.getFullYear(), now.getMonth(), 1)))
    const [rangeEnd, setRangeEnd] = useState(toDateInputValue(new Date(now.getFullYear(), now.getMonth() + 1, 0)))

    useEffect(() => {
        if (!property?._id) return
        setLoading(true)
        getBookings(property._id).then((all: Booking[]) => {
            // Cancelled bookings stay on the Bookings page only, not in income.
            const data = all.filter((b) => (b.status ?? '').toLowerCase() !== 'cancelled')
            setBookings(data)
            const initial: Record<string, AmountState> = {}
            for (const b of data) {
                // Falls back to the booking's own totalPrice/currency only
                // when amountLKR/amountUSD have never been explicitly set -
                // keeps existing manual bookings showing their known price
                // instead of appearing blank just because this is a new field.
                // Only when nothing has been recorded in either currency - once
                // staff record what was received (e.g. a USD-priced booking paid
                // in LKR), the booking price must not also count in the other
                // currency, or the stay is counted twice.
                const nothingRecorded = b.amountLKR == null && b.amountUSD == null
                const lkrDefault = b.amountLKR ?? (nothingRecorded && b.currency !== 'USD' ? b.totalPrice : undefined)
                const usdDefault = b.amountUSD ?? (nothingRecorded && b.currency === 'USD' ? b.totalPrice : undefined)
                initial[b._id] = {
                    lkr: lkrDefault != null ? String(lkrDefault) : '',
                    usd: usdDefault != null ? String(usdDefault) : '',
                }
            }
            setAmounts(initial)
            setLoading(false)
        })
    }, [property?._id])

    // Income is attributed by check-in date - same anchor date the rest of
    // the app already uses for date-based booking logic (see icalSync.ts).
    const { start, end } = useMemo(() => {
        if (mode === 'month') {
            const [y, m] = selectedMonth.split('-').map(Number)
            return { start: new Date(y, m - 1, 1), end: new Date(y, m, 0, 23, 59, 59, 999) }
        }
        if (mode === 'year') {
            return { start: new Date(selectedYear, 0, 1), end: new Date(selectedYear, 11, 31, 23, 59, 59, 999) }
        }
        return {
            start: rangeStart ? new Date(`${rangeStart}T00:00:00`) : null,
            end: rangeEnd ? new Date(`${rangeEnd}T23:59:59.999`) : null,
        }
    }, [mode, selectedMonth, selectedYear, rangeStart, rangeEnd])

    const filtered = useMemo(() => {
        return bookings
            .filter((b) => {
                const checkIn = new Date(b.checkIn)
                if (start && checkIn < start) return false
                if (end && checkIn > end) return false
                return true
            })
            .sort((a, b) => new Date(a.checkIn).getTime() - new Date(b.checkIn).getTime())
    }, [bookings, start, end])

    const totals = useMemo(() => {
        let lkr = 0
        let usd = 0
        let nights = 0
        let fnbLkr = 0
        let fnbUsd = 0
        for (const b of filtered) {
            const a = amounts[b._id]
            lkr += a?.lkr ? Number(a.lkr) || 0 : 0
            usd += a?.usd ? Number(a.usd) || 0 : 0
            nights += nightsFor(b)
            if (b.fnbSale) {
                if (b.currency === 'USD') fnbUsd += b.fnbSale
                else fnbLkr += b.fnbSale
            }
        }
        return { lkr, usd, nights, fnbLkr, fnbUsd, finalLkr: lkr + fnbLkr, finalUsd: usd + fnbUsd }
    }, [filtered, amounts])

    const gridApiRef = useRef<GridApi<IncomeRow> | null>(null)
    // Same grid handle as state, so the Columns button renders once the grid is ready.
    const [gridApi, setGridApi] = useState<GridApi<IncomeRow> | null>(null)
    const [exporting, setExporting] = useState<'excel' | 'pdf' | null>(null)

    const toNum = (v: string | undefined) => (v ? Number(v) || 0 : null)
    const rows = useMemo<IncomeRow[]>(
        () =>
            filtered.map((b) => {
                const a = amounts[b._id]
                const usd = toNum(a?.usd)
                const lkr = toNum(a?.lkr)
                const fnb = b.fnbSale ?? null
                const fnbCurrency = b.currency === 'USD' ? 'USD' : 'LKR'
                return {
                    _id: b._id,
                    guestName: b.guestName,
                    checkIn: new Date(b.checkIn),
                    checkOut: new Date(b.checkOut),
                    nights: nightsFor(b),
                    source: b.source,
                    usdEditable: b.source?.toLowerCase() === 'booking.com',
                    usd,
                    lkr,
                    fnb,
                    fnbCurrency,
                    finalLkr: (lkr ?? 0) + (fnbCurrency === 'LKR' ? (fnb ?? 0) : 0),
                    finalUsd: (usd ?? 0) + (fnbCurrency === 'USD' ? (fnb ?? 0) : 0),
                }
            }),
        [filtered, amounts]
    )

    if (loading) return <div className="p-5 text-sm text-muted-foreground">Loading income...</div>

    const totalRow: IncomeRow = {
        _id: 'total',
        guestName: `Total · ${rows.length} ${rows.length === 1 ? 'booking' : 'bookings'}`,
        checkIn: null,
        checkOut: null,
        nights: totals.nights,
        source: '',
        usdEditable: false,
        usd: totals.usd,
        lkr: totals.lkr,
        fnb: null,
        fnbCurrency: '',
        finalLkr: totals.finalLkr,
        finalUsd: totals.finalUsd,
        isTotal: true,
    }

    // Saved when a cell edit finishes (Enter / click away).
    const handleCellChange = (e: CellValueChangedEvent<IncomeRow>) => {
        const field = e.colDef.colId === 'usd' ? 'usd' : 'lkr'
        const raw = e.newValue === null || e.newValue === undefined || e.newValue === '' ? null : Number(e.newValue)
        if (raw !== null && Number.isNaN(raw)) return
        setAmounts((prev) => ({ ...prev, [e.data._id]: { ...prev[e.data._id], [field]: raw === null ? '' : String(raw) } }))
        const payload = field === 'lkr' ? { amountLKR: raw } : { amountUSD: raw }
        updateBookingIncome(e.data._id, payload).catch((err) => console.error('Failed to save income amount', err))
    }

    const amountCell = (cur: 'USD' | 'LKR', field: 'usd' | 'lkr') =>
        function AmountCell({ data }: ICellRendererParams<IncomeRow>) {
            if (!data) return null
            if (data.isTotal) return <span className="font-bold tabular-nums text-foreground">{money(cur, data[field] ?? 0)}</span>
            const editable = !isClient && (field === 'lkr' || data.usdEditable)
            const text = money(cur, data[field])
            // A booking that arrived from an OTA through the channel manager
            // carries its USD amount but no LKR one: Lemas has no exchange
            // rate anywhere, so nothing can fill it in automatically and a
            // member of staff has to record what was actually received. Left
            // unmarked it just looks like a zero and quietly understates the
            // LKR income.
            const lkrMissing = field === 'lkr' && !text && Number(data.usd) > 0
            // Not editable here, but if it holds an amount it's in the total - show it.
            if (!editable) {
                if (text) return <span className="tabular-nums text-muted-foreground">{text}</span>
                if (lkrMissing) return <span className="text-xs text-amber-600 dark:text-amber-400">LKR missing</span>
                return <span className="text-muted-foreground/60">—</span>
            }
            return (
                <span
                    className={`flex h-9 w-full items-center justify-end rounded-md border border-dashed px-2 tabular-nums hover:border-primary hover:bg-accent/40 ${
                        lkrMissing ? 'border-amber-400 dark:border-amber-500/50' : 'border-input'
                    }`}
                    title={lkrMissing ? 'This booking has a USD amount but no LKR amount - click to record what was received' : 'Click to edit'}
                >
                    {text ?? (lkrMissing
                        ? <span className="text-xs font-medium text-amber-600 dark:text-amber-400">LKR missing</span>
                        : <span className="text-muted-foreground">Add</span>)}
                </span>
            )
        }

    const columns: ColDef<IncomeRow>[] = [
        {
            colId: 'guest',
            headerName: 'Guest',
            field: 'guestName',
            flex: 1.3,
            minWidth: 150,
            cellRenderer: ({ data, value }: ICellRendererParams<IncomeRow>) => (
                <span className={data?.isTotal ? 'font-bold text-foreground' : 'font-medium text-foreground'}>{value}</span>
            ),
        },
        {
            colId: 'checkIn',
            headerName: 'Check-in',
            field: 'checkIn',
            filter: 'agDateColumnFilter',
            filterParams: dateFilterParams,
            sort: 'asc',
            minWidth: 150,
            flex: 0.9,
            valueFormatter: (p) => fmtDay(p.value),
        },
        {
            colId: 'checkOut',
            headerName: 'Check-out',
            field: 'checkOut',
            filter: 'agDateColumnFilter',
            filterParams: dateFilterParams,
            minWidth: 150,
            flex: 0.9,
            valueFormatter: (p) => fmtDay(p.value),
        },
        {
            colId: 'nights',
            headerName: 'Nights',
            field: 'nights',
            filter: 'agNumberColumnFilter',
            filterParams: numberFilterParams,
            type: 'rightAligned',
            width: 110,
            cellClassRules: { 'font-bold': (p) => Boolean(p.data?.isTotal) },
        },
        { colId: 'source', headerName: 'Source', field: 'source', width: 125 },
        {
            colId: 'usd',
            headerName: 'Amount USD',
            field: 'usd',
            filter: 'agNumberColumnFilter',
            filterParams: numberFilterParams,
            type: 'rightAligned',
            minWidth: 150,
            flex: 1,
            editable: (p) => Boolean(!isClient && p.data && !p.data.isTotal && p.data.usdEditable),
            cellEditor: 'agNumberCellEditor',
            cellEditorParams: { min: 0, precision: 2 },
            headerTooltip: 'Editable for Booking.com bookings',
            cellRenderer: amountCell('USD', 'usd'),
        },
        {
            colId: 'lkr',
            headerName: 'Amount LKR',
            field: 'lkr',
            filter: 'agNumberColumnFilter',
            filterParams: numberFilterParams,
            type: 'rightAligned',
            minWidth: 150,
            flex: 1,
            editable: (p) => Boolean(!isClient && p.data && !p.data.isTotal),
            cellEditor: 'agNumberCellEditor',
            cellEditorParams: { min: 0, precision: 2 },
            cellRenderer: amountCell('LKR', 'lkr'),
        },
        {
            colId: 'fnb',
            headerName: 'F&B',
            valueGetter: (p) => (p.data?.isTotal ? null : (p.data?.fnb ?? null)),
            valueFormatter: (p) => (p.value == null ? '' : `${p.data?.fnbCurrency} ${Number(p.value).toLocaleString(undefined, { maximumFractionDigits: 2 })}`),
            filter: 'agNumberColumnFilter',
            filterParams: numberFilterParams,
            type: 'rightAligned',
            minWidth: 130,
            flex: 0.8,
            headerTooltip: 'Food & beverage sale, from the booking',
            cellRenderer: ({ data, valueFormatted }: ICellRendererParams<IncomeRow>) =>
                data?.isTotal ? (
                    <span className="font-bold tabular-nums text-foreground">
                        {[totals.fnbLkr ? money('LKR', totals.fnbLkr) : null, totals.fnbUsd ? money('USD', totals.fnbUsd) : null].filter(Boolean).join(' · ') || '—'}
                    </span>
                ) : valueFormatted ? (
                    <span className="tabular-nums">{valueFormatted}</span>
                ) : (
                    <span className="text-muted-foreground/60">—</span>
                ),
        },
        {
            colId: 'finalLkr',
            headerName: 'Final LKR',
            field: 'finalLkr',
            filter: 'agNumberColumnFilter',
            filterParams: numberFilterParams,
            type: 'rightAligned',
            minWidth: 140,
            flex: 1,
            headerTooltip: 'Amount received (LKR) + F&B (LKR)',
            cellRenderer: ({ data }: ICellRendererParams<IncomeRow>) =>
                data ? <span className={`tabular-nums ${data.isTotal ? 'font-bold' : 'font-semibold'} text-foreground`}>{data.finalLkr ? money('LKR', data.finalLkr) : '—'}</span> : null,
        },
        {
            colId: 'finalUsd',
            headerName: 'Final USD',
            field: 'finalUsd',
            filter: 'agNumberColumnFilter',
            filterParams: numberFilterParams,
            type: 'rightAligned',
            minWidth: 130,
            flex: 0.9,
            headerTooltip: 'Amount received (USD) + F&B (USD)',
            cellRenderer: ({ data }: ICellRendererParams<IncomeRow>) =>
                data ? <span className={`tabular-nums ${data.isTotal ? 'font-bold' : 'font-semibold'} text-foreground`}>{data.finalUsd ? money('USD', data.finalUsd) : '—'}</span> : null,
        },
    ]

    // e.g. "November 2026", "2026" or "1 Nov 2026 – 31 Dec 2026" - printed under the report title.
    const periodLabel =
        mode === 'month'
            ? new Date(`${selectedMonth}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
            : mode === 'year'
              ? String(selectedYear)
              : `${rangeStart ? new Date(`${rangeStart}T00:00:00`).toLocaleDateString() : '…'} – ${rangeEnd ? new Date(`${rangeEnd}T00:00:00`).toLocaleDateString() : '…'}`

    // Exactly what the grid shows: visible columns, rows after filters/sorting, and the totals row.
    const runExport = async (kind: 'excel' | 'pdf') => {
        const api = gridApiRef.current
        if (!api) return
        setExporting(kind)
        try {
            const title = `${property?.title ?? 'Property'} - Finance`
            const subtitle = `${periodLabel}${api.isColumnFilterPresent() ? ' · column filters applied' : ''}`
            if (kind === 'excel') await exportGridExcel(api, title, subtitle)
            else await exportGridPdf(api, title, subtitle)
        } catch (err) {
            console.error('Finance export failed', err)
        } finally {
            setExporting(null)
        }
    }

    const rangeInput = 'h-10 rounded-md border border-border bg-card px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring/20'

    return (
        <div className="flex h-full flex-col bg-card text-foreground">
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border p-3 sm:gap-3 sm:p-5">
                <div role="tablist" aria-label="Period" className="flex rounded-md bg-muted p-1">
                    {(['month', 'year', 'custom'] as RangeMode[]).map((m) => (
                        <button
                            key={m}
                            type="button"
                            role="tab"
                            aria-selected={mode === m}
                            onClick={() => setMode(m)}
                            className={`h-8 rounded px-3 text-sm font-medium capitalize transition-colors ${
                                mode === m ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            {m === 'custom' ? 'Custom range' : m}
                        </button>
                    ))}
                </div>

                {mode === 'month' && (
                    <input type="month" aria-label="Month" value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)} className={rangeInput} />
                )}
                {mode === 'year' && (
                    <input
                        type="number"
                        aria-label="Year"
                        value={selectedYear}
                        onChange={(e) => setSelectedYear(Number(e.target.value))}
                        className={`${rangeInput} w-28`}
                    />
                )}
                {mode === 'custom' && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <input type="date" aria-label="From" value={rangeStart} onChange={(e) => setRangeStart(e.target.value)} className={rangeInput} />
                        to
                        <input type="date" aria-label="To" value={rangeEnd} onChange={(e) => setRangeEnd(e.target.value)} className={rangeInput} />
                    </div>
                )}

                <div className="ml-auto flex flex-wrap items-center gap-2">
                    <GridColumnsButton api={gridApi} storageKey="finance" lockedColIds={['guest']} />
                    <button
                        type="button"
                        onClick={() => runExport('excel')}
                        disabled={exporting !== null || rows.length === 0}
                        className="inline-flex h-10 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
                    >
                        {exporting === 'excel' ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4 text-emerald-600" />}
                        Excel
                    </button>
                    <button
                        type="button"
                        onClick={() => runExport('pdf')}
                        disabled={exporting !== null || rows.length === 0}
                        className="inline-flex h-10 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
                    >
                        {exporting === 'pdf' ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4 text-red-600" />}
                        PDF
                    </button>
                </div>
            </div>

            <p className="hidden shrink-0 border-b border-border bg-muted/40 px-4 py-2 text-xs text-muted-foreground sm:block sm:px-5">
                {!isClient && 'Click an amount to record what was actually received - it saves when you press Enter or click away. '}Counted by check-in date. Use Columns to choose what's shown - Excel / PDF export exactly what the table shows.
            </p>

            <div className="min-h-0 flex-1">
                <DataGrid<IncomeRow>
                    rows={rows}
                    columns={columns}
                    getRowId={(r) => r._id}
                    onGridReady={(api) => {
                        applySavedColumns(api, 'finance', ['guest'])
                        gridApiRef.current = api
                        setGridApi(api)
                    }}
                    gridProps={{
                        pinnedBottomRowData: [totalRow],
                        singleClickEdit: true,
                        stopEditingWhenCellsLoseFocus: true,
                        onCellValueChanged: handleCellChange,
                        getRowClass: (p) => (p.data?.isTotal ? 'bg-secondary' : undefined),
                    }}
                />
            </div>
        </div>
    )
}

export default PropertyIncomePage
