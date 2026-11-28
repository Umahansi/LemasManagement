import { AllCommunityModule, ModuleRegistry, themeQuartz } from 'ag-grid-community'

// Shared AG Grid setup for every table in the app (free Community edition).
ModuleRegistry.registerModules([AllCommunityModule])

// Follows the app's CSS variables, so light/dark mode just works.
export const gridTheme = themeQuartz.withParams({
    backgroundColor: 'var(--card)',
    foregroundColor: 'var(--foreground)',
    chromeBackgroundColor: 'var(--card)',
    borderColor: 'var(--border)',
    headerTextColor: 'var(--muted-foreground)',
    headerFontSize: 12,
    headerFontWeight: 600,
    rowHoverColor: 'var(--muted)',
    accentColor: 'var(--primary)',
    menuBackgroundColor: 'var(--popover)',
    fontFamily: 'inherit',
    fontSize: 14,
    wrapperBorder: true,
    wrapperBorderRadius: 12,
    columnBorder: false,
    cellHorizontalPadding: 16,
})


export const dateFilterParams = {
    // Compare by calendar day, ignoring time.
    comparator: (filterDate: Date, cell: Date | null) => {
        if (!cell) return -1
        const d = new Date(cell.getFullYear(), cell.getMonth(), cell.getDate()).getTime()
        return d === filterDate.getTime() ? 0 : d < filterDate.getTime() ? -1 : 1
    },
    buttons: ['apply', 'reset'] as ('apply' | 'reset')[],
}
export const textFilterParams = { buttons: ['apply', 'reset'] as ('apply' | 'reset')[] }
export const numberFilterParams = { buttons: ['apply', 'reset'] as ('apply' | 'reset')[] }

