import { useEffect, useRef, useState } from 'react'
import { Loader2, X } from 'lucide-react'

// What a party smaller than the room's maximum is quoted.
//
// Laid out like Booking's own "Set different prices for different group
// sizes": the same title, the same Occupancy/Price table counting down from
// the base occupancy, the same "Normal price reduced by" phrasing.
//
// It differs in one way that matters, and the card says so rather than
// pretending otherwise. Booking stores a separate figure per occupancy - 5%
// off for nine guests, 10% for eight, and so on. Nestiz carries ONE number,
// `fewer_guest_discount`, applied per guest below the included count. So the
// ladder has a single even step, and the rows below the first are what that
// step works out as rather than nine fields that could disagree.

type Props = {
    /** The rate plan being edited, for the subtitle. */
    label: string
    /** The room type's ceiling; the ladder can never be longer than this. */
    maxGuests: number
    /** Guests the standard rate already covers. Smaller parties pay less. */
    guestsIncluded: number
    /**
     * Whether a smaller-party discount may be set at all.
     *
     * False while Nestiz have not confirmed whether fewer_guest_discount is
     * taken off once or once per guest. The option is shown and disabled
     * rather than hidden: the reason it cannot be used is worth more than a
     * tidy card, and hiding it would have this question asked again.
     */
    discountEnabled: boolean
    base: number | null
    discount: number
    busy: boolean
    error: string | null
    onClose: () => void
    onSave: (guestsIncluded: number, discount: number) => void
}

const money = (n: number) => Math.round(n * 100) / 100

