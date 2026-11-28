import type { GridApi } from 'ag-grid-community'

// Remembered column choices for a grid ("Columns" button), per table.

const storageKey = (key: string) => `gridHiddenColumns:${key}`

export function readHiddenColumns(key: string): string[] {
    try {
        return JSON.parse(localStorage.getItem(storageKey(key)) ?? '[]')
    } catch {
        return []
    }
}

export function saveHiddenColumns(key: string, ids: string[]) {
    localStorage.setItem(storageKey(key), JSON.stringify(ids))
}

/** Call from the grid's onGridReady to restore the saved column choice. */
export function applySavedColumns<T>(api: GridApi<T>, key: string, lockedColIds: string[] = []) {
    const hidden = readHiddenColumns(key).filter((id) => !lockedColIds.includes(id))
    if (hidden.length) api.setColumnsVisible(hidden, false)
}
