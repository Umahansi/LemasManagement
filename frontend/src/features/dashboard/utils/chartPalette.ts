import { useTheme } from '../../../shared/ThemeContext';

// Same hue family as the app's --chart-1 (amber) / --chart-2 (blue) design
// tokens, but re-lightened for this dashboard's bar/area fills - the raw
// --chart-1 token (oklch L 0.81) fails the dataviz palette validator's
// lightness-band and contrast checks against a white surface (1.86:1).
// These pairs pass every check in both modes - see the plan for the
// validator output. Kept local rather than changing the shared CSS token,
// which Timeline.tsx also relies on for small dots/badges where the paler
// value is fine.
export type ChartPalette = { amber: string; blue: string };

const CHART_PALETTE: Record<'light' | 'dark', ChartPalette> = {
    light: { amber: '#d38500', blue: '#2d62ef' },
    dark: { amber: '#c97c00', blue: '#2671f4' },
};

export function useChartPalette(): ChartPalette {
    const { theme } = useTheme();
    return CHART_PALETTE[theme];
}
