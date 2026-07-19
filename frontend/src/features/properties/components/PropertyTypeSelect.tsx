import { PROPERTY_TYPES } from '../constants/propertyTypes'

type PropertyTypeSelectProps = {
    value: string
    onChange: (value: string) => void
    disabled?: boolean
}

const inputClass =
    'mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-emerald-500 disabled:bg-slate-50 disabled:text-slate-400'

/**
 * A dropdown over the fixed PROPERTY_TYPES list, with a freeform text input
 * that appears when "Other" is picked (or when the current value doesn't
 * match any of the fixed options, e.g. an existing custom type). Always
 * resolves to a single plain string - there's no separate "isOther" flag to
 * thread through, matching how Property.type/Unit.type are just free strings
 * with no schema-level enum.
 */
function PropertyTypeSelect({ value, onChange, disabled }: PropertyTypeSelectProps) {
    const isKnownType = (PROPERTY_TYPES as readonly string[]).includes(value)
    const showOther = value === 'Other' || (value !== '' && !isKnownType)
    const selectValue = showOther ? 'Other' : value

    return (
        <div className="space-y-2">
            <select
                value={selectValue}
                onChange={(e) => onChange(e.target.value)}
                disabled={disabled}
                className={inputClass}
            >
                <option value="">Select type</option>
                {PROPERTY_TYPES.map((option) => (
                    <option key={option} value={option}>{option}</option>
                ))}
            </select>
            {showOther && (
                <input
                    value={value === 'Other' ? '' : value}
                    onChange={(e) => onChange(e.target.value || 'Other')}
                    placeholder="Enter property type"
                    disabled={disabled}
                    className={inputClass}
                />
            )}
        </div>
    )
}

export default PropertyTypeSelect
