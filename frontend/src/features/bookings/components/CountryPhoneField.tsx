import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { countries, DEFAULT_COUNTRY_CODE, type Country } from '../../../shared/constants/countries';

type CountryPhoneFieldProps = {
    countryCode: string;
    phone: string;
    onCountryChange: (code: string) => void;
    onPhoneChange: (value: string) => void;
};

function CountryPhoneField({ countryCode, phone, onCountryChange, onPhoneChange }: CountryPhoneFieldProps) {
    const selectedCountry = useMemo(
        () => countries.find((c) => c.code === countryCode) ?? countries.find((c) => c.code === DEFAULT_COUNTRY_CODE)!,
        [countryCode]
    );

    const [query, setQuery] = useState(selectedCountry.name);
    const [isOpen, setIsOpen] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        setQuery(selectedCountry.name);
    }, [selectedCountry]);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setIsOpen(false);
                setQuery(selectedCountry.name);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [selectedCountry]);

    const filteredCountries = useMemo(() => {
        const term = query.trim().toLowerCase();
        if (!term || term === selectedCountry.name.toLowerCase()) return countries;
        return countries.filter(
            (c) => c.name.toLowerCase().includes(term) || c.dialCode.includes(term)
        );
    }, [query, selectedCountry]);

    const handleSelect = (country: Country) => {
        onCountryChange(country.code);
        setQuery(country.name);
        setIsOpen(false);
    };

    return (
        <>
            <div className="space-y-1">
                <label className="text-sm font-medium text-foreground">Country</label>
                <div className="relative" ref={containerRef}>
                    <input
                        type="text"
                        value={query}
                        onFocus={() => setIsOpen(true)}
                        onChange={(e) => {
                            setQuery(e.target.value);
                            setIsOpen(true);
                        }}
                        placeholder="Search country"
                        className="w-full rounded-lg border border-input px-3 py-2 pr-8 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />

                    {isOpen && (
                        <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-border bg-popover py-1 shadow-lg">
                            {filteredCountries.length === 0 ? (
                                <li className="px-3 py-1.5 text-sm text-muted-foreground">No countries found</li>
                            ) : (
                                filteredCountries.map((country) => (
                                    <li key={country.code}>
                                        <button
                                            type="button"
                                            onClick={() => handleSelect(country)}
                                            className="flex w-full items-center justify-between px-3 py-1.5 text-left text-sm text-popover-foreground hover:bg-accent hover:text-accent-foreground"
                                        >
                                            <span>{country.name}</span>
                                            <span className="text-xs text-muted-foreground">{country.dialCode}</span>
                                        </button>
                                    </li>
                                ))
                            )}
                        </ul>
                    )}
                </div>
            </div>

            <div className="space-y-1">
                <label className="text-sm font-medium text-foreground">Guest Phone</label>
                <div className="flex rounded-lg border border-input focus-within:ring-2 focus-within:ring-ring">
                    <span className="flex items-center rounded-l-lg border-r border-input bg-muted px-3 text-sm text-muted-foreground">
                        {selectedCountry.dialCode}
                    </span>
                    <input
                        type="tel"
                        value={phone}
                        onChange={(e) => onPhoneChange(e.target.value)}
                        className="w-full rounded-r-lg px-3 py-2 text-sm text-foreground outline-none"
                    />
                </div>
            </div>
        </>
    );
}

export default CountryPhoneField;
