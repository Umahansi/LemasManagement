import { UserPlus } from 'lucide-react'
import { currencies } from '../constants/currencies'
import type { MealType } from '../utils/mealPlan'
import { plansFor, plansUsed, shownRates, type PricedLine, type RoomLine, type StandardRates } from '../utils/roomLines'
import { fieldClass, formatAmount, labelClass, plural } from './formStyles'

type Props = {
    priced: PricedLine[]
    onUpdateLine: (id: string, patch: Partial<RoomLine>) => void
    standardFor: (type: string) => StandardRates
    titleFor: (line: RoomLine) => string
    nights: number
    defaultPlan: MealType
    currency: string
    onCurrency: (code: string) => void
    advance: string
    advanceDate: string
    // Advances are only taken on confirmed bookings.
    advanceAllowed: boolean
    onAdvance: (value: string) => void
    onAdvanceDate: (value: string) => void
    fnbSale: string
    onFnbSale: (value: string) => void
    // Rooms, extra persons and F&B.
    total: number
    advancePaid: number
}

/** Every amount of the booking, in one place. */
function BillingPanel(p: Props) {
    const money = (v: number) => formatAmount(p.currency, v)
    const roomsTotal = p.priced.reduce((s, l) => s + l.roomsTotal, 0)
    const extrasTotal = p.priced.reduce((s, l) => s + l.extrasTotal, 0)
    const missing = p.priced.some((l) => l.missingRate)

    return (
        <div className="space-y-3">
            <div className="flex items-center gap-2">
                <span className="h-3.5 w-1 rounded-full bg-gold" aria-hidden />
                <h3 className="text-xs font-bold uppercase tracking-wide text-foreground">Billing</h3>
                <div role="radiogroup" aria-label="Currency" className="ml-auto flex rounded-md bg-muted p-0.5">
                    {currencies.map((c) => (
                        <button
                            key={c.code}
                            type="button"
                            role="radio"
                            aria-checked={p.currency === c.code}
                            onClick={() => p.currency !== c.code && p.onCurrency(c.code)}
                            className={`h-7 rounded px-3 text-xs font-semibold transition-colors ${
                                p.currency === c.code ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            {c.code}
                        </button>
                    ))}
                </div>
            </div>

            {p.priced.length === 0 && (
                <p className="rounded-lg border border-dashed border-border bg-card px-3 py-4 text-center text-sm text-muted-foreground">
                    Add a room to see its price here.
                </p>
            )}

            {p.priced.map((line) => (
                <LineBilling
                    key={line.line.id}
                    priced={line}
                    onUpdateLine={p.onUpdateLine}
                    standardFor={p.standardFor}
                    titleFor={p.titleFor}
                    nights={p.nights}
                    defaultPlan={p.defaultPlan}
                    money={money}
                />
            ))}

            {missing && (
                <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                    No {p.currency} rate is set for this meal plan, so enter one above. Standard rates are kept in Property settings, under Room types.
                </p>
            )}

            <div className="rounded-lg border border-border bg-card p-3">
                <div className="grid grid-cols-2 gap-3">
                    <label>
                        <span className={labelClass}>Advance paid</span>
                        <AmountInput value={p.advance} onChange={p.onAdvance} disabled={!p.advanceAllowed} label="Advance paid" />
                    </label>
                    <label>
                        <span className={labelClass}>Advance date</span>
                        <input type="date" disabled={!p.advanceAllowed} value={p.advanceDate} onChange={(e) => p.onAdvanceDate(e.target.value)} className={fieldClass} />
                    </label>
                    {!p.advanceAllowed && <p className="col-span-2 -mt-1.5 text-xs text-muted-foreground">Set the status to Confirmed to record an advance.</p>}
                    <label className="col-span-2">
                        <span className={labelClass}>Food &amp; beverage sale ({p.currency})</span>
                        <AmountInput value={p.fnbSale} onChange={p.onFnbSale} label="Food and beverage sale" />
                        <span className="mt-1 block text-xs text-muted-foreground">Restaurant or bar bills, in {p.currency} like the rest of this booking. Added to the total.</span>
                    </label>
                </div>
            </div>

            <dl className="space-y-1 rounded-lg border border-border bg-card px-3 py-3 text-sm">
                <Row label="Rooms" value={money(roomsTotal)} />
                {extrasTotal > 0 && <Row label="Extra persons" value={money(extrasTotal)} />}
                {Number(p.fnbSale) > 0 && <Row label="Food & beverage" value={money(Number(p.fnbSale))} />}
                <div className="flex items-baseline justify-between border-t border-border pt-2">
                    <dt className="font-semibold text-foreground">Total</dt>
                    <dd className="text-xl font-bold tabular-nums text-foreground">{money(p.total)}</dd>
                </div>
                {p.advancePaid > 0 && <Row label="Advance paid" value={`− ${money(p.advancePaid)}`} />}
                <div className="flex justify-between font-semibold text-foreground">
                    <dt>Balance due</dt>
                    <dd className="tabular-nums">{money(p.total - p.advancePaid)}</dd>
                </div>
            </dl>
        </div>
    )
}

function Row({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex justify-between text-muted-foreground">
            <dt>{label}</dt>
            <dd className="tabular-nums">{value}</dd>
        </div>
    )
}

function AmountInput({ value, onChange, label, disabled, warn }: { value: string; onChange: (v: string) => void; label: string; disabled?: boolean; warn?: boolean }) {
    return (
        <input
            type="number"
            min={0}
            step="0.01"
            inputMode="decimal"
            value={value}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
            // Scrolling the page over a focused number box would change the amount.
            onWheel={(e) => e.currentTarget.blur()}
            placeholder="0.00"
            aria-label={label}
            className={`${fieldClass} text-right tabular-nums ${warn ? 'border-amber-400 bg-amber-50 dark:bg-amber-500/10' : ''}`}
        />
    )
}

type LineProps = Pick<Props, 'onUpdateLine' | 'standardFor' | 'titleFor' | 'nights' | 'defaultPlan'> & { priced: PricedLine; money: (v: number) => string }

function LineBilling({ priced, onUpdateLine, standardFor, titleFor, nights, defaultPlan, money }: LineProps) {
    const { line } = priced
    const standard = standardFor(line.type)
    const shown = shownRates(line, standard)
    const used = plansUsed(line, nights, defaultPlan)
    const nightly = plansFor(line, nights, defaultPlan)
    const rooms = line.unitIds.length
    const update = (patch: Partial<RoomLine>) => onUpdateLine(line.id, patch)
    const meals = used.filter((plan) => plan !== 'RO')

    return (
        <section aria-label={titleFor(line)} className="overflow-hidden rounded-lg border border-border bg-card">
            <div className="space-y-2 p-3">
                <div className="flex items-baseline justify-between gap-3">
                    <h4 className="min-w-0 text-sm font-semibold text-foreground">{titleFor(line)}</h4>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">{money(priced.roomsTotal)}</span>
                </div>
                {used.map((plan) => {
                    const count = nightly.filter((n) => n === plan).length
                    const unsure = plan !== 'RO' && standard.onePriceForAll && line.rates[plan] === undefined
                    return (
                        <div key={plan} className="grid grid-cols-[minmax(0,1fr)_8.5rem] items-center gap-3">
                            <div>
                                <p className="text-sm text-foreground">{plan} rate per room, per night</p>
                                <p className="text-xs text-muted-foreground">
                                    {plan === 'RO' ? 'Room only' : 'Meals included'} · × {plural(rooms, 'room')} × {plural(count, 'night')}
                                </p>
                                {unsure && <p className="text-xs font-medium text-amber-700 dark:text-amber-400">Room price only, no {plan} rate set. Check it.</p>}
                            </div>
                            <AmountInput
                                value={shown.rate(plan)}
                                onChange={(v) => update({ rates: { ...line.rates, [plan]: v } })}
                                label={`${plan} rate per room per night, ${titleFor(line)}`}
                                warn={shown.rate(plan) === '' || unsure}
                            />
                        </div>
                    )
                })}
            </div>

            {line.extraPersons > 0 && (
                <div className="space-y-2 border-t border-border bg-gold-soft/50 p-3">
                    <div className="flex items-baseline justify-between gap-3">
                        <h5 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                            <UserPlus className="h-4 w-4 self-center text-primary" /> {plural(line.extraPersons, 'extra person', 'extra persons')}
                        </h5>
                        <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">{money(priced.extrasTotal)}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">Amounts are for one person, per night.</p>
                    <ExtraRow label="Extra bed" value={shown.extraBed} onChange={(v) => update({ extraBed: v })} />
                    {meals.map((plan) => (
                        <ExtraRow key={plan} label={`Meals (${plan})`} value={shown.extraMeal(plan)} onChange={(v) => update({ extraMeals: { ...line.extraMeals, [plan]: v } })} />
                    ))}
                    <ExtraRow label="Other charge" value={shown.extraOther} onChange={(v) => update({ extraOther: v })} />
                    <p className="text-right text-xs tabular-nums text-muted-foreground">
                        {money(priced.perPerson)} per person for {plural(nights, 'night')} × {line.extraPersons}
                    </p>
                </div>
            )}
        </section>
    )
}

function ExtraRow({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
    return (
        <div className="grid grid-cols-[minmax(0,1fr)_8.5rem] items-center gap-3">
            <span className="text-sm text-foreground">{label}</span>
            <AmountInput value={value} onChange={onChange} label={`${label}, per extra person per night`} />
        </div>
    )
}

export default BillingPanel
