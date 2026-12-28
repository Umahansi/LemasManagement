export type RateCurrency = 'LKR' | 'USD'

// A room type's standard rates in one currency. RO-FB: full room rate per
// night, meals included. extra*: per extra person per night.
export type RateSet = Partial<Record<'RO' | 'BB' | 'HB' | 'FB' | 'extraBed' | 'extraBB' | 'extraHB' | 'extraFB', number>>
export type RateCard = Partial<Record<RateCurrency, RateSet>>
