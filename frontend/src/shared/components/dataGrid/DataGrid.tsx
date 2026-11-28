import { useMemo } from 'react'
import { AgGridReact, type AgGridReactProps } from 'ag-grid-react'
import type { ColDef, GetRowIdParams, GridApi, RowClickedEvent } from 'ag-grid-community'
import ColumnHeader from './ColumnHeader'
import { gridTheme } from './gridTheme'

type Props<T> = {
    rows: T[]
    columns: ColDef<T>[]
    getRowId: (row: T) => string
    onRowClick?: (row: T) => void
    // Column ids whose cells handle their own clicks (buttons, inputs).
    noRowClickColumns?: string[]
    rowHeight?: number
    // Page through rows (default) or grow to fit them (small dashboard tables).
    pagination?: boolean
    pageSize?: number
    autoHeight?: boolean
    // A filter box under every column header (in addition to the ⋮ menu).
    floatingFilters?: boolean
    // Breathing room around the grid; off for grids already inside a card.
    padded?: boolean
    quickFilter?: string
    onGridReady?: (api: GridApi<T>) => void
    // Any other AG Grid options (pinned total rows, cell editing, ...).
    gridProps?: Partial<AgGridReactProps<T>>
}

/**
 * App-wide table: AG Grid (Community) with the Lemas theme, sortable columns,
 * per-column filters behind a ⋮ menu on every header, and paging.
 */
function DataGrid<T>({
    rows,
    columns,
    getRowId,
    onRowClick,
    noRowClickColumns = [],
    rowHeight = 56,
    pagination = true,
    pageSize = 20,
    autoHeight = false,
    floatingFilters = false,
    padded = true,
    quickFilter,
    onGridReady,
    gridProps,
}: Props<T>) {
    const defaultColDef = useMemo<ColDef<T>>(
        () => ({
            sortable: true,
            resizable: true,
            filter: 'agTextColumnFilter',
            filterParams: { buttons: ['apply', 'reset'] },
            suppressHeaderMenuButton: true,
            suppressHeaderFilterButton: true,
            headerComponent: ColumnHeader,
            cellClass: 'flex items-center',
            minWidth: 90,
            floatingFilter: floatingFilters,
        }),
        [floatingFilters]
    )

    return (
        <div className={`${autoHeight ? '' : 'h-full'} ${padded ? 'px-2 pb-2 pt-2 sm:px-5 sm:pb-5 sm:pt-4' : ''}`}>
        <AgGridReact<T>
            theme={gridTheme}
            rowData={rows}
            columnDefs={columns}
            defaultColDef={defaultColDef}
            getRowId={(p: GetRowIdParams<T>) => getRowId(p.data)}
            rowHeight={rowHeight}
            headerHeight={46}
            pagination={pagination}
            paginationPageSize={pageSize}
            paginationPageSizeSelector={pagination ? [10, 20, 50, 100] : false}
            domLayout={autoHeight ? 'autoHeight' : 'normal'}
            quickFilterText={quickFilter}
            animateRows={false}
            suppressCellFocus
            rowClass={onRowClick ? 'cursor-pointer' : undefined}
            onGridReady={(e) => onGridReady?.(e.api)}
            onRowClicked={(e: RowClickedEvent<T>) => {
                if (!onRowClick || !e.data) return
                const target = e.event?.target as HTMLElement | null
                if (target?.closest('button, a, input, select, textarea, label')) return
                const colId = (target?.closest('[col-id]') as HTMLElement | null)?.getAttribute('col-id')
                if (colId && noRowClickColumns.includes(colId)) return
                onRowClick(e.data)
            }}
            {...gridProps}
        />
        </div>
    )
}

export default DataGrid
