import type { BookingProperty, DisplayBooking } from '../hooks/useBookingsList'
import { bookingTotal } from './bookingTotal'

/**
 * Excel / PDF reports of the bookings table, built from exactly what the
 * table currently shows: its visible columns in their on-screen order, and
 * its rows after search, status tabs, column filters and sorting. The "Added
 * by" and action columns are never exported.
 */

type Cell = string | number | null
type ExportColumn = { header: string; value: (b: DisplayBooking) => Cell; kind?: 'money' | 'number' | 'text'; width: number }

const NOT_EXPORTED = new Set(['addedBy', 'actions'])

const dateText = (value: string | number | undefined) =>
    value ? new Date(value).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) : ''

const nights = (b: DisplayBooking) => {
    const a = new Date(b.checkIn)
    const z = new Date(b.checkOut)
    const ms =
        new Date(z.getFullYear(), z.getMonth(), z.getDate()).getTime() - new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime()
    return Math.max(0, Math.round(ms / 86_400_000))
}

function columnsFor(colIds: string[], propertyMap: Record<string, BookingProperty>): ExportColumn[] {
    const out: ExportColumn[] = []
    let currencyAdded = false
    const addCurrency = () => {
        if (currencyAdded) return
        currencyAdded = true
        out.push({ header: 'Currency', value: (b) => b.currency ?? '', width: 10 })
    }
    for (const id of colIds) {
        if (NOT_EXPORTED.has(id)) continue
        switch (id) {
            case 'guest':
                out.push({ header: 'Guest', value: (b) => b.guestName, width: 26 })
                out.push({ header: 'Phone', value: (b) => b.guestPhone ?? '', width: 18 })
                out.push({ header: 'Guests', value: (b) => b.guests ?? null, kind: 'number', width: 8 })
                break
            case 'property':
                out.push({ header: 'Property', value: (b) => propertyMap[b.propertyId]?.title ?? '', width: 24 })
                break
            case 'stay':
                out.push({ header: 'Check-in', value: (b) => dateText(b.checkIn), width: 14 })
                out.push({ header: 'Check-out', value: (b) => dateText(b.checkOut), width: 14 })
                out.push({ header: 'Nights', value: nights, kind: 'number', width: 8 })
                break
            case 'status':
                out.push({ header: 'Status', value: (b) => b.status, width: 12 })
                break
            case 'source':
                out.push({ header: 'Source', value: (b) => b.source, width: 14 })
                break
            case 'total':
                addCurrency()
                out.push({ header: 'Total', value: bookingTotal, kind: 'money', width: 14 })
                break
            case 'advance':
                addCurrency()
                out.push({ header: 'Advance', value: (b) => b.advancePayment ?? null, kind: 'money', width: 14 })
                break
            case 'fnb':
                addCurrency()
                out.push({ header: 'F&B sale', value: (b) => b.fnbSale ?? null, kind: 'money', width: 14 })
                break
            case 'created':
                out.push({
                    header: 'Created',
                    value: (b) =>
                        b.createdAtMs
                            ? `${dateText(b.createdAtMs)} ${new Date(b.createdAtMs).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
                            : '',
                    width: 20,
                })
                break
        }
    }
    return out
}

const fileStamp = () => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const safeName = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'Bookings'

function download(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export type ExportRequest = {
    rows: DisplayBooking[]
    colIds: string[]
    propertyMap: Record<string, BookingProperty>
    title: string
    // e.g. "Status: Confirmed · Search: “perera”" - printed under the title.
    filterSummary?: string
}

export async function exportBookingsExcel({ rows, colIds, propertyMap, title, filterSummary }: ExportRequest) {
    const { default: ExcelJS } = await import('exceljs')
    const cols = columnsFor(colIds, propertyMap)
    const wb = new ExcelJS.Workbook()
    wb.created = new Date()
    const ws = wb.addWorksheet('Bookings', { views: [{ state: 'frozen', ySplit: 4 }] })

    ws.addRow([title]).font = { bold: true, size: 14 }
    ws.addRow([`Generated ${new Date().toLocaleString()} · ${rows.length} bookings${filterSummary ? ` · ${filterSummary}` : ''}`]).font = {
        size: 10,
        color: { argb: 'FF6B7280' },
    }
    ws.addRow([])

    const header = ws.addRow(cols.map((c) => c.header))
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    header.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF111827' } }
        cell.alignment = { vertical: 'middle' }
    })
    header.height = 20

    rows.forEach((b) => ws.addRow(cols.map((c) => c.value(b))))

    cols.forEach((c, i) => {
        const col = ws.getColumn(i + 1)
        col.width = c.width
        if (c.kind === 'money') col.numFmt = '#,##0.00'
        if (c.kind === 'money' || c.kind === 'number') col.alignment = { horizontal: 'right' }
    })
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: cols.length } }

    const buffer = await wb.xlsx.writeBuffer()
    download(
        new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        `${safeName(title)}-${fileStamp()}.xlsx`
    )
}

export async function exportBookingsPdf({ rows, colIds, propertyMap, title, filterSummary }: ExportRequest) {
    const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
    const cols = columnsFor(colIds, propertyMap)
    const doc = new jsPDF({ orientation: cols.length > 6 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' })

    doc.setFontSize(15)
    doc.setFont('helvetica', 'bold')
    doc.text(title, 40, 44)
    doc.setFontSize(9)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(107, 114, 128)
    doc.text(`Generated ${new Date().toLocaleString()} · ${rows.length} bookings${filterSummary ? ` · ${filterSummary}` : ''}`, 40, 60)

    const money = (v: Cell) => (typeof v === 'number' ? v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '')

    autoTable(doc, {
        startY: 74,
        head: [cols.map((c) => c.header)],
        body: rows.map((b) => cols.map((c) => (c.kind === 'money' ? money(c.value(b)) : String(c.value(b) ?? '')))),
        styles: { fontSize: 8, cellPadding: 4, textColor: [17, 24, 39], lineColor: [229, 231, 235], lineWidth: 0.5 },
        headStyles: { fillColor: [17, 24, 39], textColor: 255, fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [249, 250, 251] },
        columnStyles: Object.fromEntries(
            cols.map((c, i) => [i, c.kind === 'money' || c.kind === 'number' ? { halign: 'right' as const } : {}])
        ),
        margin: { left: 40, right: 40 },
        didDrawPage: () => {
            const page = doc.getNumberOfPages()
            doc.setFontSize(8)
            doc.setTextColor(156, 163, 175)
            doc.text(`Page ${page}`, doc.internal.pageSize.getWidth() - 70, doc.internal.pageSize.getHeight() - 20)
        },
    })

    doc.save(`${safeName(title)}-${fileStamp()}.pdf`)
}

