export const PROPERTY_TYPES = ['Villa', 'Cabana', 'Room', 'Apartment', 'Bungalow', 'Other'] as const

export type PropertyType = (typeof PROPERTY_TYPES)[number]
