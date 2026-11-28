import { useState } from 'react'
import type { GridApi } from 'ag-grid-community'
import { Check, Columns3 } from 'lucide-react'
import { saveHiddenColumns } from './gridColumns'

type Props<T> = {
    api: GridApi<T> | null
    // Remembers the choice per table, e.g. "finance".
    storageKey: string
    // Columns that always stay visible (e.g. the guest name).
    lockedColIds?: string[]
}

type Option = { id: string; label: string; visible: boolean; locked: boolean }

/**
 * "Columns" checklist for any AG Grid: show / hide columns, remembered in the
 * browser. Columns without a header (action buttons) aren't listed. Restore
 * the saved choice with applySavedColumns() in the grid's onGridReady.
 */
function GridColumnsButton<T>({ api, storageKey, lockedColIds = [] }: Props<T>) {
    const [open, setOpen] = useState(false)
    // Bumped after a change so the list re-reads the grid.
    const [, setVersion] = useState(0)

    const readOptions = (gridApi: GridApi<T>) =>
        (gridApi.getColumns() ?? [])
            .filter((c) => (c.getColDef().headerName ?? '').trim() !== '' && c.getColId() !== 'actions')
            .map((c) => ({
                id: c.getColId(),
                label: c.getColDef().headerName ?? c.getColId(),
                visible: c.isVisible(),
                locked: lockedColIds.includes(c.getColId()),
            }))

    const options: Option[] = api ? readOptions(api) : []

    const save = (gridApi: GridApi<T>) => {
        saveHiddenColumns(storageKey, readOptions(gridApi).filter((o) => !o.visible).map((o) => o.id))
        setVersion((v) => v + 1)
    }

    const toggle = (id: string, visible: boolean) => {
        if (!api) return
        api.setColumnsVisible([id], visible)
        save(api)
    }

    const showAll = () => {
        if (!api) return
        api.setColumnsVisible(options.map((o) => o.id), true)
        save(api)
    }

    const hiddenCount = options.filter((o) => !o.visible).length

    return (
        <div className="relative">
            <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                disabled={!api}
                aria-expanded={open}
                className="inline-flex h-10 items-center gap-2 rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground shadow-sm hover:bg-muted disabled:opacity-50"
            >
                <Columns3 className="h-4 w-4" />
                Columns
                {hiddenCount > 0 && <span className="rounded-full bg-secondary px-1.5 text-xs font-semibold text-secondary-foreground">{options.length - hiddenCount}/{options.length}</span>}
            </button>
            {open && (
                <>
                    <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
                    <div className="absolute right-0 top-full z-50 mt-1.5 w-60 rounded-lg border border-border bg-popover p-1.5 shadow-xl">
                        <p className="px-2 pb-1.5 pt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Show columns</p>
                        {options.map((o) => (
                            <label
                                key={o.id}
                                className={`flex items-center gap-2.5 rounded px-2 py-1.5 text-sm text-popover-foreground ${o.locked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-muted'}`}
                                title={o.locked ? 'Always shown' : undefined}
                            >
                                <input type="checkbox" checked={o.visible} disabled={o.locked} onChange={(e) => toggle(o.id, e.target.checked)} className="sr-only" />
                                <span
                                    className={`flex h-4 w-4 items-center justify-center rounded border ${o.visible ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card'}`}
                                    aria-hidden
                                >
                                    {o.visible && <Check className="h-3 w-3" strokeWidth={3} />}
                                </span>
                                {o.label}
                            </label>
                        ))}
                        <div className="my-1 h-px bg-border" />
                        <button type="button" onClick={showAll} className="w-full rounded px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
                            Show all columns
                        </button>
                    </div>
                </>
            )}
        </div>
    )
}

export default GridColumnsButton
