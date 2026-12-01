import { useAuth } from '../../auth/AuthContext'
import { useRef, useState } from 'react'
import { Check, Columns3, Download, FileSpreadsheet, FileText, Loader2 } from 'lucide-react'
import { TOGGLEABLE_COLUMNS, type BookingsListState, type DisplayBooking, type ToggleableColumnId } from '../hooks/useBookingsList'
import { exportBookingsExcel, exportBookingsPdf } from '../utils/bookingExport'

type Props = {
    state: BookingsListState
    showProperty: boolean
    reportTitle: string
}

function Dropdown({ open, onClose, children, width = 240 }: { open: boolean; onClose: () => void; children: React.ReactNode; width?: number }) {
    if (!open) return null
    return (
        <>
            <div className="fixed inset-0 z-40" onClick={onClose} />
            <div className="absolute right-0 top-full z-50 mt-1.5 rounded-lg border border-border bg-popover p-1.5 shadow-xl" style={{ width }}>
                {children}
            </div>
        </>
    )
}

const triggerClass =
    'inline-flex h-10 items-center gap-2 rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground shadow-sm transition-colors hover:bg-muted'

/** "Columns" checkbox picker + "Export" (Excel / PDF) for the bookings table. */
function BookingsTableControls({ state, showProperty, reportTitle }: Props) {
    const [columnsOpen, setColumnsOpen] = useState(false)
    const [exportOpen, setExportOpen] = useState(false)
    const [exporting, setExporting] = useState<'excel' | 'pdf' | null>(null)
    const [error, setError] = useState<string | null>(null)
    const errorTimer = useRef<number | undefined>(undefined)

    const { visibleColumns, setVisibleColumns, gridApiRef, filteredBookings, propertyMap, statusFilter, sourceFilter, searchTerm } = state
    const { isClient } = useAuth()
    const options = TOGGLEABLE_COLUMNS.filter((c) => (showProperty || c.id !== 'property') && !(isClient && c.id === 'addedBy'))

    const toggle = (id: ToggleableColumnId) => {
        const next = visibleColumns.includes(id) ? visibleColumns.filter((c) => c !== id) : [...visibleColumns, id]
        // keep the canonical column order
        setVisibleColumns(TOGGLEABLE_COLUMNS.map((c) => c.id).filter((c) => next.includes(c)))
    }

    const runExport = async (kind: 'excel' | 'pdf') => {
        setExportOpen(false)
        setExporting(kind)
        setError(null)
        try {
            const api = gridApiRef.current
            // What the table shows right now: its rows after column filters and
            // sorting (all pages), and its columns in on-screen order.
            const rows: DisplayBooking[] = []
            let colIds: string[]
            if (api) {
                api.forEachNodeAfterFilterAndSort((node) => {
                    if (node.data) rows.push(node.data)
                })
                colIds = api.getAllDisplayedColumns().map((c) => c.getColId())
            } else {
                rows.push(...filteredBookings)
                colIds = ['guest', ...visibleColumns.filter((c) => showProperty || c !== 'property')]
            }

            const summary = [
                statusFilter !== 'All' && `Status: ${statusFilter}`,
                sourceFilter !== 'All' && `Source: ${sourceFilter}`,
                searchTerm.trim() && `Search: "${searchTerm.trim()}"`,
                api?.isColumnFilterPresent() && 'Column filters applied',
            ]
                .filter(Boolean)
                .join(' · ')

            const request = { rows, colIds, propertyMap, title: reportTitle, filterSummary: summary || undefined }
            if (kind === 'excel') await exportBookingsExcel(request)
            else await exportBookingsPdf(request)
        } catch (e) {
            console.error('Export failed', e)
            setError('Export failed - please try again.')
            window.clearTimeout(errorTimer.current)
            errorTimer.current = window.setTimeout(() => setError(null), 4000)
        } finally {
            setExporting(null)
        }
    }

    return (
        <div className="flex items-center gap-2">
            {error && <span className="text-xs font-medium text-destructive">{error}</span>}

            {/* Columns only change the desktop table - phones show booking cards */}
            <div className="relative hidden md:block">
                <button type="button" onClick={() => setColumnsOpen((o) => !o)} className={triggerClass} aria-expanded={columnsOpen}>
                    <Columns3 className="h-4 w-4" />
                    Columns
                </button>
                <Dropdown open={columnsOpen} onClose={() => setColumnsOpen(false)}>
                    <p className="px-2 pb-1.5 pt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Show columns</p>
                    {options.map((c) => {
                        const checked = visibleColumns.includes(c.id)
                        return (
                            <label key={c.id} className="flex cursor-pointer items-center gap-2.5 rounded px-2 py-1.5 text-sm text-popover-foreground hover:bg-muted">
                                <input type="checkbox" checked={checked} onChange={() => toggle(c.id)} className="sr-only" />
                                <span
                                    className={`flex h-4 w-4 items-center justify-center rounded border ${
                                        checked ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card'
                                    }`}
                                    aria-hidden
                                >
                                    {checked && <Check className="h-3 w-3" strokeWidth={3} />}
                                </span>
                                {c.label}
                            </label>
                        )
                    })}
                    <div className="my-1 h-px bg-border" />
                    <button
                        type="button"
                        onClick={() => setVisibleColumns(TOGGLEABLE_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.id))}
                        className="w-full rounded px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                        Reset to default
                    </button>
                </Dropdown>
            </div>

            <div className="relative">
                <button
                    type="button"
                    onClick={() => setExportOpen((o) => !o)}
                    disabled={exporting !== null}
                    className={`${triggerClass} disabled:opacity-60`}
                    aria-expanded={exportOpen}
                >
                    {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                    {exporting ? 'Exporting…' : 'Export'}
                </button>
                <Dropdown open={exportOpen} onClose={() => setExportOpen(false)} width={250}>
                    <button type="button" onClick={() => runExport('excel')} className="flex w-full items-center gap-2.5 rounded px-2 py-2 text-left text-sm text-popover-foreground hover:bg-muted">
                        <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                        Excel (.xlsx)
                    </button>
                    <button type="button" onClick={() => runExport('pdf')} className="flex w-full items-center gap-2.5 rounded px-2 py-2 text-left text-sm text-popover-foreground hover:bg-muted">
                        <FileText className="h-4 w-4 text-red-600" />
                        PDF report
                    </button>
                    <p className="px-2 pb-1 pt-1.5 text-xs text-muted-foreground">
                        Exports the columns and rows shown in the table. “Added by” and actions are left out.
                    </p>
                </Dropdown>
            </div>
        </div>
    )
}

export default BookingsTableControls
