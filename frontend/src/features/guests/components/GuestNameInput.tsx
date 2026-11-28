import { useId, useMemo, useState } from 'react'
import { History, Mail, Phone, RotateCcw } from 'lucide-react'
import { findGuests, type GuestRow } from '../utils/guestDirectory'

type Props = {
    value: string
    onChange: (name: string) => void
    // A previous guest was chosen - fill in their contact details.
    onPick: (guest: GuestRow) => void
    guests: GuestRow[]
    className?: string
    placeholder?: string
    required?: boolean
    autoFocus?: boolean
}

const fmt = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * Guest name field that suggests previous guests as you type, so the agent
 * can see straight away that this is a returning guest and reuse their details.
 */
function GuestNameInput({ value, onChange, onPick, guests, className, placeholder, required, autoFocus }: Props) {
    const [open, setOpen] = useState(false)
    const [active, setActive] = useState(0)
    const listId = useId()

    const matches = useMemo(() => findGuests(guests, value), [guests, value])
    const exact = useMemo(
        () => guests.find((g) => g.name.trim().toLowerCase() === value.trim().toLowerCase() && value.trim().length > 1),
        [guests, value]
    )
    const showList = open && matches.length > 0

    const pick = (g: GuestRow) => {
        onPick(g)
        setOpen(false)
    }

    return (
        <div className="relative">
            <input
                type="text"
                value={value}
                required={required}
                autoFocus={autoFocus}
                placeholder={placeholder}
                autoComplete="off"
                role="combobox"
                aria-expanded={showList}
                aria-controls={listId}
                aria-autocomplete="list"
                onChange={(e) => {
                    onChange(e.target.value)
                    setOpen(true)
                    setActive(0)
                }}
                onFocus={() => setOpen(true)}
                onBlur={() => setTimeout(() => setOpen(false), 120)}
                onKeyDown={(e) => {
                    if (!showList) return
                    if (e.key === 'ArrowDown') {
                        e.preventDefault()
                        setActive((i) => (i + 1) % matches.length)
                    } else if (e.key === 'ArrowUp') {
                        e.preventDefault()
                        setActive((i) => (i - 1 + matches.length) % matches.length)
                    } else if (e.key === 'Enter') {
                        e.preventDefault()
                        pick(matches[active])
                    } else if (e.key === 'Escape') {
                        setOpen(false)
                    }
                }}
                className={className}
            />

            {exact && !showList && (
                <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-gold">
                    <RotateCcw className="h-3 w-3" />
                    {exact.stays > 1 ? `Repeat guest · ${exact.stays} previous stays` : `Stayed before · ${fmt(exact.lastCheckIn)}`}
                </p>
            )}

            {showList && (
                <ul
                    id={listId}
                    role="listbox"
                    className="absolute left-0 right-0 top-full z-50 mt-1 max-h-72 overflow-auto rounded-lg border border-border bg-popover p-1 shadow-xl"
                >
                    <li className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Previous guests</li>
                    {matches.map((g, i) => (
                        <li
                            key={g.key}
                            role="option"
                            aria-selected={i === active}
                            onMouseDown={(e) => {
                                e.preventDefault()
                                pick(g)
                            }}
                            onMouseEnter={() => setActive(i)}
                            className={`cursor-pointer rounded-md px-2.5 py-2 ${i === active ? 'bg-accent' : ''}`}
                        >
                            <div className="flex items-center gap-2">
                                <span className="truncate text-sm font-semibold text-popover-foreground">{g.name}</span>
                                {g.stays > 1 ? (
                                    <span className="shrink-0 rounded-full bg-gold-soft px-2 py-0.5 text-[11px] font-semibold text-gold">
                                        Repeat · {g.stays} stays
                                    </span>
                                ) : (
                                    <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">1 stay</span>
                                )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                                {g.phone && (
                                    <span className="inline-flex items-center gap-1">
                                        <Phone className="h-3 w-3" /> {g.phone}
                                    </span>
                                )}
                                {g.email && (
                                    <span className="inline-flex items-center gap-1">
                                        <Mail className="h-3 w-3" /> {g.email}
                                    </span>
                                )}
                                <span className="inline-flex items-center gap-1">
                                    <History className="h-3 w-3" /> Last stay {fmt(g.lastCheckIn)}
                                </span>
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    )
}

export default GuestNameInput
