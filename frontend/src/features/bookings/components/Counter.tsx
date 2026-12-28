import { Minus, Plus } from 'lucide-react'

type Props = {
    value: number
    onChange: (value: number) => void
    // What is being counted, for screen readers: "Triple Room rooms".
    label: string
    min?: number
    max?: number
    // Called when + is pressed at the maximum, to say why. Without it, + is disabled there.
    onLimit?: () => void
}

/** − 2 + */
function Counter({ value, onChange, label, min = 0, max = Infinity, onLimit }: Props) {
    const button =
        'flex h-9 w-9 items-center justify-center rounded-md text-primary transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:text-muted-foreground/40 disabled:hover:bg-transparent'
    const atMax = value >= max
    return (
        <div role="group" aria-label={label} className="inline-flex shrink-0 items-center rounded-lg border border-input bg-card">
            <button type="button" onClick={() => onChange(value - 1)} disabled={value <= min} aria-label={`Fewer ${label}`} className={button}>
                <Minus className="h-4 w-4" />
            </button>
            <span aria-live="polite" className="w-8 text-center text-sm font-bold tabular-nums text-foreground">{value}</span>
            <button type="button" onClick={() => (atMax ? onLimit?.() : onChange(value + 1))} disabled={atMax && !onLimit} aria-label={`More ${label}`} className={button}>
                <Plus className="h-4 w-4" />
            </button>
        </div>
    )
}

export default Counter
