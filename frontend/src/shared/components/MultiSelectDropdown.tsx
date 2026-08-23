import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export type MultiSelectOption = { value: string; label: string };

type MultiSelectDropdownProps = {
    label: string;
    options: MultiSelectOption[];
    selected: string[];
    onChange: (values: string[]) => void;
    placeholder?: string;
};

// Generic checkbox-popover multiselect. Popover open/outside-click mechanics
// mirror DateRangeCalendar's own pattern (ref + mousedown listener), just
// rendering a checkbox list instead of a calendar grid.
function MultiSelectDropdown({ label, options, selected, onChange, placeholder = 'All' }: MultiSelectDropdownProps) {
    const [open, setOpen] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const toggleValue = (value: string) => {
        if (selected.includes(value)) {
            onChange(selected.filter((v) => v !== value));
        } else {
            onChange([...selected, value]);
        }
    };

    const summary =
        selected.length === 0
            ? placeholder
            : selected.length === 1
                ? options.find((o) => o.value === selected[0])?.label ?? selected[0]
                : `${selected.length} selected`;

    return (
        <div className="space-y-1">
            <label className="text-sm font-medium text-foreground">{label}</label>
            <div className="relative" ref={containerRef}>
                <button
                    type="button"
                    onClick={() => setOpen((o) => !o)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground shadow-sm hover:border-ring"
                >
                    <span className={selected.length === 0 ? 'text-muted-foreground' : ''}>{summary}</span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                </button>

                {open && (
                    <div className="absolute z-20 mt-1 max-h-64 w-full min-w-[200px] overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-lg">
                        {options.length === 0 ? (
                            <p className="px-3 py-1.5 text-sm text-muted-foreground">No options</p>
                        ) : (
                            <>
                                {selected.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => onChange([])}
                                        className="w-full rounded-md px-3 py-1.5 text-left text-xs font-medium text-primary hover:bg-accent"
                                    >
                                        Clear selection
                                    </button>
                                )}
                                {options.map((option) => (
                                    <label
                                        key={option.value}
                                        className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-1.5 text-sm text-popover-foreground hover:bg-accent hover:text-accent-foreground"
                                    >
                                        <input
                                            type="checkbox"
                                            checked={selected.includes(option.value)}
                                            onChange={() => toggleValue(option.value)}
                                            className="h-4 w-4 rounded border-input"
                                        />
                                        <span className="truncate">{option.label}</span>
                                    </label>
                                ))}
                            </>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

export default MultiSelectDropdown;
