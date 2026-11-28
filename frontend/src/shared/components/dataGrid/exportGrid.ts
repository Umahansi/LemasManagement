import type { Column, GridApi, IRowNode } from 'ag-grid-community'

/**
 * Excel / PDF export of exactly what an AG Grid currently shows: its visible
 * columns in on-screen order, its rows after filters and sorting (all pages),
 * plus any pinned total rows at the bottom. Columns without a header (action
 * buttons, thumbnails) are left out.
 */

type Cell = string | number | null

const dateText = (d: Date) => d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })

function exportColumns<T>(api: GridApi<T>): Column[] {
    return api
        .getAllDisplayedColumns()
        .filter((c) => (c.getColDef().headerName ?? '').trim() !== '' && c.getColId() !== 'actions')
}

function cellOf<T>(api: GridApi<T>, node: IRowNode<T>, col: Column): Cell {
    const raw = api.getCellValue({ rowNode: node, colKey: col })
    if (raw == null || raw === '') return null
    if (raw instanceof Date) return dateText(raw)
    if (typeof raw === 'number') return raw
    const formatted = api.getCellValue({ rowNode: node, colKey: col, useFormatter: true })
    return formatted == null ? String(raw) : String(formatted)
}

function collect<T>(api: GridApi<T>) {
    const cols = exportColumns(api)
    const rows: Cell[][] = []
    api.forEachNodeAfterFilterAndSort((node) => {
        if (node.data) rows.push(cols.map((c) => cellOf(api, node, c)))
    })
    const totals: Cell[][] = []
    for (let i = 0; i < api.getPinnedBottomRowCount(); i++) {
        const node = api.getPinnedBottomRow(i)
        if (node) totals.push(cols.map((c) => cellOf(api, node, c)))
    }
    // A column is numeric if every non-empty value in it is a number.
    const numeric = cols.map((_, i) => [...rows, ...totals].every((r) => r[i] == null || typeof r[i] === 'number'))
    return { headers: cols.map((c) => c.getColDef().headerName ?? c.getColId()), rows, totals, numeric }
}

const stamp = () => new Date().toISOString().slice(0, 10)
const safeName = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'Export'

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

export async function exportGridExcel<T>(api: GridApi<T>, title: string, subtitle?: string) {
    const { default: ExcelJS } = await import('exceljs')
    const { headers, rows, totals, numeric } = collect(api)
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Report', { views: [{ state: 'frozen', ySplit: 4 }] })
    ws.addRow([title]).font = { bold: true, size: 14 }
    ws.addRow([`${subtitle ? `${subtitle} · ` : ''}Generated ${new Date().toLocaleString()} · ${rows.length} rows`]).font = { size: 10, color: { argb: 'FF6B7280' } }
    ws.addRow([])
    const head = ws.addRow(headers)
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    head.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2B1D14' } }
    })
    rows.forEach((r) => ws.addRow(r))
    totals.forEach((r) => {
        const row = ws.addRow(r)
        row.font = { bold: true }
        row.eachCell((cell) => {
            cell.border = { top: { style: 'thin' } }
        })
    })
    headers.forEach((h, i) => {
        const col = ws.getColumn(i + 1)
        col.width = Math.min(40, Math.max(12, h.length + 4, ...rows.map((r) => String(r[i] ?? '').length + 2)))
        if (numeric[i]) {
            col.numFmt = '#,##0.##'
            col.alignment = { horizontal: 'right' }
        }
    })
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: headers.length } }
    const buffer = await wb.xlsx.writeBuffer()
    download(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${safeName(title)}-${stamp()}.xlsx`)
}

export async function exportGridPdf<T>(api: GridApi<T>, title: string, subtitle?: string) {
    const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
    const { headers, rows, totals, numeric } = collect(api)
    const doc = new jsPDF({ orientation: headers.length > 5 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' })
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(15)
    doc.text(title, 40, 44)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.setTextColor(107, 114, 128)
    doc.text(`${subtitle ? `${subtitle} · ` : ''}Generated ${new Date().toLocaleString()} · ${rows.length} rows`, 40, 60)
    const fmt = (v: Cell) => (typeof v === 'number' ? v.toLocaleString(undefined, { maximumFractionDigits: 2 }) : (v ?? ''))
    autoTable(doc, {
        startY: 74,
        head: [headers],
        body: rows.map((r) => r.map(fmt)),
        foot: totals.length ? totals.map((r) => r.map(fmt)) : undefined,
        styles: { fontSize: 8, cellPadding: 4, textColor: [42, 29, 20], lineColor: [233, 224, 210], lineWidth: 0.5 },
        headStyles: { fillColor: [43, 29, 20], textColor: 255, fontStyle: 'bold' },
        footStyles: { fillColor: [243, 235, 221], textColor: [42, 29, 20], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [250, 247, 242] },
        columnStyles: Object.fromEntries(numeric.map((n, i) => [i, n ? { halign: 'right' as const } : {}])),
        margin: { left: 40, right: 40 },
    })
    doc.save(`${safeName(title)}-${stamp()}.pdf`)
}
