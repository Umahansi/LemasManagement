import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { IHeaderParams } from 'ag-grid-community'
import { ArrowDown, ArrowUp, ArrowUpDown, EyeOff, Filter, MoreVertical, X } from 'lucide-react'

export type HeaderParams = IHeaderParams & { onHide?: (colId: string) => void }

/** Column header with a ⋮ menu: sort, filter, hide. */
function ColumnHeader(params: HeaderParams) {
    const { column, displayName, api, onHide } = params
    const [sort, setSort] = useState(column.getSort())
    const [filtered, setFiltered] = useState(column.isFilterActive())
    const [menu, setMenu] = useState<{ top: number; left: number } | null>(null)
    const buttonRef = useRef<HTMLButtonElement>(null)

    useEffect(() => {
        const onSort = () => setSort(column.getSort())
        const onFilter = () => setFiltered(column.isFilterActive())
        column.addEventListener('sortChanged', onSort)
        column.addEventListener('filterActiveChanged', onFilter)
        return () => {
            column.removeEventListener('sortChanged', onSort)
            column.removeEventListener('filterActiveChanged', onFilter)
        }
    }, [column])

    const colId = column.getColId()
    const sortable = column.isSortable()
    const filterable = Boolean(column.getColDef().filter)
    const hideable = Boolean(onHide)
    const hasMenu = sortable || filterable || hideable

    const openMenu = () => {
        const rect = buttonRef.current?.getBoundingClientRect()
        if (!rect) return
        const width = 200
        setMenu({ top: rect.bottom + 4, left: Math.min(window.innerWidth - width - 8, Math.max(8, rect.right - width)) })
    }
    const close = () => setMenu(null)

    const item = 'flex w-full items-center gap-2.5 rounded px-2.5 py-1.5 text-left text-sm text-popover-foreground hover:bg-muted'

    return (
        <div className="group/header flex w-full items-center gap-1">
            <button
                type="button"
                disabled={!sortable}
                onClick={(e) => params.progressSort(e.shiftKey)}
                className="flex min-w-0 items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground enabled:hover:text-foreground"
            >
                <span className="truncate">{displayName}</span>
                {sort === 'asc' && <ArrowUp className="h-3.5 w-3.5 shrink-0 text-foreground" />}
                {sort === 'desc' && <ArrowDown className="h-3.5 w-3.5 shrink-0 text-foreground" />}
            </button>
            {filtered && (
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground" title="Filter applied">
                    <Filter className="h-2.5 w-2.5" />
                </span>
            )}
            {hasMenu && (
                <button
                    ref={buttonRef}
                    type="button"
                    onClick={openMenu}
                    aria-label={`${displayName} column options`}
                    className={`ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-opacity hover:bg-muted hover:text-foreground ${
                        menu || filtered ? 'opacity-100' : 'opacity-50 group-hover/header:opacity-100'
                    }`}
                >
                    <MoreVertical className="h-4 w-4" />
                </button>
            )}

            {menu &&
                createPortal(
                    <>
                        <div className="fixed inset-0 z-[60]" onClick={close} />
                        <div
                            role="menu"
                            className="fixed z-[61] w-[200px] rounded-lg border border-border bg-popover p-1 shadow-xl"
                            style={{ top: menu.top, left: menu.left }}
                        >
                            {sortable && (
                                <>
                                    <button type="button" className={item} onClick={() => { params.setSort('asc'); close() }}>
                                        <ArrowUp className="h-4 w-4 text-muted-foreground" /> Sort ascending
                                    </button>
                                    <button type="button" className={item} onClick={() => { params.setSort('desc'); close() }}>
                                        <ArrowDown className="h-4 w-4 text-muted-foreground" /> Sort descending
                                    </button>
                                    {sort && (
                                        <button type="button" className={item} onClick={() => { params.setSort(null); close() }}>
                                            <ArrowUpDown className="h-4 w-4 text-muted-foreground" /> Clear sort
                                        </button>
                                    )}
                                </>
                            )}
                            {filterable && (
                                <>
                                    {sortable && <div className="my-1 h-px bg-border" />}
                                    <button type="button" className={item} onClick={() => { close(); api.showColumnFilter(colId) }}>
                                        <Filter className="h-4 w-4 text-muted-foreground" /> Filter…
                                    </button>
                                    {filtered && (
                                        <button
                                            type="button"
                                            className={item}
                                            onClick={() => {
                                                api.setColumnFilterModel(colId, null).then(() => api.onFilterChanged())
                                                close()
                                            }}
                                        >
                                            <X className="h-4 w-4 text-muted-foreground" /> Clear filter
                                        </button>
                                    )}
                                </>
                            )}
                            {hideable && (
                                <>
                                    <div className="my-1 h-px bg-border" />
                                    <button type="button" className={item} onClick={() => { onHide!(colId); close() }}>
                                        <EyeOff className="h-4 w-4 text-muted-foreground" /> Hide column
                                    </button>
                                </>
                            )}
                        </div>
                    </>,
                    document.body
                )}
        </div>
    )
}

export default ColumnHeader
