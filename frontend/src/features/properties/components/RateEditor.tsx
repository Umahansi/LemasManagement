import { useState } from 'react'
import axios from 'axios'
import { Check, Loader2 } from 'lucide-react'
import type { RateCurrency, RateSet } from '../rateCard'
import { saveRates, type Unit } from '../services/unitService'

type Key = keyof RateSet
const PLANS: { code: string; name: string; room: Key; extra?: Key }[] = [
    { code: 'RO', name: 'Room only', room: 'RO' },
    { code: 'BB', name: 'Breakfast', room: 'BB', extra: 'extraBB' },
    { code: 'HB', name: 'Half board', room: 'HB', extra: 'extraHB' },
    { code: 'FB', name: 'Full board', room: 'FB', extra: 'extraFB' },
]
const KEYS: Key[] = ['RO', 'BB', 'HB', 'FB', 'extraBed', 'extraBB', 'extraHB', 'extraFB']

// The rates on file, as input text. A room priced before rate cards existed
// shows that price as its LKR room-only rate.
const savedText = (rooms: Unit[], currency: RateCurrency): Partial<Record<Key, string>> => {
    const card = rooms.map((r) => r.rateCard?.[currency]).find((c) => c && Object.keys(c).length > 0)
    const text: Partial<Record<Key, string>> = {}
    KEYS.forEach((k) => {
        if (card?.[k] != null) text[k] = String(card[k])
    })
    const oldPrice = rooms.find((r) => r.pricePerNight != null)?.pricePerNight
    if (currency === 'LKR' && text.RO === undefined && oldPrice !== undefined) text.RO = String(oldPrice)
    return text
}

/** Standard rates of one room type. New bookings start from these. */
function RateEditor({ propertyId, type, rooms, onSaved }: { propertyId: string; type: string; rooms: Unit[]; onSaved: (units: Unit[]) => void }) {
    const [currency, setCurrency] = useState<RateCurrency>('LKR')
    // Edits per currency, so switching tabs doesn't lose them.
    const [drafts, setDrafts] = useState<Partial<Record<RateCurrency, Partial<Record<Key, string>>>>>({})
    const [saving, setSaving] = useState(false)
    const [saved, setSaved] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const draft = drafts[currency]
    const values = draft ?? savedText(rooms, currency)

    const set = (key: Key, value: string) => {
        setSaved(false)
        setDrafts((prev) => ({ ...prev, [currency]: { ...values, [key]: value } }))
    }

    const save = async () => {
        setError(null)
        const rates: RateSet = {}
        for (const key of KEYS) {
            const text = values[key]?.trim()
            if (!text) continue
            const n = Number(text)
            if (!Number.isFinite(n) || n < 0) return setError('Rates can’t be negative.')
            rates[key] = n
        }
        setSaving(true)
        try {
            onSaved(await saveRates(propertyId, rooms.map((r) => r._id), currency, rates))
            setDrafts((prev) => ({ ...prev, [currency]: undefined }))
            setSaved(true)
        } catch (err) {
            setError(axios.isAxiosError(err) && err.response?.data?.message ? String(err.response.data.message) : 'Could not save the rates.')
        } finally {
            setSaving(false)
        }
    }

    const input = (key: Key, label: string) => (
        <input
            type="number"
            min={0}
            step="0.01"
            inputMode="decimal"
            value={values[key] ?? ''}
            onChange={(e) => set(key, e.target.value)}
            onWheel={(e) => e.currentTarget.blur()}
            onKeyDown={(e) => {
                if (e.key === 'Enter' && !saving) save()
            }}
            placeholder="Not set"
            aria-label={`${type}: ${label}, ${currency} per night`}
            className="h-9 w-full min-w-20 rounded-md border border-input bg-card px-2.5 text-right text-sm tabular-nums text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
        />
    )

    return (
        <div className="border-b border-border px-4 py-3">
            <div className="flex flex-wrap items-center gap-3">
                <div>
                    <h3 className="text-sm font-semibold text-foreground">Standard rates</h3>
                    <p className="text-xs text-muted-foreground">Per night. New bookings start with these, and can still be changed on each booking.</p>
                </div>
                <div role="radiogroup" aria-label="Currency" className="ml-auto flex rounded-md bg-muted p-0.5">
                    {(['LKR', 'USD'] as const).map((c) => (
                        <button
                            key={c}
                            type="button"
                            role="radio"
                            aria-checked={currency === c}
                            onClick={() => {
                                setCurrency(c)
                                setSaved(false)
                                setError(null)
                            }}
                            className={`h-7 rounded px-3 text-xs font-semibold ${currency === c ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                        >
                            {c}
                        </button>
                    ))}
                </div>
            </div>

            <div className="mt-3 overflow-x-auto">
                <table className="w-full border-separate border-spacing-x-2 border-spacing-y-1.5 text-sm">
                    <thead>
                        <tr>
                            <td />
                            {PLANS.map((p) => (
                                <th key={p.code} scope="col" className="text-right font-normal">
                                    <span className="font-bold text-foreground">{p.code}</span> <span className="text-xs text-muted-foreground">{p.name}</span>
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <th scope="row" className="pr-2 text-left font-medium text-foreground">
                                Room <span className="block text-xs font-normal text-muted-foreground">Full rate, meals included</span>
                            </th>
                            {PLANS.map((p) => <td key={p.code}>{input(p.room, `${p.code} room rate`)}</td>)}
                        </tr>
                        <tr>
                            <th scope="row" className="pr-2 text-left font-medium text-foreground">
                                Extra person’s meals <span className="block text-xs font-normal text-muted-foreground">Per person</span>
                            </th>
                            {PLANS.map((p) => (
                                <td key={p.code} className="text-right text-muted-foreground">{p.extra ? input(p.extra, `${p.code} meals for an extra person`) : '–'}</td>
                            ))}
                        </tr>
                        <tr>
                            <th scope="row" className="pr-2 text-left font-medium text-foreground">
                                Extra bed <span className="block text-xs font-normal text-muted-foreground">Per person, any plan</span>
                            </th>
                            <td>{input('extraBed', 'extra bed')}</td>
                        </tr>
                    </tbody>
                </table>
            </div>

            <div className="mt-2 flex items-center gap-3">
                <button
                    type="button"
                    onClick={save}
                    disabled={saving || !draft}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                    {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save {currency} rates
                </button>
                {saved && (
                    <span role="status" className="inline-flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400">
                        <Check className="h-4 w-4" /> Saved for {rooms.length} {rooms.length === 1 ? 'room' : 'rooms'}
                    </span>
                )}
                {error && <span role="alert" className="text-sm text-destructive">{error}</span>}
            </div>
        </div>
    )
}

export default RateEditor
