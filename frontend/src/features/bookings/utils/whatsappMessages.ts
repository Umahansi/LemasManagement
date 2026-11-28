import { format } from 'date-fns'
import type { InvoiceState } from '../../invoices/types/invoice'

// WhatsApp texts for a booking - shared by the booking form's WhatsApp
// actions and the standalone WhatsApp page.

export const formatPrettyDate = (value: string) => format(new Date(value), 'do MMMM yyyy')

export const normalizeWhatsAppNumber = (value: string) => value.replace(/\D/g, '')

export const buildGuestMessage = (invoice: InvoiceState) =>
    `Dear ${invoice.guestName}, please find your invoice attached for your booking on ${formatPrettyDate(invoice.checkIn)}.`

export const buildInternalMessage = (invoice: InvoiceState) => {
    const guestPrefix = invoice.guestGender ? `${invoice.guestGender} ` : ''

    return `${invoice.propertyTitle}
Please refer below details for ${formatPrettyDate(invoice.checkIn)} Arrival.

Guest Name: ${guestPrefix}${invoice.guestName}
Arrival Date: ${formatPrettyDate(invoice.checkIn)}
Departure Date: ${formatPrettyDate(invoice.checkOut)}
Number of Nights: ${invoice.nights}
Meal Basis: Villa
Room Type: Whole Bungalow
Pax count: ${invoice.guests ?? 0} Adults
Guest Contact: ${invoice.guestPhone}
Remaining: ${invoice.currencySymbol} ${invoice.balanceDue}`
}