export default function PerGuestPricingDialog({
    label, maxGuests, guestsIncluded, base, discount, discountEnabled, busy, error, onClose, onSave,
}: Props) {
    const [included, setIncluded] = useState(guestsIncluded)
    const [editingIncluded, setEditingIncluded] = useState(false)
    const [stepped, setStepped] = useState(discount > 0)
    const [amount, setAmount] = useState(discount > 0 ? String(discount) : '')
    const [unit, setUnit] = useState<'usd' | 'pct'>('usd')
    const [problem, setProblem] = useState<string | null>(null)
    const first = useRef<HTMLInputElement>(null)

    useEffect(() => {
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
        document.addEventListener('keydown', esc)
        return () => document.removeEventListener('keydown', esc)
    }, [onClose])

    useEffect(() => { if (stepped) first.current?.focus() }, [stepped])

    // A percentage is only a way of typing the figure: Nestiz stores an
    // amount, so it is converted here and the table below shows the result.
    const typed = Number(amount)
    const perGuest = !stepped || !Number.isFinite(typed) || typed <= 0
        ? 0
        : unit === 'usd' ? typed : money(((base ?? 0) * typed) / 100)

    const rows = Array.from({ length: included }, (_, i) => included - i).map((guests) => {
        const fewer = included - guests
        return { guests, off: money(fewer * perGuest), price: money((base ?? 0) - fewer * perGuest) }
    })
    const lowest = rows[rows.length - 1]

    const save = () => {
        if (stepped && perGuest <= 0) { setProblem('Enter how much to take off for each guest'); return }
        if (lowest && lowest.price <= 0) {
            setProblem(`At 1 guest that comes to US$ ${lowest.price}. Lower the discount.`)
            return
        }
        setProblem(null)
        onSave(included, stepped ? perGuest : 0)
    }

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-6"
            onClick={onClose}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                role="dialog" aria-modal="true" aria-label="Set different prices for different group sizes"
                className="w-full max-w-xl rounded-xl border border-border bg-card shadow-2xl"
            >
                <div className="flex items-start justify-between gap-3 px-6 pt-5">
                    <div>
                        <h2 className="text-lg font-semibold text-foreground">
                            Set different prices for different group sizes
                        </h2>
                        <p className="text-sm text-muted-foreground">{label}</p>
                    </div>
                    <button
                        type="button" onClick={onClose} aria-label="Close"
                        className="rounded p-1 text-muted-foreground hover:bg-muted"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <p className="px-6 pt-3 text-sm text-muted-foreground">
                    Your price can change depending on how many guests stay. Lemas sends one
                    discount a head to the platforms, so every guest below the base occupancy
                    takes off the same amount.
                </p>

                <div className="space-y-2 px-6 pt-4">
                    {([
                        [false, 'Same price for any group size', 'How a whole bungalow is usually let: one price, however many people come.'],
                        [true, 'Less for smaller groups', 'Takes a fixed amount off for each guest below the base occupancy.'],
                    ] as const).map(([on, title, hint]) => (
                        <label key={title}
                            className={`flex gap-2.5 ${
                                on && !discountEnabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                            }`}>
                            <input
                                type="radio" name="per-guest-mode" checked={stepped === on}
                                disabled={on && !discountEnabled}
                                onChange={() => { setStepped(on); setProblem(null) }}
                                className="mt-1 h-3.5 w-3.5"
                            />
                            <span>
                                <span className="block text-sm font-medium text-foreground">{title}</span>
                                <span className="block text-xs text-muted-foreground">{hint}</span>
                                {on && !discountEnabled && (
                                    <span className="mt-1 block text-xs text-amber-700 dark:text-amber-400">
                                        On hold. Nestiz carry one number for this and have not confirmed
                                        whether it comes off once or once per guest &mdash; the two differ by
                                        the size of the party, so Lemas will not guess with real prices.
                                    </span>
                                )}
                            </span>
                        </label>
                    ))}
                </div>

                {stepped && (
                    <div className="mx-6 mt-4 flex flex-wrap items-center gap-2 rounded-lg bg-muted/40 px-3 py-2.5">
                        <span className="text-sm text-foreground">Reduce by</span>
                        <input
                            ref={first}
                            value={amount}
                            onChange={(e) => { setAmount(e.target.value); setProblem(null) }}
                            inputMode="decimal" placeholder="0"
                            className="h-9 w-24 rounded-md border border-input bg-card px-2 text-sm font-medium text-foreground"
                        />
                        <select
                            value={unit}
                            onChange={(e) => { setUnit(e.target.value as 'usd' | 'pct'); setProblem(null) }}
                            aria-label="Discount unit"
                            className="h-9 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                        >
                            <option value="usd">US$</option>
                            <option value="pct">%</option>
                        </select>
                        <span className="text-sm text-muted-foreground">
                            for each guest below {included}
                            {unit === 'pct' && perGuest > 0 && <> &mdash; US$ {perGuest} a head</>}
                        </span>
                    </div>
                )}

                {/* The table Booking shows, with the figures this discount
                    actually produces rather than a field per row that could
                    disagree with what gets sent. */}
                <div className="mx-6 mt-4 overflow-hidden rounded-lg border border-border">
                    <div className="flex bg-muted/40 px-3 py-2 text-xs font-semibold text-muted-foreground">
                        <span className="w-36 shrink-0">Occupancy</span>
                        <span className="flex-1">Price</span>
                    </div>
                    <div className="max-h-72 overflow-y-auto">
                        {rows.map((row, i) => (
                            <div key={row.guests} className="flex items-center border-t border-border px-3 py-2.5 text-sm">
                                <span className="w-36 shrink-0 text-foreground">
                                    {row.guests} guest{row.guests === 1 ? '' : 's'}
                                    {i === 0 && (
                                        editingIncluded ? (
                                            <input
                                                type="number" min={1} max={maxGuests} value={included}
                                                onChange={(e) => {
                                    setIncluded(Math.min(maxGuests, Math.max(1, Number(e.target.value) || 1)))
                                    setProblem(null)
                                }}
                                                onBlur={() => setEditingIncluded(false)}
                                                autoFocus
                                                className="mt-1 block h-7 w-16 rounded border border-input bg-card px-1 text-xs"
                                            />
                                        ) : (
                                            <button
                                                type="button" onClick={() => setEditingIncluded(true)}
                                                className="mt-0.5 block text-xs text-primary underline-offset-2 hover:underline"
                                            >
                                                Edit base occupancy
                                            </button>
                                        )
                                    )}
                                </span>
                                <span className="flex-1 text-muted-foreground">
                                    {i === 0 || row.off === 0
                                        ? 'Normal price'
                                        : <>Normal price reduced by US$ {row.off}</>}
                                </span>
                                <span className="font-medium tabular-nums text-foreground">
                                    {base == null ? '--' : `US$ ${row.price}`}
                                </span>
                            </div>
                        ))}
                    </div>
                </div>

                {included < maxGuests && (
                    <p className="px-6 pt-2 text-xs text-muted-foreground">
                        Parties of {included + 1} to {maxGuests} are charged the extra-guest fee on
                        top of the normal price, which is set with the room type.
                    </p>
                )}

                {(problem || error) && (
                    <p className="px-6 pt-3 text-sm text-red-600 dark:text-red-400">{problem ?? error}</p>
                )}

                <div className="mt-5 flex items-center justify-end gap-2 border-t border-border px-6 py-4">
                    <button
                        type="button" onClick={onClose}
                        className="h-9 rounded-md border border-input bg-card px-4 text-sm font-medium text-foreground hover:bg-muted"
                    >
                        Cancel
                    </button>
                    <button
                        type="button" onClick={save} disabled={busy}
                        className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                    >
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        Save
                    </button>
                </div>
            </div>
        </div>
    )
}
